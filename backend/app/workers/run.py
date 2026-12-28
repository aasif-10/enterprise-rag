import os

from rq import SimpleWorker, Worker

from app.core.logging import setup_logging
from app.core.queue import get_ingestion_queue
from app.db.connection import close_pool


def main() -> None:
    """Start the RQ worker listening on the document-ingestion queue."""
    os.environ.setdefault("APP_ROLE", "worker")
    setup_logging()
    queue = get_ingestion_queue()
    worker_cls = SimpleWorker if os.name == "nt" else Worker
    try:
        worker_cls([queue], connection=queue.connection).work()
    finally:
        close_pool()


if __name__ == "__main__":
    main()