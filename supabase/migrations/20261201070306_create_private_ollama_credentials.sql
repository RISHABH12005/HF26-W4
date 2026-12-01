-- Server-only credential storage. Never expose this schema through Supabase Data API.
CREATE SCHEMA IF NOT EXISTS repopilot_private;
REVOKE ALL ON SCHEMA repopilot_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS repopilot_private.ollama_credentials (
  github_id bigint PRIMARY KEY CHECK (github_id > 0),
  encrypted_key text NOT NULL CHECK (length(encrypted_key) BETWEEN 1 AND 1024),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE repopilot_private.ollama_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE repopilot_private.ollama_credentials FROM PUBLIC, anon, authenticated, service_role;
-- No browser-role policies. Only the existing server-only postgres owner connection
-- may access records. Encryption authenticates ciphertext against the GitHub ID.
