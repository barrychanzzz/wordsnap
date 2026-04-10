/**
 * WordSnap Background Service Worker
 * Handles: API proxy, message routing, daily sync scheduling
 */

// ========================
// Configuration
// ========================

const CONFIG = {
  // Backend server URL (can be configured by user)
  serverUrl: 'http://localhost:3210',
  
  // Cache TTL for translations (ms) - avoid re-fetching same word within this window
  cacheTTL: 10 * 60 * 1000,  // 10 minutes
  
  // Sync interval for daily snapshots
  snapshotSyncInterval: 5 * 60 * 1000,  // 5 minutes
};

// In-memory translation cache
const translationCache = new Map();

// ========================
// Installation & Setup
// ========================

chrome.runtime.onInstalled.addListener((details) => {
  console.log('📖 WordSnap installed:', details.reason);
  
  if (details.reason === 'install') {
    initializeSettings();
    createContextMenu();
  }
  
  // Start periodic sync
  startSnapshotSync();
});

function initializeSettings() {
  chrome.storage.local.set({
    serverUrl: CONFIG.serverUrl,
    totalTranslations: 0,
    firstUseDate: new Date().toISOString(),
  });
}

function createContextMenu() {
  chrome.contextMenus.create({
    id: 'wordsnap-translate',
    title: '📖 用 WordSnap 翻译 "%s"',
    contexts: ['selection'],
  });
  
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'wordsnap-translate' && info.selectionText) {
      const word = info.selectionText.trim().split(/\s+/)[0];  // Take only first word
      
      // Send to content script for display
      chrome.tabs.sendMessage(tab.id, {
        type: 'CONTEXT_MENU_TRANSLATE',
        payload: { word },
      }).catch(() => {
        console.log('Content script not ready in this tab');
      });
    }
  });
}

function startSnapshotSync() {
  // Trigger initial sync
  syncSnapshot();
  
  // Then set interval
  setInterval(syncSnapshot, CONFIG.snapshotSyncInterval);
}

async function syncSnapshot() {
  try {
    await fetch(`${getServerUrl()}/api/dashboard`);
  } catch {}
}

// ========================
// Server URL Management
// ========================

async function getServerUrl() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['serverUrl'], (result) => {
      resolve(result.serverUrl || CONFIG.serverUrl);
    });
  });
}

async function setServerUrl(url) {
  await chrome.storage.local.set({ serverUrl: url });
  CONFIG.serverUrl = url;
}

// ========================
// Message Router (Central Hub)
// ========================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { type, payload } = message;
  
  switch (type) {
    case 'TRANSLATE':
      handleTranslate(payload)
        .then(sendResponse)
        .catch(err => sendResponse({ error: err.message }));
      return true;  // Keep channel open for async response
      
    case 'GET_CONFIG':
      getServerUrl().then(url => sendResponse({ serverUrl: url }));
      return true;
      
    case 'SET_CONFIG':
      setServerUrl(payload.serverUrl).then(() => 
        sendResponse({ success: true })
      );
      return true;
      
    case 'PING':
      sendResponse({ pong: true, timestamp: Date.now() });
      break;
      
    default:
      console.warn('Unknown message type:', type);
  }
  
  return false;
});

/**
 * Handle translation request:
 * 1. Check cache first
 * 2. If not cached or stale, proxy to backend
 */
async function handleTranslate({ word }) {
  console.log('[WordSnap BG] handleTranslate called with:', word);
  const cacheKey = word.toLowerCase();
  const cached = translationCache.get(cacheKey);
  
  // Return cached result if fresh
  if (cached && (Date.now() - cached.timestamp < CONFIG.cacheTTL)) {
    console.log('[WordSnap BG] Cache hit for:', word);
    return cached.data;
  }
  
  try {
    const serverUrl = await getServerUrl();
    console.log('[WordSnap BG] Fetching from:', `${serverUrl}/api/translate`);
    
    const response = await fetch(`${serverUrl}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ word }),
    });
    
    console.log('[WordSnap BG] Response status:', response.status);
    
    if (!response.ok) {
      const errData = await response.json().catch(() => ({ error: 'Request failed' }));
      console.error('[WordSnap BG] API error:', errData);
      throw new Error(errData.error || `Translation failed (${response.status})`);
    }
    
    const data = await response.json();
    
    if (!data.success) throw new Error(data.error || 'Translation failed');
    
    // Cache the result
    translationCache.set(cacheKey, {
      data: data.data,
      timestamp: Date.now(),
    });
    
    console.log('[WordSnap BG] Translation success for:', word);
    return data.data;
  } catch (error) {
    console.error('[WordSnap BG] Translation error:', error.message);
    throw error;
  }
}

// ========================
// Badge counter
// ========================

function updateBadgeCount(count) {
  if (count > 0) {
    chrome.action.setBadgeText({ text: count > 99 ? '99+' : String(count) });
    chrome.action.setBadgeBackgroundColor({ color: '#8B6914' });  // Warm gold/brown
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// Export for use in other modules (via global scope in SW)
