/**
 * WordSnap Server - Main Entry Point
 * Express REST API for Chrome Extension
 */
import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load .env file (local-only, never committed)
const envPath = join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex > 0) {
      process.env[trimmed.slice(0, eqIndex).trim()] = trimmed.slice(eqIndex + 1).trim();
    }
  }
}

const app = express();
const PORT = process.env.PORT || 3210;

// Middleware
app.use(cors({
  origin: ['chrome-extension://*', 'http://localhost:*', 'http://127.0.0.1:*'],
  credentials: true,
}));
app.use(express.json());

// Ensure data directory exists
const dataDir = join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// ========================
// Health Check
// ========================
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'WordSnap', version: '1.0.0' });
});

// Import routes after DB is lazily initialized
import translateRouter from './routes/translate.js';
import wordsRouter from './routes/words.js';
import translationsRouter from './routes/translations.js';
import quizRouter from './routes/quiz.js';
import dashboardRouter from './routes/dashboard.js';

app.use('/api/translate', translateRouter);
app.use('/api/words', wordsRouter);
app.use('/api/translations', translationsRouter);
app.use('/api/quiz', quizRouter);
app.use('/api/dashboard', dashboardRouter);

// Error handler
app.use((err, req, res, next) => {
  console.error('❌ Error:', err.message, err.stack?.slice(0, 300));
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    code: err.code || 'INTERNAL_ERROR',
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════╗
║         📖 WordSnap Server            ║
║   Running on http://localhost:${PORT}      ║
║   API Base: http://localhost:${PORT}/api    ║
╚════════════════════════════════════════╝
  `);
});

export default app;
