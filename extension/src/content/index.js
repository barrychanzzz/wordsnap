/**
 * WordSnap Content Script
 * Listens for text selection, shows translation tooltip
 */
// Styles are injected via manifest.json css field

// ========================
// Configuration
// ========================

const CONFIG = {
  // Minimum delay after selection stops before triggering (ms)
  debounceDelay: 300,
  // Maximum length for a "word" to trigger translation
  maxWordLength: 50,
  // Tooltip auto-hide delay (ms)
  autoHideDelay: 8000,
  // Z-index for tooltip
  tooltipZIndex: 2147483647,  // Max z-index
};

// ========================
// State
// ========================

let currentTooltip = null;
let hideTimeout = null;
let lastSelection = '';
let isProcessing = false;
let lastSelRect = null;  // Track selection rect for tooltip attachment
let isDragging = false;  // Track drag state for tooltip
let dragStartX = 0;
let dragStartY = 0;
let dragOffsetX = 0;
let dragOffsetY = 0;

// ========================
// Selection Detection
// ========================

document.addEventListener('mouseup', handleMouseUp);
document.addEventListener('touchend', handleTouchEnd, { passive: true });

function handleMouseUp(e) {
  // Don't trigger if clicking inside our own UI
  if (isInsideOurUI(e.target)) return;

  // Capture selection range position NOW (before debounce fires)
  const selRect = getSelectionRect();
  
  debounce(() => {
    const selection = getSelectedText();
    if (selection && isValidWord(selection)) {
      // Use selection rect position, fallback to cursor
      const pos = selRect || { x: e.clientX, y: e.clientY };
      showTranslationAtCursor(selection, pos.x, pos.y, pos.rect);
    } else {
      hideTooltip();
    }
  }, CONFIG.debounceDelay);
}

function handleTouchEnd(e) {
  if (isInsideOurUI(e.target)) return;

  const selRect = getSelectionRect();

  debounce(() => {
    const selection = getSelectedText();
    const touch = e.changedTouches?.[0];
    if (selection && isValidWord(selection) && touch) {
      const pos = selRect || { x: touch.clientX, y: touch.clientY };
      showTranslationAtCursor(selection, pos.x, pos.y, pos.rect);
    } else {
      hideTooltip();
    }
  }, CONFIG.debounceDelay + 200);  // Longer delay for touch
}

/**
 * Get the bounding rectangle of the current text selection.
 * Returns null if no valid selection exists.
 * This allows tooltip to attach directly to the selected text.
 */
function getSelectionRect() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;

  try {
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    // Only use if we got a valid rect (non-zero size)
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,   // Center of selection horizontally
        y: rect.top,                       // Top edge of selection
        rect: rect,                        // Full rect for smart positioning
      };
    }

    // Fallback: use start of range
    const startRect = range.getBoundingClientRect();
    if (startRect.width > 0) {
      return {
        x: startRect.left,
        y: startRect.top,
        rect: startRect,
      };
    }
  } catch (err) {
    console.warn('[WordSnap] Failed to get selection rect:', err.message);
  }

  return null;
}

function getSelectedText() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return '';
  return sel.toString().trim();
}

/**
 * Validate that the selected text looks like an English word
 */
function isValidWord(text) {
  if (!text || text.length === 0) return false;
  if (text.length > CONFIG.maxWordLength) return false;
  
  const clean = text.trim().toLowerCase();
  // Must be only English letters (allow hyphens and apostrophes)
  if (!/^[a-zA-Z'-]+$/.test(clean)) return false;
  // Must have at least one letter
  if (!/[a-zA-Z]/.test(clean)) return false;
  // Filter out very common short non-words
  const stopWords = new Set(['a', 'i', 's', 't', 'd', 'm', 're', 'll', 've']);
  if (stopWords.has(clean) && clean.length <= 2) return false;
  
  return true;
}

function isInsideOurUI(el) {
  return el.closest('.wordsnap-tooltip') !== null 
    || el.closest('#wordsnap-popup') !== null;
}

// ========================
// Debounce Helper
// ========================

let debounceTimer = null;
function debounce(fn, delay) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(fn, delay);
}

// ========================
// Translation & Display
// ========================

async function showTranslationAtCursor(word, x, y, selRect = null) {
  // Save selection rect for final positioning
  lastSelRect = selRect;
  
  // Avoid re-translating same word
  if (word.toLowerCase() === lastSelection && currentTooltip) {
    repositionTooltip(x, y);
    resetAutoHide();
    return;
  }
  
  lastSelection = word;
  
  if (currentTooltip) hideTooltip(true);
  
  isProcessing = true;
  createLoadingTooltip(word, x, y);

  // Early check: is extension context still valid?
  // This happens when user refreshes the extension while pages are open.
  if (!chrome.runtime || !chrome.runtime.id) {
    showErrorTooltip(word, '扩展已更新，请刷新此页面 (F5)', x, y);
    isProcessing = false;
    return;
  }

  const MAX_RETRIES = 2;  // Reduced from 3 — no point retrying dead connections
  let lastError = null;
  
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`[WordSnap] TRANSLATE attempt ${attempt}/${MAX_RETRIES}:`, word);
      
      let result;
      try {
        result = await chrome.runtime.sendMessage({
          type: 'TRANSLATE',
          payload: { word },
        });
      } catch (sendError) {
        // Catch the specific "Extension context invalidated" error
        const msg = sendError?.message || '';
        if (msg.includes('context invalidated') || 
            msg.includes('Extension context') ||
            msg.includes('disconnected')) {
          console.warn(`[WordSnap] Extension context lost (attempt ${attempt}):`, msg);
          if (attempt < MAX_RETRIES) {
            // Wait a bit — sometimes Chrome reconnects after extension reload
            await new Promise(r => setTimeout(r, 800));
            continue;
          }
          throw new Error('扩展已更新或重新加载，请刷新页面 (F5)');
        }
        throw sendError;  // Re-throw other errors normally
      }
      
      // Check Chrome extension context validity via lastError
      if (chrome.runtime.lastError) {
        const errMsg = chrome.runtime.lastError.message || '';
        if (errMsg.includes('context invalidated') || !chrome.runtime.id) {
          throw new Error('扩展已更新，请刷新页面 (F5)');
        }
        throw new Error(chrome.runtime.lastError.message || '扩展通信错误');
      }
      
      console.log('[WordSnap] Response:', { 
        err: result?.error, 
        word: result?.word,
        keys: result ? Object.keys(result).join(',') : 'null'
      });
      
      if (!result) {
        if (attempt < MAX_RETRIES) {
          lastError = new Error('扩展未响应');
          await new Promise(r => setTimeout(r, 500 * attempt));
          continue;
        }
        throw new Error(lastError?.message || '扩展未响应，请刷新页面或重启扩展');
      }
      
      if (result.error) throw new Error(result.error);
      
      showTranslationResult(result, word, x, y);
      return; // Success — exit
      
    } catch (error) {
      lastError = error;
      console.warn(`[WordSnap] Attempt ${attempt} failed:`, error.message);
      
      // Don't retry on these known-unrecoverable errors
      const msg = error.message || '';
      if (msg.includes('请刷新页面') || 
          msg.includes('请选择') || 
          msg.includes('Translation failed') ||
          attempt === MAX_RETRIES) {
        break;
      }
      
      if (attempt < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, 500 * attempt));
      }
    }
  }
  
  showErrorTooltip(word, lastError?.message || '翻译失败', x, y);
  isProcessing = false;
}

// ========================
// Tooltip Creation & Management
// ========================

function createLoadingTooltip(word, x, y) {
  const tooltip = createTooltipElement(`
    <div class="ws-loading">
      <div class="ws-spinner"></div>
      <span>正在翻译 "${escapeHtml(word)}"...</span>
    </div>
  `, { word });
  positionTooltip(tooltip, x, y, lastSelRect);
  document.body.appendChild(tooltip);
  currentTooltip = tooltip;
}

function showTranslationResult(result, originalWord, x, y) {
  if (!currentTooltip) return;
  
  const posColors = {
    noun: '#8B6914',
    verb: '#6B8E23', 
    adjective: '#4682B4',
    adverb: '#9370DB',
  };
  const posLabels = {
    noun: '名词',
    verb: '动词',
    adjective: '形容词',
    adverb: '副词',
  };
  // For examples section
  const posEmoji = {
    noun: '🔵',
    verb: '🟢',
    adjective: '🟡',
    adverb: '🟣',
  };

  // Collect all Chinese translations as primary display
  let primaryZh = [];
  let posSections = [];
  
  const meanings = result.meanings || {};
  const posKeys = Object.keys(meanings);
  
  for (const pos of posKeys) {
    const defs = meanings[pos];
    if (!defs || defs.length === 0) continue;
    
    const color = posColors[pos] || '#666';
    const label = posLabels[pos] || pos;
    
    // Collect Chinese translations (primary, prominent)
    const zhList = defs.map(d => d.zh).filter(Boolean);
    if (zhList.length > 0) {
      primaryZh.push({ label, color, texts: zhList });
    }
    
    // Build collapsible English details
    const enDetails = defs.map((d, i) => {
      const parts = [];
      if (d.en) parts.push(escapeHtml(d.en));
      if (d.example) parts.push(`<span class="ws-example-inline">📝 ${escapeHtml(d.example)}</span>`);
      return `<div class="ws-en-detail">${parts.join('<br>')}</div>`;
    }).join('');
    
    if (enDetails) {
      posSections.push(`
        <div class="ws-pos-section">
          <span class="ws-pos-tag" style="background:${color};color:#fff;">${label}</span>
          ${enDetails}
        </div>
      `);
    }
  }

  // === Correction notice (when partial word was auto-corrected) ===
  let correctionNotice = '';
  if (result.originalWord && result.correctedWord && result.originalWord !== result.correctedWord) {
    correctionNotice = `
      <div class="ws-correction-notice">
        <span class="ws-correction-icon">✏️</span>
        <span class="ws-correction-text">
          已修正为 
          <strong>${escapeHtml(result.correctedWord)}</strong>
          <span class="ws-correction-method">（${escapeHtml(result.correctionMethod)}）</span>
        </span>
      </div>
    `;
  }

  // === Examples section — grouped by POS for oral practice ===
  let examplesSection = '';
  if (result.examples && result.examples.length > 0) {
    // Group examples by POS
    const groupedExamples = {};
    for (const ex of result.examples) {
      const pos = ex.pos || 'noun';
      if (!groupedExamples[pos]) groupedExamples[pos] = [];
      groupedExamples[pos].push(ex);
    }

    // Build POS-grouped example sections
    const posExampleBlocks = Object.entries(groupedExamples).map(([pos, examples]) => {
      const color = posColors[pos] || '#666';
      const label = posLabels[pos] || pos;
      const emoji = posEmoji[pos] || '📌';
      
      const items = examples.map(ex => `
        <div class="ws-example-item">
          <p class="ws-example-en">${escapeHtml(ex.en)}${ex.source === 'generated' ? '<span class="ws-ex-gen-tag">口语练习</span>' : ''}</p>
          ${ex.zh ? `<p class="ws-example-zh">${escapeHtml(ex.zh)}</p>` : ''}
        </div>
      `).join('');
      
      return `
        <div class="ws-example-pos-group">
          <span class="ws-example-pos-header" style="border-left-color:${color}">
            ${emoji} ${label}用法
          </span>
          <div class="ws-example-items">${items}</div>
        </div>
      `;
    }).join('');
    
    examplesSection = `
      <div class="ws-examples-section">
        <div class="ws-examples-title">💬 口语例句</div>
        ${posExampleBlocks}
      </div>
    `;
  }

  const audioBtn = result.audioUrl ? `
    <button class="ws-audio-btn" data-audio="${result.audioUrl}" title="播放发音">🔊</button>
  ` : `<button class="ws-audio-btn ws-tts-btn" data-word="${result.word}" title="TTS发音">🔊</button>`;

  const hasDetails = posSections.length > 0;
  const detailSection = hasDetails ? `
    <div class="ws-detail-toggle" id="ws-toggle">▸ 英文释义</div>
    <div class="ws-detail-content" id="ws-details" style="display:none;">
      ${posSections.join('')}
    </div>
  ` : '';

  // If no translation at all, show a gentle message
  if (primaryZh.length === 0) {
    currentTooltip.innerHTML = `
      <div class="ws-tooltip-header">
        <span class="ws-word">${escapeHtml(originalWord)}</span>
        ${correctionNotice}
      </div>
      <div class="ws-tooltip-body">
        <p class="ws-no-translation">😅 未找到该词的中文释义，已跳过保存</p>
        ${examplesSection}
      </div>
      <div class="ws-tooltip-footer">
        <span class="ws-brand">📖 WordSnap</span>
      </div>
    `;
  } else {
    currentTooltip.innerHTML = `
      <div class="ws-tooltip-header">
        <span class="ws-word">${escapeHtml(result.word)}</span>
        ${result.phonetic ? `<span class="ws-phonetic">${escapeHtml(result.phonetic)}</span>` : ''}
        <span class="ws-count">${result.totalLookups}次</span>
        ${audioBtn}
      </div>
      ${correctionNotice}
      <div class="ws-tooltip-body">
        <!-- Primary: Chinese translations, large and clear -->
        <div class="ws-primary-zh">
          ${primaryZh.map(p => `
            <div class="ws-zh-group">
              <span class="ws-pos-mini" style="background:${p.color}">${p.label}</span>
              <span class="ws-zh-text">${p.texts.join('；')}</span>
            </div>
          `).join('')}
        </div>
        <!-- Collapsible English details -->
        ${detailSection}
        <!-- Example sentences -->
        ${examplesSection}
      </div>
      <div class="ws-tooltip-footer">
        <span class="ws-brand">📖 WordSnap</span>
      </div>
    `;
  }

  // Toggle detail section
  const toggle = currentTooltip.querySelector('#ws-toggle');
  const details = currentTooltip.querySelector('#ws-details');
  if (toggle && details) {
    toggle.addEventListener('click', () => {
      const hidden = details.style.display === 'none';
      details.style.display = hidden ? 'block' : 'none';
      toggle.textContent = hidden ? '▾ 收起英文释义' : '▸ 英文释义';
    });
  }

  // Audio button handler
  currentTooltip.querySelector('.ws-audio-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    playAudio(currentTooltip);
  });

  // Re-init drag: innerHTML destroyed old header + its mousedown listener
  initDragOnTooltip(currentTooltip);

  positionTooltip(currentTooltip, x, y, lastSelRect);
  resetAutoHide();
}

function showErrorTooltip(word, errorMsg, x, y) {
  if (!currentTooltip) return;
  
  currentTooltip.innerHTML = `
    <div class="ws-tooltip-header">
      <span class="ws-word">${escapeHtml(word.toUpperCase())}</span>
      <span class="ws-error-badge">⚠️</span>
    </div>
    <div class="ws-tooltip-body">
      <p class="ws-error-msg">${escapeHtml(errorMsg || '翻译失败，请检查网络或后端服务')}</p>
    </div>
  `;
  
  // Re-init drag: innerHTML destroyed old header + its mousedown listener
  initDragOnTooltip(currentTooltip);
  
  positionTooltip(currentTooltip, x, y, lastSelRect);
  resetAutoHide(4000);  // Auto-hide errors faster
}

function createTooltipElement(content, meta = {}) {
  const el = document.createElement('div');
  el.className = 'wordsnap-tooltip';
  el.setAttribute('role', 'tooltip');
  el.innerHTML = content;
  el.dataset.word = meta.word || '';
  
  // Standard hover events (always present)
  el.addEventListener('mouseenter', () => clearTimeout(hideTimeout));
  el.addEventListener('mouseleave', () => resetAutoHide());
  
  // Initialize drag on this tooltip
  initDragOnTooltip(el);
  
  return el;
}

// ========================
// Drag-to-Move (standalone initializer)
// ========================
// MUST be called every time tooltip's innerHTML is replaced,
// because innerHTML destroys all child element event listeners.

function initDragOnTooltip(el) {
  const header = el.querySelector('.ws-tooltip-header');
  if (!header) return;
  
  header.style.cursor = 'grab';
  
  header.addEventListener('mousedown', (e) => {
    // Only left-click drag; ignore buttons inside header
    if (e.button !== 0 || e.target.closest('button, .ws-audio-btn')) return;
    
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    
    const rect = el.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    
    header.style.cursor = 'grabbing';
    el.style.transition = 'none';
    el.classList.add('ws-dragging');
    
    e.preventDefault();
  });
}

// Global mouse events for dragging
document.addEventListener('mousemove', (e) => {
  if (!isDragging || !currentTooltip) return;
  
  try {
    // Calculate new position
    let newLeft = e.clientX - dragOffsetX;
    let newTop = e.clientY - dragOffsetY;
    
    // Constrain to viewport
    const viewWidth = window.innerWidth;
    const viewHeight = window.innerHeight;
    const tooltipRect = currentTooltip.getBoundingClientRect();
    
    // Don't let it go completely off-screen (keep at least 20px visible)
    newLeft = Math.max(-tooltipRect.width + 40, Math.min(viewWidth - 40, newLeft));
    newTop = Math.max(0, Math.min(viewHeight - 40, newTop));
    
    // Switch to fixed positioning for smooth dragging
    currentTooltip.style.position = 'fixed';
    currentTooltip.style.left = `${newLeft}px`;
    currentTooltip.style.top = `${newTop}px`;
  } catch (err) {
    // Safety: if tooltip was removed mid-drag, stop gracefully
    isDragging = false;
  }
});

document.addEventListener('mouseup', () => {
  if (!isDragging || !currentTooltip) return;
  
  try {
    isDragging = false;
    currentTooltip.style.transition = '';
    currentTooltip.classList.remove('ws-dragging');
    
    // Restore cursor on header
    const header = currentTooltip.querySelector('.ws-tooltip-header');
    if (header) header.style.cursor = 'grab';
  } catch (err) {
    // Tooltip may have been removed — just reset state
    isDragging = false;
  }
});

function positionTooltip(tooltip, x, y, selRect = null) {
  const viewWidth = window.innerWidth;
  const viewHeight = window.innerHeight;
  
  let left, top;

  if (selRect) {
    // ★ Smart positioning: attach to the selected text's bounding rect
    // Position tooltip below and slightly left of the selection
    left = selRect.left;
    top = selRect.bottom + window.scrollY + 6;  // 6px gap below text
    
    // If tooltip would go off right edge, align right edge instead
    const tooltipWidth = 340;  // Approximate max width
    if (left + tooltipWidth > viewWidth - 8) {
      left = viewWidth - tooltipWidth - 8;
    }
    // Don't go too far left
    if (left < 5) left = 5;
    
    // If tooltip would go below viewport, flip to above selection
    const tooltipMaxHeight = 480;
    if (top + tooltipMaxHeight > window.scrollY + viewHeight) {
      top = selRect.top + window.scrollY - tooltipMaxHeight - 6;
    }
    if (top < 5) top = 5;
    
    tooltip.style.position = 'absolute';
  } else {
    // Fallback: cursor-based positioning (original behavior)
    left = x + 12;
    top = y + 18;
    
    if (left + 360 > viewWidth) left = x - 362;
    if (left < 5) left = 5;
    
    if (top + 500 > viewHeight + window.scrollY) top = y - 510;
    if (top < 5) top = 5;
    
    tooltip.style.position = 'fixed';
  }
  
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function repositionTooltip(x, y) {
  if (currentTooltip) positionTooltip(currentTooltip, x, y, lastSelRect);
}

function resetAutoHide(delay) {
  clearTimeout(hideTimeout);
  hideTimeout = setTimeout(hideTooltip, delay || CONFIG.autoHideDelay);
}

function hideTooltip(immediate = false) {
  if (!currentTooltip) return;
  
  clearTimeout(hideTimeout);
  
  if (immediate) {
    currentTooltip.remove();
    currentTooltip = null;
    return;
  }
  
  currentTooltip.classList.add('ws-fade-out');
  setTimeout(() => {
    if (currentTooltip) {
      currentTooltip.remove();
      currentTooltip = null;
    }
  }, 300);
}

// ========================
// Audio Playback
// ========================

function playAudio(tooltipEl) {
  const audioBtn = tooltipEl.querySelector('.ws-audio-btn');
  const audioUrl = audioBtn?.dataset.audio;
  const ttsWord = audioBtn?.dataset.word;
  
  if (audioUrl) {
    const audio = new Audio(audioUrl);
    audio.play().catch(() => fallbackTTS(ttsWord));
  } else if (ttsWord) {
    fallbackTTS(ttsWord);
  }
}

function fallbackTTS(word) {
  try {
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US';
    utterance.rate = 0.85;
    speechSynthesis.speak(utterance);
  } catch {}
}

// ========================
// Utility
// ========================

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Handle context menu messages from background
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'CONTEXT_MENU_TRANSLATE') {
    const word = message.payload?.word;
    if (word && isValidWord(word)) {
      // Use center of viewport as position
      showTranslationAtCursor(
        word, 
        window.innerWidth / 2, 
        window.innerHeight / 3
      );
    }
  }
});

// Global error handler for debugging
window.addEventListener('error', (e) => {
  console.error('[WordSnap] Uncaught error:', e.message, 'at:', e.filename, ':', e.lineno);
});

window.addEventListener('unhandledrejection', (e) => {
  console.error('[WordSnap] Unhandled promise rejection:', e.reason);
});

console.log('📖 WordSnap Content Script loaded');
