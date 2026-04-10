import { Router } from 'express';
import { translateWord } from '../services/translation.js';
import { syncTodaySnapshot } from '../services/scheduler.js';

const router = Router();

/**
 * POST /api/translate
 * Body: { word: "hello" }
 * Returns: full translation with phonetic, meanings, Chinese translations
 */
router.post('/', async (req, res) => {
  try {
    const { word } = req.body;
    
    if (!word || typeof word !== 'string') {
      return res.status(400).json({ error: 'Missing "word" field' });
    }
    
    const result = await translateWord(word);
    
    // Sync daily snapshot after successful translation
    try {
      await syncTodaySnapshot();
    } catch {}
    
    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    res.status(error.status || 500).json({
      success: false,
      error: error.message,
    });
  }
});

export default router;
