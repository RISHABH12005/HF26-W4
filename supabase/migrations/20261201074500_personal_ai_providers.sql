-- Preserve existing encrypted Ollama keys; users verify a model before inference.
ALTER TABLE repopilot_private.ollama_credentials
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'ollama',
  ADD COLUMN IF NOT EXISTS selected_model text,
  ADD COLUMN IF NOT EXISTS verified_models jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE IF NOT EXISTS repopilot_private.ai_model_usage (
  github_id bigint NOT NULL CHECK (github_id > 0),
  provider text NOT NULL,
  model text NOT NULL,
  requests bigint NOT NULL DEFAULT 0,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  token_reports bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (github_id, provider, model)
);
ALTER TABLE repopilot_private.ai_model_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE repopilot_private.ai_model_usage FROM PUBLIC, anon, authenticated, service_role;
