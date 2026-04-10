/**
 * WordPopup - Main Application Logic
 * Handles: Navigation, API calls, Flashcards, Quiz engine
 */

// ========================
// Configuration & State
// ========================

const CONFIG = {
  serverUrl: 'http://localhost:3210',
};

let state = {
  currentView: 'dashboard',
  currentPos: 'noun',
  quizType: 'spelling',
  
  // Data caches
  dashboardData: null,
  wordsByPos: [],
  todayWords: [],
  flashcards: [],
  flashIndex: 0,
  
  // Quiz state
  quizQuestions: [],
  quizIndex: 0,
  quizScore: 0,
  quizAnswers: [],
  quizActive: false,
};

// ========================
// Initialization
// ========================

document.addEventListener('DOMContentLoaded', async () => {
  loadConfig();
  setupNavigation();
  setupEventListeners();
  
  await checkServerStatus();
  await loadDashboard();
});

async function loadConfig() {
  const result = await chrome.storage.local.get(['serverUrl']);
  if (result.serverUrl) CONFIG.serverUrl = result.serverUrl;
}

function setupNavigation() {
  document.querySelectorAll('.ws-tab').forEach(tab => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });
}

function switchView(viewName) {
  state.currentView = viewName;
  
  // Update tabs
  document.querySelectorAll('.ws-tab').forEach(t => t.classList.toggle('active', t.dataset.view === viewName));
  
  // Update views
  document.querySelectorAll('.ws-view').forEach(v => v.classList.toggle('ws-active', v.id === `view-${viewName}`));
  
  // Load view-specific data
  switch (viewName) {
    case 'dashboard': loadDashboard(); break;
    case 'words': loadWordsByPos(state.currentPos); break;
    case 'flashcards': loadFlashcards(); break;
    case 'quiz': resetQuizUI(); break;
  }
}

// ========================
// Server Communication
// ========================

async function apiGet(path) {
  const url = `${CONFIG.serverUrl}${path}`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error(`API GET ${path} failed:`, err);
    throw err;
  }
}

async function apiPost(path, body) {
  const url = `${CONFIG.serverUrl}${path}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error(`API POST ${path} failed:`, err);
    throw err;
  }
}

async function checkServerStatus() {
  const el = document.getElementById('serverStatus');
  if (!el) return; // Not on dashboard
  
  const dot = el.querySelector('.status-dot');
  const text = el.querySelector('.status-text');
  
  try {
    const data = await apiGet('/health');
    dot.className = 'status-dot connected';
    text.textContent = `${data.service || 'Server'} 已连接`;
  } catch {
    dot.className = 'status-dot error';
    text.textContent = '后端未启动，请运行 npm run dev';
  }
}

// ========================
// DASHBOARD VIEW
// ========================

async function loadDashboard() {
  try {
    const data = await apiGet('/api/dashboard');
    state.dashboardData = data.data || {};
    
    renderDashboard(data.data);
    updateServerStatus(true);
  } catch {
    renderEmptyDashboard();
    updateServerStatus(false);
  }
}

function renderDashboard(dashboard) {
  const stats = dashboard.stats || {};
  
  // Date
  const dateEl = document.getElementById('dashboardDate');
  if (dateEl) dateEl.textContent = new Date().toLocaleDateString('zh-CN', { 
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' 
  });
  
  // Stats cards
  setElText('statTodayWords', stats.todayUniqueWords ?? 0);
  setElText('statTotalWords', stats.totalWords ?? 0);
  setElText('statTotalTrans', stats.totalTranslations ?? 0);
  
  // POS breakdown
  renderPOSBreakdown(stats.posBreakdown || []);
  
  // Top words
  renderTopWords(stats.topWords || []);
  
  // Recent words
  renderRecentWords(dashboard.todaySample || []);
}

function renderEmptyDashboard() {
  setElText('statTodayWords', '-');
  setElText('statTotalWords', '-');
  setElText('statTotalTrans', '-');
  setHTML('posBreakdown', '<p style="color:var(--ink-lighter);font-size:12px;text-align:center;padding:10px;">暂无数据</p>');
  setHTML('topWords', '');
  setHTML('recentWords', '<li style="color:var(--ink-lighter);padding:8px;font-style:italic;">开始翻译单词后这里会显示数据</li>');
}

function renderPOSBreakdown(breakdown) {
  const container = document.getElementById('posBreakdown');
  if (!container) return;
  
  const total = breakdown.reduce((sum, item) => sum + (item.count || 0), 0) || 1;
  const posColors = { noun: '#6B4423', verb: '#556B2F', adjective: '#4682B4', adverb: '#7B68EE' };
  const posLabels = { noun: '名词', verb: '动词', adjective: '形容词', adverb: '副词' };
  
  container.innerHTML = breakdown.map(item => {
    const pct = Math.round((item.count / total) * 100);
    const color = posColors[item.pos] || '#999';
    const label = posLabels[item.pos] || item.pos;
    
    return `
      <div class="ws-pos-bar-row">
        <span class="ws-pos-bar-label">${label}</span>
        <div class="ws-pos-bar-track">
          <div class="ws-pos-bar-fill" style="width:${pct}%;background:${color};"></div>
        </div>
        <span class="ws-pos-bar-count">${item.count}</span>
      </div>
    `;
  }).join('');
}

function renderTopWords(words) {
  const container = document.getElementById('topWords');
  if (!container) return;
  
  if (words.length === 0) {
    container.innerHTML = '<li style="color:var(--ink-lighter);font-size:12px;padding:8px;font-style:italic;">暂无记录</li>';
    return;
  }
  
  container.innerHTML = words.map(w => `
    <li>
      <span class="ws-word-text">${escapeHtml(w.word)}</span>
      <span class="ws-word-meta">${w.total_lookups}次</span>
    </li>
  `).join('');
}

function renderRecentWords(words) {
  const container = document.getElementById('recentWords');
  if (!container) return;
  
  if (words.length === 0) {
    container.innerHTML = '<li style="color:var(--ink-lighter);font-size:12px;padding:8px;font-style:italic;">今天还没有翻译</li>';
    return;
  }
  
  container.innerHTML = words.slice(0, 8).map(t => {
    const posTag = POS_LABELS[t.part_of_speech] || t.part_of_speech;
    return `
      <li>
        <span class="ws-word-text">${escapeHtml(t.word)}</span>
        <span class="ws-word-meta">${posTag} · ${t.definition_zh || ''}</span>
      </li>
    `;
  }).join('');
}

function updateServerStatus(connected) {
  const el = document.getElementById('serverStatus');
  if (!el) return;
  const dot = el.querySelector('.status-dot');
  const text = el.querySelector('.status-text');
  
  if (connected) {
    dot.className = 'status-dot connected';
    text.textContent = '已连接到后端';
  } else {
    dot.className = 'status-dot disconnected';
    text.textContent = '⚠ 后端未连接';
  }
}

// ========================
// WORDS BY POS VIEW
// ========================

const POS_LABELS = { noun: '名', verb: '动', adjective: '形', adverb: '副' };

document.querySelectorAll('.ws-pos-tab')?.forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.ws-pos-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    state.currentPos = tab.dataset.pos;
    loadWordsByPos(tab.dataset.pos);
  });
});

async function loadWordsByPos(pos) {
  const listEl = document.getElementById('wordListByPos');
  const emptyEl = document.getElementById('emptyWordList');
  
  try {
    const data = await apiGet(`/api/translations/by-pos/${pos}`);
    const words = data.data || [];
    state.wordsByPos = words;
    
    listEl.innerHTML = '';
    emptyEl.style.display = words.length === 0 ? 'block' : 'none';
    
    for (const w of words) {
      const li = document.createElement('li');
      li.className = 'ws-word-item';
      li.innerHTML = `
        <span class="ws-wi-word">${escapeHtml(w.word)}</span>
        <span class="wi-phonetic">${escapeHtml(w.phonetic || '')}</span>
        <span class="wi-def-zh" title="${escapeHtml(w.definition_zh)}">${escapeHtml(w.definition_zh)}</span>
        <span class="wi-count">×${w.total_lookups || 1}</span>
      `;
      
      li.addEventListener('click', () => speakWord(w.word));
      listEl.appendChild(li);
    }
  } catch {
    listEl.innerHTML = '';
    emptyEl.style.display = 'block';
    emptyEl.textContent = '加载失败，请检查后端服务';
  }
}

// ========================
// FLASHCARD VIEW
// ========================

async function loadFlashcards() {
  try {
    const data = await apiGet('/api/quiz/today');
    const questions = data.questions || [];
    
    if (questions.length === 0) {
      showEmptyFlashcards();
      return;
    }
    
    // Deduplicate by wordId, keep first occurrence per word
    const seen = new Set();
    state.flashcards = questions.filter(q => {
      if (seen.has(q.word)) return false;
      seen.add(q.word);
      return true;
    });
    
    state.flashIndex = 0;
    document.getElementById('flashCount').textContent = `${state.flashcards.length} 张`;
    document.getElementById('flashTotal').textContent = state.flashcards.length;
    
    renderCurrentFlashcard();
  } catch {
    showEmptyFlashcards('加载闪卡失败，请检查后端服务');
  }
}

function showEmptyFlashcards(msg = '今天还没有翻译的单词哦～去网页上划选一些吧！') {
  document.getElementById('flashCount').textContent = '0 张';
  document.getElementById('flashcardArea').innerHTML = `
    <div style="display:flex;align-items:center;justify-content:center;height:180px;color:var(--ink-lighter);font-style:italic;font-size:14px;text-align:center;padding:16px;">
      ${msg}
    </div>
  `;
}

function renderCurrentFlashcard() {
  const card = state.flashcards[state.flashIndex];
  if (!card) return;
  
  const cardEl = document.getElementById('flashCard');
  if (!cardEl) return;
  
  cardEl.classList.remove('flipped');
  
  document.getElementById('flashWord').textContent = card.word.toUpperCase();
  document.getElementById('flashZh').textContent = card.definitionZh || card.definitionEn || '';
  document.getElementById('flashPos').textContent = POS_LABELS[card.partOfSpeech] || card.partOfSpeech || '';
  document.getElementById('flashExample').textContent = card.exampleSentence ? `"${card.exampleSentence}"` : '';
  document.getElementById('flashIndex').textContent = state.flashIndex + 1;
}

function nextFlashcard() {
  if (state.flashcards.length === 0) return;
  state.flashIndex = (state.flashIndex + 1) % state.flashcards.length;
  renderCurrentFlashcard();
}

function prevFlashcard() {
  if (state.flashcards.length === 0) return;
  state.flashIndex = (state.flashIndex - 1 + state.flashcards.length) % state.flashcards.length;
  renderCurrentFlashcard();
}

function toggleFlipFlashcard() {
  document.getElementById('flashCard')?.classList.toggle('flipped');
}

function speakCurrentFlashcard() {
  const card = state.flashcards[state.flashIndex];
  if (card) speakWord(card.word);
}

// ========================
// QUIZ ENGINE
// ========================

const QUIZ_TYPES = ['spelling', 'matching', 'listening', 'cycle'];

document.querySelectorAll('.ws-quiz-type-btn')?.forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.ws-quiz-type-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.quizType = btn.dataset.type;
    resetQuizUI();
  });
});

function resetQuizUI() {
  document.getElementById('quizStart')?.classList.remove('hidden');
  document.getElementById('quizQuestion')?.classList.add('hidden');
  document.getElementById('quizResults')?.classList.add('hidden');
  state.quizActive = false;
}

async function startQuiz() {
  let questions;
  
  try {
    switch (state.quizType) {
      case 'cycle':
        const cycleData = await apiGet('/api/quiz/cycle?limit=15');
        questions = cycleData.questions || [];
        break;
        
      default:
        const todayData = await apiGet('/api/quiz/today');
        questions = todayData.questions || [];
    }
    
    if (questions.length === 0) {
      alert(state.quizType === 'cycle' 
        ? '最近5天没有足够的单词来生成循环测验' 
        : '今天还没有翻译的单词哦！先去网页上划选几个吧！');
      return;
    }
    
    // Generate quiz questions based on type
    state.quizQuestions = generateQuizQuestions(questions, state.quizType);
    state.quizIndex = 0;
    state.quizScore = 0;
    state.quizAnswers = [];
    state.quizActive = true;
    
    // Show question UI
    document.getElementById('quizStart').classList.add('hidden');
    document.getElementById('quizResults').classList.add('hidden');
    document.getElementById('quizQuestion').classList.remove('hidden');
    
    renderQuizProgress();
    renderQuizQuestion();
    
  } catch {
    alert('加载测验题目失败，请检查后端服务是否运行');
  }
}

/**
 * Generate quiz questions based on quiz type and word data
 */
function generateQuizQuestions(words, quizType) {
  const shuffled = [...words].sort(() => Math.random() - 0.5).slice(0, 20);
  
  switch (quizType) {
    case 'spelling':
      // Show Chinese, user types English
      return shuffled.map(w => ({
        id: w.wordId,
        word: w.word,
        correctAnswer: w.word.toLowerCase(),
        prompt: w.definitionZh || w.definitionEn,
        hint: w.phonetic || '',
        type: 'input',
      }));
      
    case 'matching':
      // Multiple choice: match Chinese to English
      return shuffled.map(w => ({
        id: w.wordId,
        word: w.word,
        correctAnswer: w.word.toLowerCase(),
        prompt: w.definitionZh || w.definitionEn,
        options: generateOptions(w.word, words),
        type: 'choice',
      }));
      
    case 'listening':
      // Play audio, user selects/typing the word
      return shuffled.map(w => ({
        id: w.wordId,
        word: w.word,
        correctAnswer: w.word.toLowerCase(),
        prompt: '🎧 请仔细听...',
        hint: '',
        audioWord: w.word,
        type: 'input',
      }));
      
    case 'cycle':
      // Mix of all types from cycle window
      return shuffled.map((w, i) => {
        const mixType = i % 3; // rotate between spelling, matching, listening
        if (mixType === 0) {
          return { id: w.wordId, word: w.word, correctAnswer: w.word.toLowerCase(), prompt: w.zhDefinitions?.[0] || w.word, hint: '', type: 'input' };
        } else if (mixType === 1) {
          return { id: w.wordId, word: w.word, correctAnswer: w.word.toLowerCase(), prompt: w.zhDefinitions?.[0] || w.word, options: generateOptions(w.word, words), type: 'choice' };
        } else {
          return { id: w.wordId, word: w.word, correctAnswer: w.word.toLowerCase(), prompt: '🎧 听写', hint: '', audioWord: w.word, type: 'input' };
        }
      });
      
    default:
      return [];
  }
}

/**
 * Generate multiple choice options (1 correct + 3 distractors)
 */
function generateOptions(correctWord, allWords) {
  const others = allWords
    .filter(w => w.word?.toLowerCase() !== correctWord.toLowerCase())
    .map(w => w.word)
    .filter(Boolean);
  
  const distractors = shuffle(others).slice(0, 3);
  const options = shuffle([correctWord, ...distractors]);
  return options;
}

function renderQuizProgress() {
  const pct = ((state.quizIndex) / state.quizQuestions.length) * 100;
  document.getElementById('progressFill').style.width = `${pct}%`;
  document.getElementById('progressText').textContent = 
    `${state.quizIndex}/${state.quizQuestions.length}`;
}

function renderQuizQuestion() {
  const q = state.quizQuestions[state.quizIndex];
  if (!q) {
    finishQuiz();
    return;
  }
  
  renderQuizProgress();
  
  // Clear previous feedback
  const feedback = document.getElementById('quizFeedback');
  feedback.className = 'ws-feedback';
  feedback.textContent = '';
  
  // Render based on question type
  const contentEl = document.getElementById('questionContent');
  const inputArea = document.getElementById('quizInputArea');
  const optionsArea = document.getElementById('quizOptions');
  
  // Reset states
  inputArea.classList.remove('hidden');
  optionsArea.classList.add('hidden');
  document.getElementById('quizInput').value = '';
  document.getElementById('quizInput').className = 'ws-input';
  
  // Handle listening type
  if (q.audioWord) {
    speakWord(q.audioWord);
    contentEl.innerHTML = `<span class="ws-q-hint">${q.prompt}</span><br><button class="ws-btn ws-btn-secondary" onclick="window.__speakLast()" style="margin-top:8px;">🔊 再听一次</button>`;
    window.__lastAudioWord = q.audioWord;
  } else {
    contentEl.innerHTML = `<span class="ws-q-word">${escapeHtml(q.prompt)}</span>${q.hint ? `<br><span class="ws-q-hint">${escapeHtml(q.hint)}</span>` : ''}`;
  }
  
  if (q.type === 'choice') {
    inputArea.classList.add('hidden');
    optionsArea.classList.remove('hidden');
    optionsArea.innerHTML = q.options.map(opt => `
      <button class="ws-option-btn" data-answer="${opt.toLowerCase()}">${escapeHtml(opt)}</button>
    `).join('');
    
    // Bind option clicks
    optionsArea.querySelectorAll('.ws-option-btn').forEach(btn => {
      btn.addEventListener('click', () => handleChoiceAnswer(btn, q.correctAnswer));
    });
  }
  
  // Focus input
  setTimeout(() => document.getElementById('quizInput')?.focus(), 100);
}

function handleChoiceAnswer(btn, correctAnswer) {
  const answer = btn.dataset.answer;
  const isCorrect = answer === correctAnswer.toLowerCase().trim();
  
  // Disable all options
  btn.parentElement.querySelectorAll('.ws-option-btn').forEach(b => {
    b.classList.add('disabled');
    if (b.dataset.answer === correctAnswer.toLowerCase()) b.classList.add('correct');
  });
  
  if (!isCorrect) btn.classList.add('wrong');
  
  recordAnswer(isCorrect, answer, correctAnswer);
}

function handleSpellingSubmit() {
  const input = document.getElementById('quizInput');
  const answer = input.value.trim().toLowerCase();
  const q = state.quizQuestions[state.quizIndex];
  
  if (!answer) return;
  
  const isCorrect = answer === q.correctAnswer.toLowerCase().trim();
  
  input.classList.add(isCorrect ? 'correct' : 'wrong');
  
  recordAnswer(isCorrect, answer, q.correctAnswer);
}

function recordAnswer(isCorrect, givenAnswer, correctAnswer) {
  const q = state.quizQuestions[state.quizIndex];
  state.quizAnswers.push({
    questionIndex: state.quizIndex,
    word: q.word,
    givenAnswer,
    correctAnswer,
    isCorrect,
  });
  
  if (isCorrect) state.quizScore++;
  
  // Show feedback
  const feedback = document.getElementById('quizFeedback');
  feedback.className = `ws-feedback ${isCorrect ? 'correct' : 'wrong'}`;
  feedback.textContent = isCorrect ? '✅ 正确！' : `❌ 答案是 "${correctAnswer}"`;
  
  // Save to backend
  saveQuizResult(q.id, state.quizType, isCorrect, { givenAnswer, correctAnswer });
  
  // Auto advance after delay
  setTimeout(() => {
    state.quizIndex++;
    renderQuizQuestion();
  }, 1200);
}

async function saveQuizResult(wordId, quizType, isCorrect, quizData) {
  try {
    await apiPost('/api/quiz/result', {
      quizType,
      wordId,
      isCorrect,
      quizData,
    });
  } catch {}
}

function finishQuiz() {
  state.quizActive = false;
  
  document.getElementById('quizQuestion').classList.add('hidden');
  document.getElementById('quizResults').classList.remove('hidden');
  
  const total = state.quizQuestions.length;
  const score = state.quizScore;
  const pct = total > 0 ? Math.round((score / total) * 100) : 0;
  
  document.getElementById('scoreCircle').textContent = `${pct}%`;
  document.getElementById('scoreDetails').innerHTML = `
    <p>答对 ${score}/${total} 题</p>
    <p>正确率: <strong>${pct}%</strong></p>
  `;
}

// Make speakLast available globally for the listening button
window.__speakLast = function() {
  if (window.__lastAudioWord) speakWord(window.__lastAudioWord);
};

// ========================
// EVENT LISTENERS
// ========================

function setupEventListeners() {
  // Flashcard events
  const flashCardEl = document.getElementById('flashCard');
  if (flashCardEl) {
    flashCardEl.addEventListener('click', toggleFlipFlashcard);
  }
  
  document.getElementById('prevFlash')?.addEventListener('click', prevFlashcard);
  document.getElementById('nextFlash')?.addEventListener('click', nextFlashcard);
  document.getElementById('speakFlashBtn')?.addEventListener('click', speakCurrentFlashcard);
  
  // Quiz events
  document.getElementById('startQuizBtn')?.addEventListener('click', startQuiz);
  document.getElementById('submitAnswer')?.addEventListener('click', handleSpellingSubmit);
  document.getElementById('retryQuizBtn')?.addEventListener('click', startQuiz);
  
  // Enter key for spelling input
  document.getElementById('quizInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSpellingSubmit();
  });
  
  // Settings
  document.getElementById('saveSettings')?.addEventListener('click', saveSettings);
  document.getElementById('cancelSettings')?.addEventListener('click', closeSettings);
}

// ========================
// TTS (Text-to-Speech)
// ========================

function speakWord(word) {
  try {
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US';
    utterance.rate = 0.8;
    speechSynthesis.speak(utterance);
  } catch {}
}

// ========================
// Settings
// ========================

function saveSettings() {
  const url = document.getElementById('settingServerUrl').value.trim();
  if (url) {
    chrome.storage.local.set({ serverUrl: url }, () => {
      CONFIG.serverUrl = url;
      closeSettings();
      
      // Send to background
      chrome.runtime.sendMessage({ 
        type: 'SET_CONFIG', 
        payload: { serverUrl: url } 
      });
      
      alert('设置已保存！请刷新页面使更改生效。');
    });
  }
}

function openSettings() {
  document.getElementById('settingServerUrl').value = CONFIG.serverUrl;
  document.getElementById('settingsOverlay').classList.add('show');
}

function closeSettings() {
  document.getElementById('settingsOverlay').classList.remove('show');
}

// ========================
// UTILITIES
// ========================

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

function setElText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function setHTML(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}
