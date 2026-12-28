# Quarry — Production RAG Pipeline

**Quarry** is a full-stack Retrieval-Augmented Generation (RAG) web application for uploading PDF and DOCX documents, indexing them asynchronously in parallel batches with hybrid dense + sparse search, reranking retrieved passages, caching semantically similar queries, and streaming grounded answers with page-level source citations via Server-Sent Events (SSE).

---

## Architecture

### System Overview

```mermaid
flowchart LR
    User["Browser User"] --> Vercel["Frontend SPA\nReact 19 + Vite (Vercel)"]
    Vercel -->|"/api/* & /health rewrite proxy"| API["Async FastAPI Backend\nUvicorn (Render)"]

    subgraph Auth_RateLimit_State["Auth, Rate Limiting & Persistence"]
        API --> Auth["JWT Auth Middleware\n(HTTP-only Cookie)"]
        API --> PG[("Neon PostgreSQL\nAsyncConnectionPool (web) + ConnectionPool (worker)")]
        API --> Supa[("Supabase Storage\nRaw PDF & DOCX + 60s Signed URLs")]
        API --> Redis[("Redis Cloud (RediSearch)\nSemantic Cache, Rate Limits & RQ Queue")]
    end

    subgraph Async_Ingestion["Background Document Ingestion"]
        Redis -->|"ingest-<doc_id> job"| Worker["RQ Worker\n(python -m app.workers.run)"]
        Worker --> Supa
        Worker --> PG
        Worker -->|"96-chunk parallel batches"| Embed["Pinecone Inference\nmultilingual-e5-large (1024-dim)"]
        Worker --> BM25["BM25 Sparse Encoder\n(pinecone-text)"]
    end

    subgraph Retrieval_And_LLM["Retrieval & Streaming Pipeline"]
        API --> Embed
        API --> BM25
        Embed --> Pinecone[("Pinecone Serverless\ndotproduct Hybrid Index")]
        BM25 --> Pinecone
        Pinecone -->|"score > 0.3"| Rerank["Cohere Rerank v5.0 Fast\n(5 -> <=3 chunks)"]
        Rerank -->|"SSE token stream"| Groq["Groq Chat LLM\n(openai/gpt-oss-120b)"]
    end

    API -.->|"OpenTelemetry spans"| Rius["Glassflow Rius\nObservability"]
```

### Document Ingestion & Streaming Query Flow

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React UI
    participant API as FastAPI (Async)
    participant Supa as Supabase Storage
    participant PG as Neon Postgres
    participant Redis as Redis Cloud (RQ & Cache)
    participant W as RQ Worker
    participant PC as Pinecone (Hybrid + Inference)
    participant Cohere as Cohere Rerank
    participant Groq as Groq LLM

    Note over U,PC: 1. Async Document Upload & Worker Indexing (POST /api/upload)
    U->>FE: Upload PDF / DOCX (or 1-click sample PDF)
    FE->>API: POST /api/upload (rate-limited)
    API->>API: Validate size (<=10 MB), magic bytes, extractable text
    API->>PG: Insert document (status='pending')
    API->>Supa: Store raw file under user_id/doc_id.ext
    API->>Redis: Enqueue RQ job ingest-<doc_id> (Retry max=3)
    API-->>FE: 202 Accepted (status='pending')

    loop Every 2s until ready or failed
        FE->>API: GET /api/documents/{document_id}
        API-->>FE: Current status & metadata
    end

    W->>Redis: Pop job from document-ingestion
    W->>PG: Update status='processing'
    W->>Supa: Download raw file bytes
    W->>W: Parse pages & chunk (500 chars / 100 overlap) + BM25 encode
    W->>PC: Parallel 96-chunk batches (embed + upsert)
    W->>PG: Update status='ready', chunk_count (or on_failure cleanup -> 'failed')

    Note over U,Groq: 2. Streaming Question Answering (POST /api/stream)
    U->>FE: Ask question
    FE->>API: POST /api/stream (user_query, document_id, conversation_id?)
    API->>PG: Verify ownership & load recent chat_history
    API->>Redis: Async semantic lookup (scope: rag-v1|user_id|document_id)
    alt Cache hit
        Redis-->>API: Cached answer + sources
        API-->>FE: SSE sources + token + done
    else Cache miss
        API->>PC: Hybrid retrieve (top_k=5, alpha=0.7, filter=document_id)
        API->>Cohere: Async rerank 5 -> <=3 chunks (relevance_score > 0.3)
        alt No chunks above 0.3
            API-->>FE: SSE empty sources + fallback refusal + done
        else Grounded chunks found
            API-->>FE: SSE event: sources
            Groq-->>API: Stream generated tokens (temp=0.2, max_tokens=1024)
            API-->>FE: SSE event: token (live chunks)
            API->>Redis: Cache non-refusal answer & sources (ttl=3600s, threshold=0.04)
            API->>PG: Save conversation & chat_messages turn
            API-->>FE: SSE event: done (conversation_id, created_at)
        end
    end
```

---

## Features

- **Root Workspace + Sample Demo:** Opens directly into the chat workspace, prompts authentication via a `LoginModal` (with visible demo credentials + `Auto-fill`) when uploading or querying, and provides a one-click **Try sample** / download card for `Northstar_Labs_Comprehensive_Company_Handbook.pdf`.
- **Async Worker Upload + Status Polling:** `POST /api/upload` validates the file, stores it in Supabase Storage, enqueues an RQ background job (`Retry(max=3, interval=[10, 30, 60])` + `on_failure` cleanup), and immediately returns `202 Accepted` while the React UI polls `GET /api/documents/{document_id}` until `ready`. Large PDFs are embedded and upserted in parallel `96`-chunk batches via `ThreadPoolExecutor`.
- **1-Document-per-Chat & Signed Previews:** Upload a PDF or DOCX directly from the chat composer pill, inspect page-level source citations, preview inline or download originals via 60-second Supabase signed URLs (`GET /api/documents/{document_id}/download`), and switch or delete conversations from the sidebar.
- **Async SSE Token Streaming:** `POST /api/stream` runs async database/Redis/Cohere/Groq I/O, streaming retrieved source citations first, live Groq LLM tokens (`text/event-stream`), and a `done` metadata event once persisted.
- **Hybrid Search + Reranking + Tier 1 Guardrails:** Combines dense semantic vectors (`multilingual-e5-large`, weight `0.7`) with BM25 sparse vectors (`0.3`), filters Cohere `rerank-v5.0-fast` results at `relevance_score > 0.3` (short-circuiting off-topic queries before calling Groq), wraps `<document_context>` and `<user_query>` as untrusted data in the system prompt, caps LLM output/timeouts (`temperature=0.2`, `max_tokens=1024`, `request_timeout=30.0`, `max_retries=2`), and skips caching refusals or empty-source responses.
- **Semantic Response Cache:** Stores and matches closely phrased questions per user and document in Redis Cloud (`RedisSemanticCache`, cosine distance threshold `0.04`, 1-hour TTL) via async `alookup`/`aupdate`.
- **Connection Pooling, Health Checks & Rate Limiting:** Reuses Neon PostgreSQL connections (`AsyncConnectionPool` for FastAPI and sync `ConnectionPool` for the RQ worker, both with `check_connection` for dropped idle SSL recovery) and enforces `redis.asyncio` fixed-window rate limits with reconnect checks on login, uploads, streaming queries, and downloads.
- **Multi-Turn Memory & Isolation:** Loads prior conversation turns into `MessagesPlaceholder` and isolates all vectors, files, cache keys, and SQL queries by `user_id`.
- **Observability:** Structured backend logging plus `@trace` spans exported via `glassflow-rius`.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Motion, Lucide React, `react-markdown`, `remark-gfm` |
| **Backend API & Worker** | Python 3.13, FastAPI (async routes & SSE), Uvicorn, RQ (Redis Queue), Pydantic / `pydantic-settings`, PyJWT |
| **RAG & AI** | LangChain (`langchain-core`, `langchain-community`, `langchain-groq`, `langchain-text-splitters`, `langchain-redis`), Groq (`openai/gpt-oss-120b`), Pinecone Inference (`multilingual-e5-large`), `pinecone-text` (`BM25Encoder`), Cohere (`AsyncClientV2`, `rerank-v5.0-fast`) |
| **Parsing** | `pypdf`, `python-docx` |
| **Databases & Storage** | Neon PostgreSQL (`psycopg[binary,pool]` sync & async pools), Pinecone Serverless (`pinecone>=8.0.0,<9.0.0`), Supabase Storage (`supabase`), Redis Cloud (`redis.asyncio` + `RediSearch` + RQ) |
| **Observability** | Python `logging`, `glassflow-rius` |
| **Hosting** | Vercel (Frontend + `/api/*` rewrite proxy), Render (FastAPI Web Service + RQ Worker) |

---

## Project Structure

```text
.
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   └── app/
│       ├── main.py                     # FastAPI app, async lifespan, CORS, middleware & exception handlers
│       ├── api/routes/
│       │   ├── auth.py                 # POST /api/auth/login, /api/auth/logout
│       │   ├── documents.py            # Async upload/queue, status, list, signed download/preview, delete
│       │   ├── health.py               # GET / HEAD /health
│       │   ├── stream_chat.py          # Async POST /api/stream (SSE) + conversation CRUD
│       │   └── chat.py                 # Unmounted legacy non-streaming /api/ask reference
│       ├── clients/                    # Clients: embedding, llm, pinecone, async reranker, supabase
│       ├── core/                       # settings.py (WorkerSettings & Settings), queue.py, rate_limiter.py, logging.py, observability.py, exceptions.py
│       ├── db/                         # schema.sql, connection.py (sync + async pools), document_repo.py, chat_repo.py
│       ├── middleware/                 # JWT session cookie verification (auth_middleware.py)
│       ├── rag/                        # parser.py, chunker.py, hybrid_retriever.py, reranker.py, pipeline.py
│       ├── schemas/                    # Pydantic request/response models
│       ├── services/                   # ingestion.py (96-batch parallel), semantic_cache.py (async)
│       ├── utils/                      # document_validation.py, session_security.py
│       └── workers/                    # run.py (SimpleWorker on Windows / Worker on Linux), ingestion_worker.py
└── frontend/
    ├── vercel.json                     # Production rewrites (/api/* -> Render backend)
    ├── vite.config.ts                  # Dev proxy (/api & /health -> localhost:8000)
    ├── public/samples/                 # Sample handbook PDF for one-click interviewer demo
    └── src/
        ├── api/                        # Typed fetch wrappers (client.ts, auth.ts, documents.ts, chat.ts)
        ├── components/                 # DocumentSidebar, ChatMessage, CitationCard, LoginModal, MarkdownContent, TopBar, etc.
        ├── hooks/                      # useAuth, useTheme
        ├── pages/                      # WorkspacePage (async upload polling & preview/download)
        └── types/api.ts
```

---

## API Endpoints

| Method | Path | Auth | Rate Limit | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET`, `HEAD` | `/health` | Public | — | Service liveness check (`{"status": "ok"}`) for Render & uptime monitors |
| `POST` | `/api/auth/login` | Public | `5 / 60s` | Validate demo credentials and set HTTP-only JWT `token` cookie |
| `POST` | `/api/auth/logout` | Public | — | Clear the `token` cookie unconditionally |
| `POST` | `/api/upload` | Cookie | `10 / 3600s` | Validate, store in Supabase, enqueue RQ indexing job, and return `202` (`pending`) |
| `GET` | `/api/documents` | Cookie | — | List `ready` documents for the authenticated user |
| `GET` | `/api/documents/{document_id}` | Cookie | — | Poll current processing status (`pending`, `processing`, `ready`, `failed`) & metadata |
| `GET` | `/api/documents/{document_id}/download` | Cookie | `30 / 60s` | Return a 60-second Supabase signed URL (`?download=true` for attachment) |
| `DELETE` | `/api/documents/{document_id}` | Cookie | — | Delete Pinecone vectors, remove Supabase file, and retire DB record |
| `POST` | `/api/stream` | Cookie | `20 / 60s` | Stream `sources`, live Groq `token`s, and `done` metadata via SSE |
| `GET` | `/api/conversations` | Cookie | — | List user conversations ordered by recent activity |
| `GET` | `/api/conversations/{conversation_id}/messages` | Cookie | — | Return chronological chat turns for a conversation |
| `DELETE` | `/api/conversations/{conversation_id}` | Cookie | — | Delete a conversation and cascade-delete its messages |

---

## Setup & Run Instructions

### Prerequisites

- **Python 3.13** and **Node.js 18+**
- Accounts / keys for:
  - **PostgreSQL** (e.g., Neon)
  - **Supabase** Storage bucket
  - **Pinecone** serverless index (`dimension=1024`, `metric=dotproduct`)
  - **Groq** API key
  - **Cohere** API key
  - **Redis** instance with **Search and Query (`RediSearch`)** enabled (e.g., Redis Cloud free tier)
  - **Glassflow Rius** API key *(optional — set `RIUS_DISABLED=true` to disable)*

### 1. Backend & Worker Setup

Create and activate a virtual environment from the repository root, then install dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
```

Create `backend/.env.development` from `backend/.env.example`:

```powershell
Copy-Item backend/.env.example backend/.env.development
```

Environment variables (`WorkerSettings` requires only the 8 worker variables; `Settings` requires all 23 for the FastAPI web server):

| Variable | Process | Example / Notes |
| :--- | :--- | :--- |
| `ENVIRONMENT` | Selector | `development` (loads `.env.development`) or `production` |
| `PINECONE_API_KEY` | Web + Worker | Pinecone API key (vector index & Pinecone Inference) |
| `PINECONE_INDEX_HOST` | Web + Worker | Host URL of your `1024`-dim `dotproduct` Pinecone index |
| `EMBEDDING_MODEL` | Web + Worker | `multilingual-e5-large` |
| `SUPABASE_PROJECT_URL` | Web + Worker | Supabase project URL |
| `SUPABASE_API_KEY` | Web + Worker | Supabase service/secret key |
| `SUPABASE_BUCKET_NAME` | Web + Worker | Storage bucket name |
| `DATABASE_URL` | Web + Worker | PostgreSQL connection string (`?sslmode=require`) |
| `REDIS_URL` | Web + Worker | `redis://default:<password>@<host>:<port>` (RediSearch-enabled) |
| `CORS_ORIGINS` | Web only | JSON array, e.g. `["http://localhost:5173","http://localhost:3000"]` |
| `GROQ_API_KEY` | Web only | Groq API key |
| `GROQ_MODEL` | Web only | `openai/gpt-oss-120b` |
| `COHERE_API_KEY` | Web only | Cohere API key (`rerank-v5.0-fast`) |
| `SESSION_SECRET_KEY` | Web only | Random secret used to sign `HS256` JWTs |
| `SESSION_MAX_AGE` | Web only | `3600` (seconds) |
| `COOKIE_SECURE` | Web only | `false` locally (`true` in production HTTPS) |
| `COOKIE_SAMESITE` | Web only | `lax` |
| `DEMO_EMAIL` / `DEMO_PASSWORD` / `DEMO_USER_ID` | Web only | Demo login credentials and user namespace ID |
| `RIUS_API_KEY` / `RIUS_SERVICE_NAME` / `RIUS_DISABLED` / `RIUS_CAPTURE_CONTENT` | Web only | Rius tracing configuration |

Run **both** the FastAPI API server and the RQ worker from `backend/` (tables in `schema.sql` initialize automatically when the API server starts):

```powershell
# Terminal 1 — FastAPI API server
cd backend
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Terminal 2 — RQ document ingestion worker
cd backend
python -m app.workers.run
```

### 2. Frontend Setup

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api/*` and `/health` to `http://localhost:8000` (configured in `frontend/vite.config.ts`).

---

## Deployment (Render + Vercel)

- **Backend Web Service (Render):**
  - **Root Directory:** `backend`
  - **Build Command:**
    ```bash
    pip install -r requirements.txt && python -c "import nltk, os, sys; d = os.path.join(sys.prefix, 'nltk_data'); nltk.download('punkt_tab', download_dir=d); nltk.download('stopwords', download_dir=d)"
    ```
  - **Start Command:**
    ```bash
    uvicorn app.main:app --host 0.0.0.0 --port $PORT
    ```
  - **Health Check Path:** `/health`
  - Set `PYTHON_VERSION=3.13.7`, `ENVIRONMENT=production`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, `CORS_ORIGINS=["https://your-app.vercel.app"]`, and the web + shared secrets.
- **Ingestion Worker Service (Render / Worker Host):**
  - **Root Directory:** `backend`
  - **Build Command:** Same `pip install` + `nltk.download(...)` command above.
  - **Start Command:**
    ```bash
    python -m app.workers.run
    ```
  - `run.py` sets `APP_ROLE=worker`, so only the 8 shared worker environment variables (`PINECONE_*`, `EMBEDDING_MODEL`, `SUPABASE_*`, `DATABASE_URL`, `REDIS_URL`) are required.
- **Frontend (Vercel):**
  - **Root Directory:** `frontend`
  - **Framework Preset:** `Vite` (`npm run build`, output `dist`)
  - `frontend/vercel.json` rewrites `/api/:path*` and `/health` to the Render backend URL so auth cookies stay first-party.

---

## Key Design Decisions

1. **Hosted Inference + Lightweight BM25 for 512 MB RAM Hosting:**
   Running `intfloat/multilingual-e5-large` locally via PyTorch (~2.24 GB weights) and loading `BM25Encoder.default()`'s full MS MARCO frequency dictionary caused out-of-memory crashes on 512 MB containers. Switching dense embeddings to **Pinecone Inference** (`multilingual-e5-large`, batched at 96 inputs) and configuring `BM25Encoder` with lightweight fixed defaults (`avgdl=75.0`, `n_docs=100`, empty `doc_freq`) preserves the `1024`-dim hybrid index while fitting comfortably in 512 MB RAM.

2. **Two-Stage Retrieval (`Hybrid 5 -> Cohere Rerank <= 3` + Relevance Gate):**
   Initial retrieval blends semantic similarity (`alpha=0.7`) with exact-term BM25 (`0.3`) to fetch 5 candidate chunks (`top_k=5`), then Cohere `rerank-v5.0-fast` (`AsyncClientV2`) scores and filters chunks with `relevance_score > 0.3` (up to `top_n=3`). If no chunks pass the threshold, `stream_rag_pipeline` short-circuits immediately with an `"I don't know based on the provided documents."` refusal without calling Groq.

3. **Offloaded RQ Ingestion + Parallel 96-Chunk Batching:**
   `POST /api/upload` stores the raw file in Supabase, enqueues an RQ job with `Retry(max=3, interval=[10, 30, 60])` + `Callback(handle_ingestion_failure)`, and returns `202` immediately so large PDFs (like the 173-page sample handbook) never hit Vercel's HTTP proxy timeout. Inside `workers/ingestion_worker.py`, `index_chunks_batched()` precomputes BM25 sparse vectors and runs `96`-chunk embed + Pinecone upsert batches concurrently via `ThreadPoolExecutor(max_workers=4)`, while `WorkerSettings` (`APP_ROLE=worker`) isolates worker configuration from web-only secrets.

4. **Document-Scoped Async Semantic Cache (`distance_threshold=0.04`):**
   `RedisSemanticCache` (`ttl=3600`, `distance_threshold=0.04`) uses async `alookup`/`aupdate` scoped by `rag-v1|user_id=...|document_id=...` rather than `conversation_id`, allowing new chats on the same PDF to share cached answers without matching loosely related sub-questions. Refusals and empty-source answers are never cached, and every hit still persists to Postgres via `save_chat_turn`.

5. **Same-Origin Cookie Proxy (`vercel.json`):**
   Auth uses signed `HttpOnly` JWT cookies (`SameSite=lax`). Proxying `/api/*` through Vercel's rewrite rules avoids third-party cookie rejection across browsers between `.vercel.app` and `.onrender.com`.

6. **Soft-Retire Document Lifecycle:**
   `DELETE /api/documents/{document_id}` deletes chunk vectors in Pinecone (`filter={"document_id": {"$eq": str(document_id)}}` inside `namespace=user_id`), removes the raw file from Supabase Storage, and sets `status = 'retired'` in PostgreSQL instead of hard-deleting the row — preventing future retrieval while preserving filename context in existing conversations.

7. **Tier 1 Prompt & Model Guardrails:**
   `stream_rag_pipeline` isolates both `<document_context>` and `<user_query>` as untrusted data in the system prompt to resist indirect/direct prompt injection, while `ChatGroq` enforces `temperature=0.2`, `max_tokens=1024`, `request_timeout=30.0`, and `max_retries=2`.

8. **Async Streaming + Separate Sync/Async Pools & Resilient Rate Limiting:**
   FastAPI routes use `AsyncConnectionPool` (`async_connection()`), `redis.asyncio` rate limiting (`health_check_interval=30`, `socket_keepalive=True`, reconnect retries), and async SSE streaming (`astream`) with `Cache-Control: no-cache` and `X-Accel-Buffering: no`. The sync RQ worker uses a dedicated `ConnectionPool` (`connection()`), and both pools enable `check_connection` to transparently replace dropped idle Neon SSL sockets. Uploaded files stay private in Supabase Storage and open via 60-second signed URLs (`GET /api/documents/{document_id}/download`).
