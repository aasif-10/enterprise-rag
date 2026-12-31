import json
from uuid import UUID

from langchain_core.documents import Document

ROLE_ACCESS_LEVELS: dict[str, list[str]] = {
    "intern": ["public"],
    "employee": ["public", "employee"],
    "admin": ["public", "employee", "admin"],
}


def build_retrieval_filter(
    mode: str,
    document_id: str | None,
    role: str = "employee",
    department: str | None = None,
) -> dict:
    """Build the Pinecone metadata filter for single-document or RBAC enterprise mode."""
    if mode == "document":
        if not document_id:
            raise ValueError("document_id is required when mode is 'document'.")
        return {"document_id": {"$eq": document_id}}

    allowed_levels = ROLE_ACCESS_LEVELS.get(role, ROLE_ACCESS_LEVELS["employee"])
    metadata_filter: dict = {"access_level": {"$in": allowed_levels}}
    if department:
        metadata_filter["department"] = {"$eq": department}
    return metadata_filter


def format_docs(docs: list[Document]) -> str:
    """Join retrieved document contents and source metadata into a context string."""
    sections = []
    for doc in docs:
        meta = doc.metadata
        source = (
            f"document_id={meta.get('document_id')}, "
            f"file_name={meta.get('file_name')}, "
            f"page_number={meta.get('page_number', 'N/A')}"
        )
        sections.append(f"[{source}]\n{doc.page_content}")

    return "\n\n".join(sections)


def build_source_citations(docs: list[Document]) -> list[dict]:
    """Extract serializable source citation dicts from retrieved Document objects."""
    return [
        {
            "document_id": doc.metadata.get("document_id"),
            "file_name": doc.metadata.get("file_name"),
            "page_number": doc.metadata.get("page_number"),
            "snippet": doc.page_content[:200],
        }
        for doc in docs
    ]


def build_cache_scope(
    user_id: str,
    mode: str,
    document_id: UUID | str | None = None,
    role: str = "employee",
    department: str | None = None,
    kb_fingerprint: str = "",
) -> str:
    """Build an isolated semantic cache namespace string for document or enterprise queries."""
    if mode == "document":
        return f"rag-v2|mode=document|user_id={user_id}|document_id={document_id}"

    return (
        f"rag-v2|mode=enterprise|"
        f"user_id={user_id}|"
        f"role={role}|"
        f"dept={department or 'all'}|"
        f"kb={kb_fingerprint}"
    )


def format_sse_event(event: str, payload: object) -> str:
    """Serialize an event name and JSON payload into an SSE frame."""
    return f"event: {event}\ndata: {json.dumps(payload)}\n\n"
