/**
 * Daily Snapshot Scheduler
 * Creates daily snapshots of translated words for 5-day cycle quiz
 */
import { getTodayTranslations, createDailySnapshot, getDailySnapshot } from '../db/database.js';

export function getTodayDate() {
  return new Date().toLocaleDateString('en-CA'); // 'YYYY-MM-DD' format
}

/**
 * Create or update today's snapshot with all words translated today
 * Should be called periodically (e.g., every minute) and on demand
 */
export async function syncTodaySnapshot() {
  const today = getTodayDate();
  
  // Get all words translated today
  const todayWords = getTodayTranslations();
  
  if (todayWords.length === 0) {
    // No translations yet today - check if empty snapshot exists
    const existing = getDailySnapshot(today);
    if (!existing) {
      createDailySnapshot(today, []);
    }
    return { date: today, wordCount: 0, wordIds: [] };
  }
  
  // Extract unique word IDs
  const uniqueWordIds = [...new Set(todayWords.map(t => t.word_id))];
  
  // Create/update snapshot
  const snapshot = createDailySnapshot(today, uniqueWordIds);
  
  console.log(`📸 Daily snapshot synced for ${today}: ${uniqueWordIds.length} words`);
  
  return {
    date: today,
    wordCount: uniqueWordIds.length,
    wordIds: uniqueWordIds,
  };
}

/**
 * Get day number from first usage (Day1, Day2, ...)
 */
export function getDayNumber() {
  // This could be calculated based on first record date
  // For simplicity, we'll use a counter stored in a separate table or just count days since start
  return null; // Will be computed from snapshots in the route handler
}
