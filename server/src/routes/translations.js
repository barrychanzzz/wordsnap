import { Router } from 'express';
import {
  getTranslationsByPartOfSpeech,
  getTranslationsByPosAndDate,
  getTodayTranslations,
  getTranslationsByWordId,
} from '../db/database.js';

const router = Router();

// GET /api/translations/today - Today's translations
router.get('/today', (req, res) => {
  const translations = getTodayTranslations();
  res.json({ success: true, data: translations, count: translations.length });
});

// GET /api/translations/by-pos/:pos - Filter by part of speech
router.get('/by-pos/:pos', (req, res) => {
  const validPOS = ['noun', 'verb', 'adjective', 'adverb'];
  const pos = req.params.pos.toLowerCase();
  
  if (!validPOS.includes(pos)) {
    return res.status(400).json({ 
      error: `Invalid POS. Must be one of: ${validPOS.join(', ')}` 
    });
  }
  
  const translations = getTranslationsByPartOfSpeech(pos);
  res.json({ success: true, data: translations, pos, count: translations.length });
});

// GET /api/translations/by-pos/:pos/:date - By POS and date
router.get('/by-pos/:pos/:date', (req, res) => {
  const validPOS = ['noun', 'verb', 'adjective', 'adverb'];
  const pos = req.params.pos.toLowerCase();
  
  if (!validPOS.includes(pos)) {
    return res.status(400).json({ error: `Invalid POS` });
  }
  
  const translations = getTranslationsByPosAndDate(pos, req.params.date);
  res.json({ success: true, data: translations, date: req.params.date });
});

// GET /api/translations/word/:wordId - Get all translations for a word
router.get('/word/:wordId', (req, res) => {
  const translations = getTranslationsByWordId(req.params.wordId);
  res.json({ success: true, data: translations });
});

export default router;
