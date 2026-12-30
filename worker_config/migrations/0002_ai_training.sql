-- Admin AI training store: learned Q&A rules, synonyms and skills.
-- Public read is exposed through GET /api/public/ai-training (active rows only).
CREATE TABLE IF NOT EXISTS ai_training (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('qa', 'synonym', 'skill')),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    created_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_training_type_active ON ai_training(type, active);
