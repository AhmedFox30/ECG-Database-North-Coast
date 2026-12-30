-- Gate 1: canonical datasets, versions, auth, drafts, decisions, audit
CREATE TABLE IF NOT EXISTS datasets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    source_file TEXT,
    source_hash TEXT,
    updated_at TEXT,
    parent_id INTEGER,
    note TEXT,
    created_by TEXT,
    meta_json TEXT NOT NULL,
    totals_json TEXT
);

-- Payload JSON is stored in chunks to stay well under D1's SQL statement size limit.
CREATE TABLE IF NOT EXISTS dataset_chunks (
    dataset_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    chunk TEXT NOT NULL,
    PRIMARY KEY (dataset_id, seq)
);

CREATE TABLE IF NOT EXISTS active_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    dataset_id INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin', 'gm', 'viewer')),
    pass_hash TEXT NOT NULL,
    pass_salt TEXT NOT NULL,
    iterations INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS import_drafts (
    id TEXT PRIMARY KEY,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    file_name TEXT,
    source_hash TEXT,
    sheets_json TEXT,
    base_dataset_id INTEGER,
    payload_json TEXT NOT NULL,
    diff_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    committed_version TEXT
);

CREATE TABLE IF NOT EXISTS decisions (
    id TEXT PRIMARY KEY,
    title TEXT,
    approved_by TEXT,
    approved_at TEXT,
    match_json TEXT NOT NULL,
    values_json TEXT NOT NULL,
    note TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    actor TEXT,
    action TEXT NOT NULL,
    details_json TEXT,
    ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
