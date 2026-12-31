from concurrent.futures import ThreadPoolExecutor

from langchain_core.documents import Document

from app.clients.embedding_client import PINECONE_EMBED_BATCH_SIZE, get_embedding_model
from app.clients.pinecone_client import get_index
from app.core.observability import trace
from app.rag.chunker import split_text
# from app.rag.hybrid_retriever import get_hybrid_retriever
from app.rag.hybrid_retriever import get_sparse_encoder
from app.rag.parser import parse_documents


def index_chunks_batched(
    chunks: list[Document],
    document_id: str,
    namespace: str,
) -> int:
    """Embed and upsert document chunks into Pinecone in parallel 96-chunk batches."""
    if not chunks:
        return 0

    embeddings = get_embedding_model()
    index = get_index()
    sparse_vectors = get_sparse_encoder().encode_documents(
        [doc.page_content for doc in chunks]
    )

    def upsert_batch(start: int) -> None:
        end = min(start + PINECONE_EMBED_BATCH_SIZE, len(chunks))
        batch_chunks = chunks[start:end]
        dense_vectors = embeddings.embed_documents(
            [doc.page_content for doc in batch_chunks]
        )
        vectors = [
            {
                "id": f"{document_id}:{start + i}",
                "values": dense,
                "sparse_values": {
                    "indices": sparse["indices"],
                    "values": [float(v) for v in sparse["values"]],
                },
                "metadata": {"text": doc.page_content, **doc.metadata},
            }
            for i, (doc, dense, sparse) in enumerate(
                zip(batch_chunks, dense_vectors, sparse_vectors[start:end])
            )
        ]
        index.upsert(vectors=vectors, namespace=namespace)

    starts = range(0, len(chunks), PINECONE_EMBED_BATCH_SIZE)
    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(upsert_batch, starts))

    return len(chunks)


@trace("ingest_document", capture_input=False)
def ingest_document(
    document_bytes: bytes,
    file_type: str,
    document_id: str,
    filename: str,
    namespace: str,
    department: str = "general",
    access_level: str = "employee",
) -> int:
    """
    Parse, chunk, and index a document into Pinecone under the given namespace.

    :param document_bytes: Raw bytes of the uploaded document.
    :param file_type: File extension of the document (e.g. ".pdf", ".docx").
    :param document_id: Unique identifier of the document.
    :param filename: Original file name of the document.
    :param namespace: Pinecone namespace (e.g. user ID) for vector isolation.
    :param department: Organizational department tag stored in chunk metadata.
    :param access_level: RBAC tier ('public', 'employee', 'admin') stored in chunk metadata.
    """
    documents = parse_documents(document_bytes, file_type, document_id, filename)
    for doc in documents:
        doc.metadata["department"] = department
        doc.metadata["access_level"] = access_level
    chunks = split_text(documents)

    return index_chunks_batched(chunks, document_id, namespace)

    # --- Older sequential implementation (batch_size=32 via langchain_community) ---
    # ids = [f"{document_id}:{i}" for i in range(len(chunks))]
    #
    # retriever = get_hybrid_retriever(namespace)
    # retriever.add_texts(
    #     texts=[doc.page_content for doc in chunks],
    #     metadatas=[doc.metadata for doc in chunks],
    #     ids=ids,
    #     namespace=namespace,
    # )
    #
    # return len(chunks)
