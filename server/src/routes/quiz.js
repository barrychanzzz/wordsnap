import { Router } from 'express';
import {
  getCycleQuizWords,
  getTodayTranslations,
  saveQuizRecord,
  getQuizRecordsByDate,
  getQuizStats,
  getDailySnapshot,
  getRecentSnapshots,
} from '../db/database.js';

const router = Router();

/**
 * GET /api/quiz/cycle?date=YYYY-MM-DD&limit=20
 * Get cycle quiz questions for a given date (sliding window of 5 days)
 */
router.get('/cycle', (req, res) => {
  const today = new Date().toLocaleDateString('en-CA');
  const date = req.query.date || today;
  const limit = Math.min(parseInt(req.query.limit) || 20, 50);
  
  const words = getCycleQuizWords(date, 5);
  
  // Limit results and format as quiz questions
  const quizQuestions = words.slice(0, limit).map(w => ({
    wordId: w.id,
    word: w.word,
    phonetic: w.phonetic,
    totalLookups: w.total_lookups,
    posList: w.pos_list?.split(',') || [],
    zhDefinitions: w.zh_definitions?.split(' | ') || [],
  }));
  
  res.json({
    success: true,
    date,
    windowSize: 5,
    totalAvailable: words.length,
    questions: quizQuestions,
  });
});

/**
 * GET /api/quiz/today
 * Get today's translated words formatted for a quiz
 */
router.get('/today', (req, res) => {
  const todayWords = getTodayTranslations();
  
  // Deduplicate by word_id
  const uniqueWords = [];
  const seenIds = new Set();
  for (const t of todayWords) {
    if (!seenIds.has(t.word_id)) {
      seenIds.add(t.word_id);
      uniqueWords.push(t);
    }
  }
  
  const quizQuestions = uniqueWords.map(t => ({
    wordId: t.id,
    word: t.word,
    phonetic: t.phonetic,
    partOfSpeech: t.part_of_speech,
    definitionEn: t.definition_en,
    definitionZh: t.definition_zh,
    exampleSentence: t.example_sentence,
  }));
  
  res.json({
    success: true,
    count: quizQuestions.length,
    questions: quizQuestions,
  });
});

/**
 * POST /api/quiz/result
 * Save quiz result
 * Body: { quizType, wordId, isCorrect, quizData }
 */
router.post('/result', async (req, res) => {
  try {
    const { quizType, wordId, isCorrect, quizData } = req.body;
    
    if (!quizType || !wordId || typeof isCorrect !== 'boolean') {
      return res.status(400).json({ error: 'Missing required fields: quizType, wordId, isCorrect' });
    }
    
    const record = saveQuizRecord({
      quizDate: new Date().toLocaleDateString('en-CA'),
      quizType,
      wordId,
      isCorrect,
      quizData,
    });
    
    res.json({ success: true, data: record });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/quiz/history?date=YYYY-MM-DD
 * Get quiz records for a specific date
 */
router.get('/history', (req, res) => {
  const date = req.query.date || new Date().toLocaleDateString('en-CA');
  const records = getQuizRecordsByDate(date);
  res.json({ success: true, data: records });
});

/**
 * GET /api/quiz/stats?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Get quiz statistics
 */
router.get('/stats', (req, res) => {
  const to = req.query.to || new Date().toLocaleDateString('en-CA');
  const from = req.query.from || new Date(Date.now() - 7 * 86400000).toLocaleDateString('en-CA');
  const stats = getQuizStats(from, to);
  res.json({ success: true, data: stats, range: { from, to } });
});

/**
 * GET /api/quiz/days-info
 * Get info about available days for cycle quiz
 */
router.get('/days-info', (req, res) => {
  const snapshots = getRecentSnapshots(10);  // Last 10 days
  const daysWithWords = snapshots.filter(s => s.total_words > 0).length;
  
  res.json({
    success: true,
    totalDays: snapshots.length,
    daysWithWords,
    recentDays: snapshots.map(s => ({
      date: s.snapshot_date,
      wordCount: s.total_words,
    })),
  });
});

export default router;
