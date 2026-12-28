import json
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.core.rate_limiter import rate_limit
from app.db.chat_repo import (
    delete_user_conversation,
    fetch_document_chat_context,
    list_conversation_messages,
    list_user_conversations,
    save_chat_turn,
)
from app.rag.pipeline import stream_rag_pipeline
from app.schemas.chat import (
    AskRequest,
    ChatTurnData,
    ConversationDeleteResponse,
    ConversationListResponse,
    ConversationMessagesData,
    ConversationMessagesResponse,
    ConversationSummary,
)
from app.services.semantic_cache import get_cached_answer, store_cached_answer

logger = logging.getLogger(__name__)
router = APIRouter(tags=["chat"])


@router.post(
    "/api/stream",
    status_code=status.HTTP_200_OK,
    summary="Stream an answer about a document via SSE",
    dependencies=[Depends(rate_limit(20, 60))],
)
async def ask_stream(http_request: Request, request: AskRequest) -> StreamingResponse:
    """Stream retrieved sources, LLM tokens, and conversation metadata via SSE."""
    check_status, chat_history = await fetch_document_chat_context(
        document_id=request.document_id,
        user_id=http_request.state.user_id,
        conversation_id=request.conversation_id,
    )
    if check_status == "document_not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    if check_status == "conversation_not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    cache_scope = (
        f"rag-v1|"
        f"user_id={http_request.state.user_id}|"
        f"document_id={request.document_id}"
    )

    async def event_stream():
        try:
            cache_result = await get_cached_answer(request.user_query, cache_scope)

            if cache_result:
                answer = cache_result["answer"]
                sources = cache_result["sources"]
                yield f"event: sources\ndata: {json.dumps(sources)}\n\n"
                yield f"event: token\ndata: {json.dumps({'text': answer})}\n\n"
            else:
                sources = []
                parts: list[str] = []
                async for item in stream_rag_pipeline(
                    user_query=request.user_query,
                    document_id=str(request.document_id),
                    namespace=http_request.state.user_id,
                    chat_history=chat_history,
                ):
                    if item["type"] == "sources":
                        sources = item["data"]
                        yield f"event: sources\ndata: {json.dumps(sources)}\n\n"
                    elif item["type"] == "token":
                        parts.append(item["data"])
                        yield f"event: token\ndata: {json.dumps({'text': item['data']})}\n\n"

                answer = "".join(parts)

                if (
                    sources
                    and "i don't know based on the provided documents"
                    not in answer.lower()
                ):
                    await store_cached_answer(
                        request.user_query,
                        cache_scope,
                        answer,
                        sources,
                    )

            saved = await save_chat_turn(
                user_id=http_request.state.user_id,
                conversation_id=request.conversation_id,
                document_id=request.document_id,
                question=request.user_query,
                answer=answer,
                sources=sources,
            )
            logger.info(
                "Streamed query user=%s convo=%s doc=%s sources=%s cached=%s",
                http_request.state.user_id,
                saved["conversation_id"],
                request.document_id,
                len(sources),
                bool(cache_result),
            )

            done_payload = {
                "conversation_id": str(saved["conversation_id"]),
                "document_id": str(request.document_id),
                "created_at": saved["created_at"].isoformat(),
            }
            yield f"event: done\ndata: {json.dumps(done_payload)}\n\n"
        except Exception as exc:
            logger.exception("Streaming failed on /api/stream")
            error_payload = {
                "message": str(exc) or "Failed to generate answer.",
            }
            yield f"event: error\ndata: {json.dumps(error_payload)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get(
    "/api/conversations",
    response_model=ConversationListResponse,
    status_code=status.HTTP_200_OK,
    summary="Return user conversations",
)
async def get_conversations(http_request: Request) -> ConversationListResponse:
    """List saved conversations belonging to the authenticated user."""
    rows = await list_user_conversations(http_request.state.user_id)
    return ConversationListResponse(
        success=True,
        message="Conversations retrieved successfully.",
        data=[ConversationSummary(**row) for row in rows],
    )


@router.get(
    "/api/conversations/{conversation_id}/messages",
    response_model=ConversationMessagesResponse,
    status_code=status.HTTP_200_OK,
    summary="Return messages in a conversation",
)
async def get_conversation_messages(
    http_request: Request,
    conversation_id: UUID,
) -> ConversationMessagesResponse:
    """Return chronological Q&A turns for a conversation belonging to the authenticated user."""
    convo, rows = await list_conversation_messages(
        conversation_id=conversation_id,
        user_id=http_request.state.user_id,
    )
    if not convo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    return ConversationMessagesResponse(
        success=True,
        message="Conversation messages retrieved successfully.",
        data=ConversationMessagesData(
            conversation_id=conversation_id,
            document_id=convo["document_id"],
            messages=[ChatTurnData(**row) for row in rows],
        ),
    )


@router.delete(
    "/api/conversations/{conversation_id}",
    response_model=ConversationDeleteResponse,
    status_code=status.HTTP_200_OK,
    summary="Delete a conversation",
)
async def delete_conversation(
    http_request: Request,
    conversation_id: UUID,
) -> ConversationDeleteResponse:
    """Delete a conversation and its messages belonging to the authenticated user."""
    user_id = http_request.state.user_id
    deleted = await delete_user_conversation(
        conversation_id=conversation_id,
        user_id=user_id,
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    logger.info("Conversation deleted id=%s user=%s", conversation_id, user_id)

    return ConversationDeleteResponse(
        success=True,
        message="Conversation deleted successfully.",
    )
