import asyncio
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from rq import Callback, Retry

from app.clients.pinecone_client import get_index
from app.clients.supabase_client import get_supabase_client
from app.core.queue import get_ingestion_queue
from app.core.rate_limiter import rate_limit
from app.core.settings import get_settings
from app.db.document_repo import (
    create_document,
    fail_document,
    get_user_document,
    list_user_documents,
    retire_document,
)
from app.schemas.document import (
    AccessLevelType,
    DepartmentType,
    DocumentData,
    DocumentDeleteResponse,
    DocumentDownloadData,
    DocumentDownloadResponse,
    DocumentListResponse,
    DocumentStatusResponse,
    DocumentUploadResponse,
)
from app.utils.document_validation import validate_upload_document

logger = logging.getLogger(__name__)
router = APIRouter(tags=["documents"])


@router.post(
    "/api/upload",
    response_model=DocumentUploadResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload and queue a document for indexing",
    dependencies=[Depends(rate_limit(10, 3600))],
)
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    department: DepartmentType = Form("general"),
    access_level: AccessLevelType = Form("employee"),
) -> DocumentUploadResponse:
    """Validate and store a document in Supabase Storage, then enqueue indexing."""
    settings = get_settings()
    validated = await asyncio.to_thread(validate_upload_document, file)

    row = await create_document(
        user_id=request.state.user_id,
        filename=validated.filename,
        extension=validated.extension,
        department=department,
        access_level=access_level,
    )
    document_id = str(row["id"])
    storage_path = row["storage_path"]
    created_at = row["created_at"]
    uploaded_to_storage = False

    supabase = get_supabase_client()

    try:
        await asyncio.to_thread(
            supabase.storage.from_(settings.supabase_bucket_name).upload,
            path=storage_path,
            file=validated.content,
            file_options={
                "content-type": validated.content_type,
                "upsert": "false",
            },
        )
        uploaded_to_storage = True

        queue = get_ingestion_queue()
        await asyncio.to_thread(
            queue.enqueue,
            "app.workers.ingestion_worker.process_document",
            document_id,
            request.state.user_id,
            storage_path,
            job_id=f"ingest-{document_id}",
            job_timeout=900,
            on_failure=Callback("app.workers.ingestion_worker.handle_ingestion_failure"),
            retry=Retry(max=3, interval=[10, 30, 60]),
        )

        logger.info(
            "Document queued id=%s user=%s filename=%s dept=%s access=%s",
            document_id,
            request.state.user_id,
            validated.filename,
            department,
            access_level,
        )
        return DocumentUploadResponse(
            success=True,
            message="Document uploaded and queued for indexing.",
            data=DocumentData(
                document_id=document_id,
                user_id=request.state.user_id,
                filename=validated.filename,
                department=row["department"],
                access_level=row["access_level"],
                status="pending",
                created_at=created_at,
            ),
        )

    except Exception:
        logger.exception(
            "Document upload failed id=%s user=%s",
            document_id,
            request.state.user_id,
        )
        if uploaded_to_storage:
            try:
                await asyncio.to_thread(
                    supabase.storage.from_(settings.supabase_bucket_name).remove,
                    [storage_path],
                )
            except Exception:
                pass

        await fail_document(document_id=document_id)
        raise


@router.get(
    "/api/documents",
    response_model=DocumentListResponse,
    status_code=status.HTTP_200_OK,
    summary="Return documents",
)
async def get_documents(request: Request) -> DocumentListResponse:
    """List ready documents belonging to the authenticated user."""
    rows = await list_user_documents(request.state.user_id)
    return DocumentListResponse(
        success=True,
        message="Documents retrieved successfully.",
        data=[DocumentData(**row) for row in rows],
    )


@router.get(
    "/api/documents/{document_id}",
    response_model=DocumentStatusResponse,
    status_code=status.HTTP_200_OK,
    summary="Get document status and metadata",
)
async def get_document_status(
    document_id: UUID,
    http_request: Request,
) -> DocumentStatusResponse:
    """Return current processing status and metadata for a user's document."""
    document = await get_user_document(
        document_id=document_id,
        user_id=http_request.state.user_id,
    )
    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    return DocumentStatusResponse(
        success=True,
        message="Document retrieved successfully.",
        data=DocumentData(
            document_id=document["id"],
            user_id=document["user_id"],
            filename=document["filename"],
            department=document["department"],
            access_level=document["access_level"],
            status=document["status"],
            created_at=document["created_at"],
        ),
    )


@router.delete(
    "/api/documents/{document_id}",
    response_model=DocumentDeleteResponse,
    status_code=status.HTTP_200_OK,
    summary="Delete a document",
)
async def delete_document(
    document_id: UUID,
    http_request: Request,
) -> DocumentDeleteResponse:
    """Delete document vectors from Pinecone, remove storage file, and retire the DB record."""
    user_id = http_request.state.user_id
    document = await get_user_document(document_id=document_id, user_id=user_id)
    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    settings = get_settings()
    if document["chunk_count"] > 0:
        index = get_index()
        await asyncio.to_thread(
            index.delete,
            filter={"document_id": {"$eq": str(document_id)}},
            namespace=user_id,
        )

    supabase = get_supabase_client()
    await asyncio.to_thread(
        supabase.storage.from_(settings.supabase_bucket_name).remove,
        [document["storage_path"]],
    )

    await retire_document(document_id=document_id, user_id=user_id)
    logger.info("Document deleted id=%s user=%s", document_id, user_id)

    return DocumentDeleteResponse(
        success=True,
        message="Document deleted successfully.",
    )


@router.get(
    "/api/documents/{document_id}/download",
    response_model=DocumentDownloadResponse,
    status_code=status.HTTP_200_OK,
    summary="Get a short-lived signed URL for a document",
    dependencies=[Depends(rate_limit(30, 60))],
)
async def download_document(
    document_id: UUID,
    http_request: Request,
    download: bool = False,
) -> DocumentDownloadResponse:
    """Verify document ownership and return a short-lived Supabase signed URL."""
    user_id = http_request.state.user_id
    document = await get_user_document(document_id=document_id, user_id=user_id)
    if not document or document["status"] != "ready":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    settings = get_settings()
    supabase = get_supabase_client()
    expires_in = 60
    options = {"download": document["filename"]} if download else None

    signed = await asyncio.to_thread(
        supabase.storage.from_(settings.supabase_bucket_name).create_signed_url,
        path=document["storage_path"],
        expires_in=expires_in,
        options=options,
    )
    signed_url = signed.get("signedURL") or signed.get("signedUrl")
    if not signed_url:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to generate download URL.",
        )

    logger.info(
        "Signed URL generated doc=%s user=%s download=%s",
        document_id,
        user_id,
        download,
    )
    return DocumentDownloadResponse(
        success=True,
        message="Download URL generated successfully.",
        data=DocumentDownloadData(url=signed_url, expires_in=expires_in),
    )