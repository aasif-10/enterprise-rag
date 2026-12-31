from uuid import UUID

from psycopg.types.json import Jsonb

from app.db.connection import async_connection


async def fetch_chat_context(
    user_id: str,
    mode: str,
    document_id: UUID | None,
    conversation_id: UUID | None,
    limit: int = 10,
) -> tuple[str, str, list[tuple[str, str]]]:
    """
    Verify document/workspace & conversation ownership and load recent turns.

    Returns (status, kb_fingerprint, chat_history).
    """
    async with async_connection() as conn:
        if mode == "document":
            if document_id is None:
                return "document_not_found", "", []

            doc_cur = await conn.execute(
                """
                SELECT id FROM documents
                WHERE id = %s AND user_id = %s AND status = 'ready'
                """,
                (document_id, user_id),
            )
            doc = await doc_cur.fetchone()
            if not doc:
                return "document_not_found", "", []
            kb_fingerprint = str(document_id)
        else:
            kb_cur = await conn.execute(
                """
                SELECT
                    COUNT(*)::int AS ready_count,
                    COALESCE(MAX(updated_at)::text, 'none') AS latest_ts
                FROM documents
                WHERE user_id = %s AND status = 'ready'
                """,
                (user_id,),
            )
            kb = await kb_cur.fetchone()
            if not kb or kb["ready_count"] == 0:
                return "no_documents", "", []
            kb_fingerprint = f"{kb['ready_count']}:{kb['latest_ts']}"

        if conversation_id is None:
            return "ok", kb_fingerprint, []

        convo_cur = await conn.execute(
            """
            SELECT id FROM conversations
            WHERE id = %s AND user_id = %s
            """,
            (conversation_id, user_id),
        )
        convo = await convo_cur.fetchone()

        if not convo:
            return "conversation_not_found", "", []

        rows_cur = await conn.execute(
            """
            SELECT question, answer FROM chat_messages
            WHERE user_id = %s AND conversation_id = %s
            ORDER BY created_at DESC
            LIMIT %s
            """,
            (user_id, conversation_id, limit),
        )
        rows = await rows_cur.fetchall()

    chat_history: list[tuple[str, str]] = []
    for row in reversed(rows):
        chat_history.append(("human", row["question"]))
        chat_history.append(("ai", row["answer"]))

    return "ok", kb_fingerprint, chat_history


async def save_chat_turn(
    user_id: str,
    conversation_id: UUID | None,
    document_id: UUID | None,
    question: str,
    answer: str,
    sources: list[dict],
    mode: str = "document",
    role: str = "employee",
    department: str | None = None,
) -> dict:
    """Create or update the conversation row, insert the Q&A turn, and return IDs and timestamp."""
    async with async_connection() as conn:
        if conversation_id is None:
            convo_cur = await conn.execute(
                """
                INSERT INTO conversations (user_id, title, document_id, mode, role, department)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (user_id, question, document_id, mode, role, department),
            )
            convo = await convo_cur.fetchone()
            target_conversation_id = convo["id"]
        else:
            await conn.execute(
                """
                UPDATE conversations
                SET document_id = %s, mode = %s, role = %s, department = %s, updated_at = now()
                WHERE id = %s AND user_id = %s
                """,
                (document_id, mode, role, department, conversation_id, user_id),
            )
            target_conversation_id = conversation_id

        msg_cur = await conn.execute(
            """
            INSERT INTO chat_messages (user_id, conversation_id, document_id, question, answer, sources)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id, conversation_id, created_at
            """,
            (
                user_id,
                target_conversation_id,
                document_id,
                question,
                answer,
                Jsonb(sources),
            ),
        )
        return await msg_cur.fetchone()


async def list_user_conversations(user_id: str) -> list[dict]:
    """Return a user's conversations ordered by most recent activity."""
    async with async_connection() as conn:
        cur = await conn.execute(
            """
            SELECT
                c.id AS conversation_id,
                c.title,
                c.document_id,
                c.mode,
                c.role,
                c.department,
                d.filename,
                c.updated_at
            FROM conversations c
            LEFT JOIN documents d ON d.id = c.document_id
            WHERE c.user_id = %s
            ORDER BY c.updated_at DESC
            """,
            (user_id,),
        )
        return await cur.fetchall()


async def list_conversation_messages(
    conversation_id: UUID,
    user_id: str,
) -> tuple[dict | None, list[dict]]:
    """Verify conversation ownership and return its chronological chat turns."""
    async with async_connection() as conn:
        convo_cur = await conn.execute(
            """
            SELECT id, document_id, mode, role, department FROM conversations
            WHERE id = %s AND user_id = %s
            """,
            (conversation_id, user_id),
        )
        convo = await convo_cur.fetchone()

        if not convo:
            return None, []

        rows_cur = await conn.execute(
            """
            SELECT
                id,
                conversation_id,
                document_id,
                question AS query,
                answer,
                sources,
                created_at
            FROM chat_messages
            WHERE user_id = %s AND conversation_id = %s
            ORDER BY created_at ASC
            """,
            (user_id, conversation_id),
        )
        rows = await rows_cur.fetchall()

    return convo, rows


async def delete_user_conversation(conversation_id: UUID, user_id: str) -> bool:
    """Delete a conversation owned by the user (cascading to chat_messages)."""
    async with async_connection() as conn:
        cur = await conn.execute(
            """
            DELETE FROM conversations
            WHERE id = %s AND user_id = %s
            RETURNING id
            """,
            (conversation_id, user_id),
        )
        deleted = await cur.fetchone()
    return deleted is not None
