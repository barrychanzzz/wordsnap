import { Router } from 'express';
import { getDashboardStats, getTodayTranslations, getRecentSnapshots } from '../db/database.js';

const router = Router();

/**
 * GET /api/dashboard
 * Main dashboard statistics
 */
router.get('/', (req, res) => {
  const stats = getDashboardStats();
  
  // Get today's words with details
  const todayWords = getTodayTranslations();
  const uniqueTodayWords = [...new Set(todayWords.map(t => t.word))];
  
  // Recent daily snapshot info
  const recentSnapshots = getRecentSnapshots(7);
  
  res.json({
    success: true,
    data: {
      stats: {
        ...stats,
        todayUniqueWords: uniqueTodayWords.length,
      },
      todaySample: todayWords.slice(0, 5),
      recentDays: recentSnapshots.map(s => ({
        date: s.snapshot_date,
        wordCount: s.total_words,
      })),
      timestamp: new Date().toISOString(),
    },
  });
});

export default router;
