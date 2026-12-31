-- Uploaded documents and ingestion lifecycle state
CREATE TABLE IF NOT EXISTS documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    filename text NOT NULL,
    storage_path text NOT NULL UNIQUE,
    department text NOT NULL DEFAULT 'general' CHECK (
        department IN ('general', 'hr', 'engineering', 'finance', 'security')
    ),
    access_level text NOT NULL DEFAULT 'employee' CHECK (
        access_level IN ('public', 'employee', 'admin')
    ),
    status text NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'processing', 'ready', 'failed', 'retired')
    ),
    chunk_count integer NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT 'general';
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS access_level text NOT NULL DEFAULT 'employee';

CREATE INDEX IF NOT EXISTS documents_user_status_idx
ON documents (user_id, status);

CREATE INDEX IF NOT EXISTS documents_user_rbac_idx
ON documents (user_id, status, access_level, department);


-- Conversation threads (1 row per chat session)
CREATE TABLE IF NOT EXISTS conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    title text NOT NULL,
    document_id uuid REFERENCES documents (id) ON DELETE SET NULL,
    mode text NOT NULL DEFAULT 'document' CHECK (mode IN ('document', 'enterprise')),
    role text NOT NULL DEFAULT 'employee' CHECK (role IN ('intern', 'employee', 'admin')),
    department text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE conversations
    ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'document';
ALTER TABLE conversations
    ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'employee';
ALTER TABLE conversations
    ADD COLUMN IF NOT EXISTS department text;

CREATE INDEX IF NOT EXISTS conversations_user_updated_at_idx
ON conversations (user_id, updated_at DESC);


-- Multi-turn RAG Q&A history and retrieved source citations (1 row per turn)
CREATE TABLE IF NOT EXISTS chat_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    document_id uuid REFERENCES documents (id) ON DELETE SET NULL,
    question text NOT NULL,
    answer text NOT NULL,
    sources jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_user_conversation_idx
ON chat_messages (user_id, conversation_id, created_at);