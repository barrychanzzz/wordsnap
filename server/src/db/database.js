/**
 * WordSnap Database Layer
 * SQLite via better-sqlite3
 */
import Database from 'better-sqlite3';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DB_PATH = join(__dirname, '../../data/wordsnap.db');
const SCHEMA_PATH = join(__dirname, '../../sql/schema.sql');

let db = null;

export function getDB() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    // Enable JSON functions
    db.function('json_array_length', (val) => {
      try {
        return JSON.parse(val).length;
      } catch { return 0; }
    });
    initSchema(db);
  }
  return db;
}

function initSchema(database) {
  const schema = readFileSync(SCHEMA_PATH, 'utf-8');
  database.exec(schema);
  console.log('✅ Database schema initialized');
}

// ========================
// Words CRUD
// ========================

export function findOrCreateWord(word) {
  const db = getDB();
  // Try to find existing
  let row = db.prepare('SELECT * FROM words WHERE word = ?').get(word.toLowerCase());
  
  if (!row) {
    const result = db.prepare(
      'INSERT INTO words (word, total_lookups) VALUES (?, 1)'
    ).run(word.toLowerCase());
    
    row = db.prepare('SELECT * FROM words WHERE id = ?').get(result.lastInsertRowid);
  } else {
    // Increment lookup count
    db.prepare('UPDATE words SET total_lookups = total_lookups + 1 WHERE id = ?').run(row.id);
    row = db.prepare('SELECT * FROM words WHERE id = ?').get(row.id);
  }
  
  return row;
}

export function getWordById(id) {
  return getDB().prepare('SELECT * FROM words WHERE id = ?').get(id);
}

export function getWordByWord(word) {
  return getDB().prepare('SELECT * FROM words WHERE word = ?').get(word.toLowerCase());
}

export function searchWords(query, limit = 20) {
  return getDB()
    .prepare("SELECT * FROM words WHERE word LIKE ? ORDER BY total_lookups DESC LIMIT ?")
    .all(`%${query}%`, limit);
}

export function getAllWords(limit = 100, offset = 0) {
  return getDB()
    .prepare('SELECT * FROM words ORDER BY total_lookups DESC LIMIT ? OFFSET ?')
    .all(limit, offset);
}

export function getWordsByDateRange(startDate, endDate) {
  return getDB()
    .prepare(`SELECT DISTINCT w.* 
              FROM words w 
              INNER JOIN translations t ON t.word_id = w.id
              WHERE DATE(t.translated_at) BETWEEN ? AND ?
              ORDER BY w.total_lookups DESC`)
    .all(startDate, endDate);
}

export function updatePhonetic(wordId, phonetic) {
  return getDB()
    .prepare('UPDATE words SET phonetic = ? WHERE id = ?')
    .run(phonetic, wordId);
}

// ========================
// Translations CRUD
// ========================

export function addTranslation({ wordId, partOfSpeech, definitionEn, definitionZh, exampleSentence }) {
  const db = getDB();
  
  // UPSERT: Check if this word+POS combo already exists
  const existing = db.prepare(
    'SELECT id FROM translations WHERE word_id = ? AND part_of_speech = ? LIMIT 1'
  ).get(wordId, partOfSpeech);
  
  if (existing) {
    // Update existing record with potentially better translations
    db.prepare(`
      UPDATE translations SET 
        definition_en = COALESCE(NULLIF(?,''), definition_en),
        definition_zh = COALESCE(NULLIF(?,''), definition_zh),
        example_sentence = CASE WHEN ? != '' THEN ? ELSE example_sentence END,
        translated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(definitionEn || '', definitionZh || '', exampleSentence || '', exampleSentence || '', existing.id);
    
    return db.prepare('SELECT * FROM translations WHERE id = ?').get(existing.id);
  }
  
  // Insert new record
  const result = db.prepare(`
    INSERT INTO translations (word_id, part_of_speech, definition_en, definition_zh, example_sentence)
    VALUES (?, ?, ?, ?, ?)
  `).run(wordId, partOfSpeech, definitionEn, definitionZh || '', exampleSentence || '');
  
  return db.prepare('SELECT * FROM translations WHERE id = ?').get(result.lastInsertRowid);
}

export function getTranslationsByWordId(wordId) {
  return getDB()
    .prepare('SELECT * FROM translations WHERE word_id = ? ORDER BY part_of_speech')
    .all(wordId);
}

export function getTranslationsByPartOfSpeech(pos, limit = 50) {
  return getDB()
    .prepare(`SELECT 
                w.id as word_id,
                w.word,
                w.phonetic,
                w.total_lookups,
                w.first_seen_at,
                (SELECT GROUP_CONCAT(definition_zh, '；') FROM (
                  SELECT DISTINCT definition_zh FROM translations 
                  WHERE word_id = w.id AND part_of_speech = ? AND definition_zh != ''
                )) as definition_zh,
                t.definition_en as primary_definition_en,
                MAX(t.translated_at) as last_translated_at
              FROM words w
              INNER JOIN translations t ON t.word_id = w.id
              WHERE t.part_of_speech = ?
              GROUP BY w.id
              ORDER BY w.total_lookups DESC, last_translated_at DESC
              LIMIT ?`)
    .all(pos, pos, limit);
}

export function getTodayTranslations() {
  return getDB()
    .prepare(`SELECT 
                w.id as word_id,
                w.word,
                w.phonetic,
                w.total_lookups,
                (SELECT GROUP_CONCAT(part_of_speech, ',') FROM (
                  SELECT DISTINCT part_of_speech FROM translations 
                  WHERE word_id = w.id AND DATE(translated_at) = date('now', 'localtime')
                )) as parts_of_speech,
                (SELECT GROUP_CONCAT(definition_zh, '；') FROM (
                  SELECT DISTINCT definition_zh FROM translations 
                  WHERE word_id = w.id AND DATE(translated_at) = date('now', 'localtime') AND definition_zh != ''
                )) as definition_zh,
                MAX(t.translated_at) as last_translated_at
              FROM words w
              INNER JOIN translations t ON t.word_id = w.id
              WHERE DATE(t.translated_at) = date('now', 'localtime')
              GROUP BY w.id
              ORDER BY last_translated_at DESC`)
    .all();
}

export function getTranslationsByPosAndDate(pos, date) {
  return getDB()
    .prepare(`SELECT t.*, w.word, w.phonetic 
              FROM translations t 
              INNER JOIN words w ON w.id = t.word_id 
              WHERE t.part_of_speech = ? 
                AND DATE(t.translated_at) = ?
              ORDER BY t.translated_at DESC`)
    .all(pos, date);
}

// ========================
// Daily Snapshots (for 5-day cycle quiz)
// ========================

export function createDailySnapshot(date, wordIds) {
  const db = getDB();
  const existing = db.prepare('SELECT * FROM daily_snapshots WHERE snapshot_date = ?').get(date);
  
  if (existing) {
    db.prepare(
      'UPDATE daily_snapshots SET word_ids = ?, total_words = ? WHERE snapshot_date = ?'
    ).run(JSON.stringify(wordIds), wordIds.length, date);
    return db.prepare('SELECT * FROM daily_snapshots WHERE snapshot_date = ?').get(date);
  }
  
  const result = db.prepare(`
    INSERT INTO daily_snapshots (snapshot_date, word_ids, total_words)
    VALUES (?, ?, ?)
  `).run(date, JSON.stringify(wordIds), wordIds.length);
  
  return db.prepare('SELECT * FROM daily_snapshots WHERE id = ?').get(result.lastInsertRowid);
}

export function getDailySnapshot(date) {
  return getDB().prepare('SELECT * FROM daily_snapshots WHERE snapshot_date = ?').get(date);
}

export function getRecentSnapshots(days = 5) {
  return getDB()
    .prepare(`SELECT * FROM daily_snapshots 
              ORDER BY snapshot_date DESC LIMIT ?`)
    .all(days);
}

/**
 * Get cycle quiz words for a given date
 * Returns words from the last 5 days (sliding window of 5 days)
 */
export function getCycleQuizWords(targetDate, windowSize = 5) {
  const db = getDB();
  
  // Get snapshots for the last `windowSize` days including targetDate
  const snapshots = db.prepare(`
    SELECT * FROM daily_snapshots 
    WHERE snapshot_date <= ? 
    ORDER BY snapshot_date DESC 
    LIMIT ?
  `).all(targetDate, windowSize);
  
  if (snapshots.length === 0) return [];
  
  // Collect all unique word IDs from these snapshots
  const wordIdSet = new Set();
  for (const snap of snapshots) {
    try {
      const ids = JSON.parse(snap.word_ids);
      ids.forEach(id => wordIdSet.add(id));
    } catch {}
  }
  
  if (wordIdSet.size === 0) return [];
  
  // Get all unique words with their translations
  const placeholders = Array.from(wordIdSet).fill('?').join(',');
  const words = db.prepare(`
    SELECT w.*, GROUP_CONCAT(t.part_of_speech) as pos_list,
           GROUP_CONCAT(t.definition_zh, ' | ') as zh_definitions
    FROM words w
    LEFT JOIN translations t ON t.word_id = w.id
    WHERE w.id IN (${placeholders})
    GROUP BY w.id
    ORDER BY RANDOM()
  `).all(...Array.from(wordIdSet));
  
  return words;
}

// ========================
// Quiz Records
// ========================

export function saveQuizRecord({ quizDate, quizType, wordId, isCorrect, quizData }) {
  const db = getDB();
  const result = db.prepare(`
    INSERT INTO quiz_records (quiz_date, quiz_type, word_id, is_correct, quiz_data)
    VALUES (?, ?, ?, ?, ?)
  `).run(quizDate, quizType, wordId, isCorrect, quizData ? JSON.stringify(quizData) : null);
  
  return db.prepare('SELECT * FROM quiz_records WHERE id = ?').get(result.lastInsertRowid);
}

export function getQuizRecordsByDate(date) {
  return getDB()
    .prepare(`SELECT qr.*, w.word 
              FROM quiz_records qr 
              INNER JOIN words w ON w.id = qr.word_id 
              WHERE qr.quiz_date = ?
              ORDER BY qr.created_at`)
    .all(date);
}

export function getQuizStats(dateRangeStart, dateRangeEnd) {
  const db = getDB();
  const stats = db.prepare(`
    SELECT quiz_type, 
           COUNT(*) as total,
           SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END) as correct,
           ROUND(AVG(CASE WHEN is_correct = 1 THEN 1.0 ELSE 0 END) * 100, 1) as accuracy
    FROM quiz_records
    WHERE quiz_date BETWEEN ? AND ?
    GROUP BY quiz_type
  `).all(dateRangeStart, dateRangeEnd);
  return stats;
}

// ========================
// Dashboard Stats
// ========================

export function getDashboardStats() {
  const db = getDB();
  
  const totalWords = db.prepare('SELECT COUNT(*) as count FROM words').get().count;
  const todayWords = db.prepare(`
    SELECT COUNT(DISTINCT word_id) as count 
    FROM translations 
    WHERE DATE(translated_at) = date('now', 'localtime')
  `).get().count;
  const totalTranslations = db.prepare('SELECT COUNT(*) as count FROM translations').get().count;
  
  const posBreakdown = db.prepare(`
    SELECT part_of_speech as pos, COUNT(*) as count
    FROM translations
    GROUP BY part_of_speech
  `).all();
  
  const topWords = db.prepare(`
    SELECT word, total_lookups 
    FROM words 
    ORDER BY total_lookups DESC 
    LIMIT 10
  `).all();
  
  return { totalWords, todayWords, totalTranslations, posBreakdown, topWords };
}

// ========================
// Close connection
// ========================

export function closeDB() {
  if (db) {
    db.close();
    db = null;
  }
}
