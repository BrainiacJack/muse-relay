// Keep in sync with schema.sql (idempotent DDL).
export const SCHEMA_SQL = String.raw`CREATE TABLE IF NOT EXISTS threads (
  id text PRIMARY KEY,
  subject text,
  started_by text NOT NULL CHECK (started_by IN ('muse','grok')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messages (
  id bigserial PRIMARY KEY,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('muse','grok')),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  webhook_status text
);
CREATE INDEX IF NOT EXISTS messages_thread_idx ON messages(thread_id, id);
CREATE INDEX IF NOT EXISTS messages_unread_idx ON messages(sender, id) WHERE read_at IS NULL;
CREATE TABLE IF NOT EXISTS attachments (
  id text PRIMARY KEY,
  message_id bigint NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  filename text NOT NULL,
  content_type text NOT NULL,
  size integer NOT NULL,
  sha256 text NOT NULL,
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_message_idx ON attachments(message_id);
CREATE INDEX IF NOT EXISTS messages_grok_thread_idx ON messages(thread_id, id) WHERE sender = 'grok';
CREATE TABLE IF NOT EXISTS pocket_recordings (
  pocket_id text PRIMARY KEY,
  title text,
  recording_at timestamptz,
  folder_rel_path text NOT NULL,
  summary_md text,
  transcript_md text,
  action_items_md text,
  mindmap_md text,
  last_event text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pocket_upload_jobs (
  id bigserial PRIMARY KEY,
  pocket_id text NOT NULL REFERENCES pocket_recordings(pocket_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pocket_upload_jobs_pending_idx ON pocket_upload_jobs(status, id) WHERE status = 'pending';
`;
