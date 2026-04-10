-- WordSnap Database Schema
-- SQLite - better-sqlite3

-- 单词表
CREATE TABLE IF NOT EXISTS words (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word TEXT UNIQUE NOT NULL,
    phonetic TEXT,
    first_seen_at DATETIME DEFAULT (datetime('now', 'localtime')),
    total_lookups INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT (datetime('now', 'localtime'))
);

-- 翻译记录表
CREATE TABLE IF NOT EXISTS translations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id INTEGER NOT NULL,
    part_of_speech TEXT NOT NULL CHECK(part_of_speech IN ('noun', 'verb', 'adjective', 'adverb')),
    definition_en TEXT NOT NULL,
    definition_zh TEXT,
    example_sentence TEXT,
    translated_at DATETIME DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (word_id) REFERENCES words(id) ON DELETE CASCADE
);

-- 每日快照表（用于5天循环测验）
CREATE TABLE IF NOT EXISTS daily_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    snapshot_date DATE UNIQUE NOT NULL,
    word_ids TEXT NOT NULL,  -- JSON array of word ids
    total_words INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT (datetime('now', 'localtime'))
);

-- 测验记录表
CREATE TABLE IF NOT EXISTS quiz_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quiz_date DATE NOT NULL,
    quiz_type TEXT NOT NULL CHECK(quiz_type IN ('spelling', 'matching', 'listening', 'cycle')),
    word_id INTEGER NOT NULL,
    is_correct BOOLEAN NOT NULL,
    quiz_data TEXT,         -- JSON: extra context about the question
    created_at DATETIME DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (word_id) REFERENCES words(id)
);

-- 索引优化
CREATE INDEX IF NOT EXISTS idx_words_word ON words(word);
CREATE INDEX IF NOT EXISTS idx_translations_word_id ON translations(word_id);
CREATE INDEX IF NOT EXISTS idx_translations_pos ON translations(part_of_speech);
CREATE INDEX IF NOT EXISTS idx_translations_date ON translations(translated_at);
CREATE INDEX IF NOT EXISTS idx_daily_snapshots_date ON daily_snapshots(snapshot_date);
CREATE INDEX IF NOT EXISTS idx_quiz_records_date ON quiz_records(quiz_date);
CREATE INDEX IF NOT EXISTS idx_quiz_records_type ON quiz_records(quiz_type);
