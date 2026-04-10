import { Router } from 'express';
import {
  getAllWords,
  searchWords,
  getWordByWord,
  getWordsByDateRange,
} from '../db/database.js';

const router = Router();

// GET /api/words - List all words with pagination
router.get('/', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  const offset = parseInt(req.query.offset) || 0;
  const words = getAllWords(limit, offset);
  res.json({ success: true, data: words });
});

// GET /api/words/search?q=hello
router.get('/search', (req, res) => {
  const { q } = req.query;
  if (!q) return res.status(400).json({ error: 'Missing query parameter "q"' });
  const words = searchWords(q);
  res.json({ success: true, data: words });
});

// GET /api/words/:word - Get single word details
router.get('/:word', (req, res) => {
  const word = getWordByWord(req.params.word);
  if (!word) return res.status(404).json({ error: 'Word not found' });
  res.json({ success: true, data: word });
});

// GET /api/words/range/:start/:end - Get words by date range
router.get('/range/:start/:end', (req, res) => {
  const words = getWordsByDateRange(req.params.start, req.params.end);
  res.json({ success: true, data: words });
});

export default router;
