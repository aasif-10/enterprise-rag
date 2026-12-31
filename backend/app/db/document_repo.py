from uuid import UUID

from app.db.connection import async_connection, connection


async def create_document(
    user_id: str,
    filename: str,
    extension: str,
    department: str = "general",
    access_level: str = "employee",
) -> dict:
    """Insert a new document row in pending state and return its ID, storage path, and timestamp."""
    async with async_connection() as conn:
        cur = await conn.execute(
            """
            WITH doc AS (SELECT gen_random_uuid() AS id)
            INSERT INTO documents (id, user_id, filename, storage_path, department, access_level, status)
            SELECT doc.id, %s, %s, %s || '/' || doc.id::text || %s, %s, %s, 'pending'
            FROM doc
            RETURNING id, storage_path, department, access_level, created_at
            """,
            (user_id, filename, user_id, extension, department, access_level),
        )
        return await cur.fetchone()


async def list_user_documents(user_id: str) -> list[dict]:
    """Return all ready documents belonging to a user ordered newest first."""
    async with async_connection() as conn:
        cur = await conn.execute(
            """
            SELECT
                id AS document_id,
                user_id,
                filename,
                department,
                access_level,
                status,
                created_at
            FROM documents
            WHERE user_id = %s AND status = 'ready'
            ORDER BY created_at DESC
            """,
            (user_id,),
        )
        return await cur.fetchall()


async def get_user_document(document_id: UUID, user_id: str) -> dict | None:
    """Return an active (non-retired) document row owned by the user."""
    async with async_connection() as conn:
        cur = await conn.execute(
            """
            SELECT
                id,
                user_id,
                filename,
                storage_path,
                department,
                access_level,
                chunk_count,
                status,
                created_at
            FROM documents
            WHERE id = %s AND user_id = %s AND status != 'retired'
            """,
            (document_id, user_id),
        )
        return await cur.fetchone()


async def retire_document(document_id: UUID, user_id: str) -> None:
    """Mark an uploaded document as retired."""
    async with async_connection() as conn:
        await conn.execute(
            """
            UPDATE documents
            SET status = 'retired', updated_at = now()
            WHERE id = %s AND user_id = %s
            """,
            (document_id, user_id),
        )


async def fail_document(document_id: str) -> None:
    """Mark an uploaded document as failed from an async route."""
    async with async_connection() as conn:
        await conn.execute(
            """
            UPDATE documents
            SET status = 'failed', updated_at = now()
            WHERE id = %s
            """,
            (document_id,),
        )


def mark_document_ready(document_id: str, chunk_count: int) -> None:
    """Mark an uploaded document as ready and store its indexed chunk count."""
    with connection() as conn:
        conn.execute(
            """
            UPDATE documents
            SET status = 'ready', chunk_count = %s, updated_at = now()
            WHERE id = %s
            """,
            (chunk_count, document_id),
        )


def mark_document_failed(document_id: str) -> None:
    """Mark an uploaded document as failed from the sync RQ worker."""
    with connection() as conn:
        conn.execute(
            """
            UPDATE documents
            SET status = 'failed', updated_at = now()
            WHERE id = %s
            """,
            (document_id,),
        )


def processing_document(document_id: str | UUID, user_id: str) -> dict | None:
    """Mark an uploaded document as processing and return its metadata."""
    with connection() as conn:
        return conn.execute(
            """
            UPDATE documents
            SET status = 'processing', updated_at = now()
            WHERE id = %s AND user_id = %s AND status != 'retired'
            RETURNING id, filename, storage_path, department, access_level, status
            """,
            (document_id, user_id),
        ).fetchone()
