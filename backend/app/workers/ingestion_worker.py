import logging
from pathlib import Path

from app.clients.supabase_client import get_supabase_client
from app.core.settings import get_settings
from app.db.document_repo import mark_document_failed, mark_document_ready, processing_document
from app.services.ingestion import ingest_document

logger = logging.getLogger(__name__)


def process_document(document_id: str, user_id: str, storage_path: str) -> int:
    """Download an uploaded document from Supabase Storage, index it in Pinecone, and mark it ready."""
    document = processing_document(document_id=document_id, user_id=user_id)
    if not document:
        raise ValueError(f"Document {document_id} not found or already retired.")

    settings = get_settings()
    supabase = get_supabase_client()
    document_bytes = supabase.storage.from_(settings.supabase_bucket_name).download(
        storage_path
    )

    extension = Path(document["filename"]).suffix.lower()
    chunk_count = ingest_document(
        document_bytes=document_bytes,
        file_type=extension,
        document_id=document_id,
        filename=document["filename"],
        namespace=user_id,
        department=document.get("department", "general"),
        access_level=document.get("access_level", "employee"),
    )

    mark_document_ready(document_id=document_id, chunk_count=chunk_count)
    logger.info(
        "Document indexed id=%s user=%s filename=%s chunks=%s",
        document_id,
        user_id,
        document["filename"],
        chunk_count,
    )
    return chunk_count


def handle_ingestion_failure(job, connection, exc_type, exc_value, traceback) -> None:
    """Clean up storage and mark the document failed after RQ retries exhaust."""
    document_id, _, storage_path = job.args
    logger.error("Ingestion failed permanently doc=%s error=%s", document_id, exc_value)

    try:
        settings = get_settings()
        get_supabase_client().storage.from_(settings.supabase_bucket_name).remove(
            [storage_path]
        )
    except Exception:
        pass

    mark_document_failed(document_id=str(document_id))
