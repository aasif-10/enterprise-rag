# Quarry — Enterprise RAG

**Quarry** is a full-stack Retrieval-Augmented Generation (RAG) web application supporting both **Document Chat** (single-document Q&A) and **Enterprise KB** (multi-document querying with vector-level Role-Based Access Control). Upload PDF and DOCX documents with department/access tags, index them asynchronously in parallel batches with hybrid dense + sparse search, rerank retrieved passages, cache semantically similar queries with RBAC/KB isolation, and stream grounded answers with page-level source citations via Server-Sent Events (SSE).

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
        Pinecone -->|"top_k=15 · score > 0.2"| Rerank["Cohere Rerank v5.0 Fast\n(15 -> <=5 chunks)"]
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
    U->>FE: Upload PDF / DOCX (with department & access_level in Enterprise KB)
    FE->>API: POST /api/upload (file, department, access_level; rate-limited)
    API->>API: Validate size (<=10 MB), magic bytes, extractable text
    API->>PG: Insert document (department, access_level, status='pending')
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
    W->>W: Parse pages, tag RBAC metadata, chunk (500 chars / 100 overlap) & BM25 encode
    W->>PC: Parallel 96-chunk batches (embed + upsert)
    W->>PG: Update status='ready', chunk_count (or on_failure cleanup -> 'failed')

    Note over U,Groq: 2. Streaming Question Answering (POST /api/stream)
    U->>FE: Ask question (Document Chat or Enterprise KB with role & department)
    FE->>API: POST /api/stream (user_query, mode, document_id?, role, department?, conversation_id?)
    API->>PG: Verify ownership / KB readiness, compute kb_fingerprint & load chat_history
    API->>Redis: Async semantic lookup (rag-v2 mode/user/doc or role/dept/kb scope)
    alt Cache hit
        Redis-->>API: Cached answer + sources
        API-->>FE: SSE sources + token + done
    else Cache miss
        API->>PC: Hybrid retrieve (top_k=15, alpha=0.7, filter=doc_id OR RBAC access_level/dept)
        API->>Cohere: Async rerank 15 -> <=5 chunks (relevance_score > 0.2)
        alt No chunks above 0.2
            API-->>FE: SSE empty sources + fallback refusal + done
        else Grounded chunks found
            API-->>FE: SSE event: sources
            Groq-->>API: Stream generated tokens (temp=0.2, max_tokens=1024)
            API-->>FE: SSE event: token (live chunks)
            API->>Redis: Cache non-refusal answer & sources (ttl=3600s, threshold=0.04)
            API->>PG: Save conversation (mode, role, department) & chat_messages turn
            API-->>FE: SSE event: done (conversation_id, created_at)
        end
    end
```

---

## Features

- **Dual Chat Modes (`Document Chat` & `Enterprise KB`):** Switch between focused single-document Q&A (with a one-click sample PDF card for `Northstar_Labs_Comprehensive_Company_Handbook.pdf`) and workspace-wide Enterprise KB querying via the top navigation switch (`TopBar`).
- **Vector-Level RBAC Metadata Filtering (Enterprise KB):** When uploading in Enterprise KB mode, `EnterpriseUploadModal` prompts for **Department** (`general`, `hr`, `engineering`, `finance`, `security`) and **Access Level** (`public`, `employee`, `admin`). Queries filter Pinecone chunks by caller role (`intern` → `public`; `employee` → `public + employee`; `admin` → `public + employee + admin`) and optional department, while `EnterpriseKbPanel` shows live unlocked vs. restricted indicators per document.
- **Root Workspace + Auth Gate:** Opens directly into the chat workspace and prompts authentication via `LoginModal` (with visible demo credentials + `Auto-fill`) when uploading or querying.
- **Async Worker Upload + Status Polling:** `POST /api/upload` validates the file, stores it in Supabase Storage, enqueues an RQ background job (`Retry(max=3, interval=[10, 30, 60])` + `on_failure` cleanup), and immediately returns `202 Accepted` while the React UI polls `GET /api/documents/{document_id}` until `ready`. Large PDFs are embedded and upserted in parallel `96`-chunk batches via `ThreadPoolExecutor`.
- **Signed Previews & Conversation History:** Preview uploaded files inline or download originals via 60-second Supabase signed URLs (`GET /api/documents/{document_id}/download`), inspect page-level source citations, and switch or delete conversations across either mode from the sidebar.
- **Async SSE Token Streaming:** `POST /api/stream` runs async database/Redis/Cohere/Groq I/O, streaming retrieved source citations first, live Groq LLM tokens (`text/event-stream`), and a `done` metadata event once persisted.
- **Hybrid Search + Reranking + Tier 1 Guardrails:** Combines dense semantic vectors (`multilingual-e5-large`, weight `0.7`) with BM25 sparse vectors (`0.3`) across `top_k=15` candidates, filters Cohere `rerank-v5.0-fast` results at `relevance_score > 0.2` (up to `top_n=5`, short-circuiting off-topic queries before calling Groq), wraps `<document_context>` and `<user_query>` as untrusted data in the system prompt, caps LLM output/timeouts (`temperature=0.2`, `max_tokens=1024`, `request_timeout=30.0`, `max_retries=2`), and skips caching refusals or empty-source responses.
- **Mode- & RBAC-Isolated Semantic Cache:** Stores and matches closely phrased questions in Redis Cloud (`RedisSemanticCache`, cosine distance threshold `0.04`, 1-hour TTL) via async `alookup`/`aupdate`, scoped separately for Document mode (`user_id` + `document_id`) and Enterprise mode (`user_id` + `role` + `department` + `kb_fingerprint`).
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
│       ├── utils/                      # document_validation.py, rag_helpers.py, request_helpers.py, session_security.py
│       └── workers/                    # run.py (SimpleWorker on Windows / Worker on Linux), ingestion_worker.py
└── frontend/
    ├── vercel.json                     # Production rewrites (/api/* -> Render backend)
    ├── vite.config.ts                  # Dev proxy (/api & /health -> localhost:8000)
    ├── public/samples/                 # Sample handbook PDF & sample DOCX documents
    └── src/
        ├── api/                        # Typed fetch wrappers (client.ts, auth.ts, documents.ts, chat.ts)
        ├── components/                 # DocumentSidebar, EnterpriseKbPanel, EnterpriseUploadModal, ChatMessage, CitationCard, LoginModal, TopBar, etc.
        ├── hooks/                      # useAuth, useTheme
        ├── pages/                      # WorkspacePage (dual-mode UI, RBAC controls, upload modal, polling & preview/download)
        └── types/api.ts
```

---

## API Endpoints

| Method | Path | Auth | Rate Limit | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET`, `HEAD` | `/health` | Public | — | Service liveness check (`{"status": "ok"}`) for Render & uptime monitors |
| `POST` | `/api/auth/login` | Public | `5 / 60s` | Validate demo credentials and set HTTP-only JWT `token` cookie |
| `POST` | `/api/auth/logout` | Public | — | Clear the `token` cookie unconditionally |
| `POST` | `/api/upload` | Cookie | `10 / 3600s` | Validate, tag `department`/`access_level`, store in Supabase, enqueue RQ job, and return `202` (`pending`) |
| `GET` | `/api/documents` | Cookie | — | List `ready` documents for the authenticated user |
| `GET` | `/api/documents/{document_id}` | Cookie | — | Poll current processing status (`pending`, `processing`, `ready`, `failed`) & metadata |
| `GET` | `/api/documents/{document_id}/download` | Cookie | `30 / 60s` | Return a 60-second Supabase signed URL (`?download=true` for attachment) |
| `DELETE` | `/api/documents/{document_id}` | Cookie | — | Delete Pinecone vectors, remove Supabase file, and retire DB record |
| `POST` | `/api/stream` | Cookie | `20 / 60s` | Stream `sources`, live Groq `token`s, and `done` metadata via SSE (`document` or RBAC `enterprise` mode) |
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

2. **Two-Stage Retrieval (`Hybrid 15 -> Cohere Rerank <= 5` + Relevance Gate):**
   Initial retrieval blends semantic similarity (`alpha=0.7`) with exact-term BM25 (`0.3`) to fetch 15 candidate chunks (`top_k=15`), then Cohere `rerank-v5.0-fast` (`AsyncClientV2`) scores and filters chunks with `relevance_score > 0.2` (up to `top_n=5`). If no chunks pass the threshold, `stream_rag_pipeline` short-circuits immediately with an `"I don't know based on the provided documents."` refusal without calling Groq.

3. **Offloaded RQ Ingestion + Parallel 96-Chunk Batching:**
   `POST /api/upload` stores the raw file in Supabase, enqueues an RQ job with `Retry(max=3, interval=[10, 30, 60])` + `Callback(handle_ingestion_failure)`, and returns `202` immediately so large PDFs (like the 173-page sample handbook) never hit Vercel's HTTP proxy timeout. Inside `workers/ingestion_worker.py`, `index_chunks_batched()` precomputes BM25 sparse vectors and runs `96`-chunk embed + Pinecone upsert batches concurrently via `ThreadPoolExecutor(max_workers=4)`, while `WorkerSettings` (`APP_ROLE=worker`) isolates worker configuration from web-only secrets.

4. **Mode- & RBAC-Scoped Async Semantic Cache (`distance_threshold=0.04`):**
   `RedisSemanticCache` (`ttl=3600`, `distance_threshold=0.04`) uses async `alookup`/`aupdate` keyed via `build_cache_scope` (`rag-v2|mode=document|user_id=...|document_id=...` for Document Chat, or `rag-v2|mode=enterprise|user_id=...|role=...|dept=...|kb=...` for Enterprise KB). Including `kb_fingerprint` (`ready_count:latest_ts`) prevents lower-privilege roles from reading higher-privilege cached responses and automatically isolates caches whenever documents are added or removed. Refusals and empty-source answers are never cached, and every hit still persists to Postgres via `save_chat_turn`.

5. **Dual-Mode Retrieval with Vector-Level RBAC Filtering:**
   Both `Document Chat` and `Enterprise KB` share the same ingestion, hybrid retrieval, reranking, and SSE pipeline. During ingestion, `ingest_document()` attaches `department` and `access_level` metadata to each Pinecone chunk alongside `document_id`. At query time, `build_retrieval_filter()` either filters to `{"document_id": {"$eq": document_id}}` (`document` mode) or enforces `{"access_level": {"$in": ROLE_ACCESS_LEVELS[role]}}` with optional `department` (`enterprise` mode) directly inside Pinecone before reranking and generation.

6. **Same-Origin Cookie Proxy (`vercel.json`):**
   Auth uses signed `HttpOnly` JWT cookies (`SameSite=lax`). Proxying `/api/*` through Vercel's rewrite rules avoids third-party cookie rejection across browsers between `.vercel.app` and `.onrender.com`.

7. **Soft-Retire Document Lifecycle:**
   `DELETE /api/documents/{document_id}` deletes chunk vectors in Pinecone (`filter={"document_id": {"$eq": str(document_id)}}` inside `namespace=user_id`), removes the raw file from Supabase Storage, and sets `status = 'retired'` in PostgreSQL instead of hard-deleting the row — preventing future retrieval while preserving filename context in existing conversations.

8. **Tier 1 Prompt & Model Guardrails:**
   `stream_rag_pipeline` isolates both `<document_context>` and `<user_query>` as untrusted data in the system prompt to resist indirect/direct prompt injection, while `ChatGroq` enforces `temperature=0.2`, `max_tokens=1024`, `request_timeout=30.0`, and `max_retries=2`.

9. **Async Streaming + Separate Sync/Async Pools & Resilient Rate Limiting:**
   FastAPI routes use `AsyncConnectionPool` (`async_connection()`), `redis.asyncio` rate limiting (`health_check_interval=30`, `socket_keepalive=True`, reconnect retries), and async SSE streaming (`astream`) with `Cache-Control: no-cache` and `X-Accel-Buffering: no`. The sync RQ worker uses a dedicated `ConnectionPool` (`connection()`), and both pools enable `check_connection` to transparently replace dropped idle Neon SSL sockets. Uploaded files stay private in Supabase Storage and open via 60-second signed URLs (`GET /api/documents/{document_id}/download`).
