/**
 * Translation Engine - WordSnap
 * Uses Oxford Dictionary API (primary) + Free Dictionary API (fallback) + MyMemory for Chinese translations
 */
import { findOrCreateWord, addTranslation, updatePhonetic } from '../db/database.js';

// Correct API endpoints (verified working 2026-04)
const OXFORD_API_BASE = 'https://od-api.oxforddictionaries.com/api/v2/entries/en-gb';
const OXFORD_APP_ID = process.env.OXFORD_APP_ID || '';
const OXFORD_APP_KEY = process.env.OXFORD_APP_KEY || '';
const DICT_API_BASE = 'https://api.dictionaryapi.dev/api/v1/entries/en/';
const MYMEMORY_API_BASE = 'https://api.mymemory.translated.net/get';
const WIKTIONARY_API_BASE = 'https://en.wiktionary.org/w/api.php';

// Map any part-of-speech string to our 4 categories
const VALID_POS = ['noun', 'verb', 'adjective', 'adverb'];

function normalizePOS(pos) {
  if (!pos) return 'noun';
  
  const cleaned = pos.toLowerCase().trim()
    .replace(/[.\d\(\)\[\]#]/g, '')
    .trim();
  
  // Direct match
  if (VALID_POS.includes(cleaned)) return cleaned;
  
  // Prefix matching (e.g. "adjectival" → "adjective")
  for (const v of VALID_POS) {
    if (cleaned.startsWith(v)) return v;
  }
  
  // Suffix heuristics as last resort
  if (/ly$/.test(cleaned)) return 'adverb';
  if (/ous|ive|able|ible|al|ic|ent|ant|ary|ory|ful|less|ish$/.test(cleaned)) return 'adjective';
  
  return 'noun'; // safe default
}

// ========================
// Dictionary API (v1 format)
// ========================

/**
 * Clean and normalize IPA phonetic strings
 * Fixes: tie-bars, parenthesized variants, truncation artifacts
 */
function cleanPhonetic(raw) {
  if (!raw || typeof raw !== 'string') return '';
  
  let p = raw.trim();
  
  // Must start with / or [
  if (!p.startsWith('/') && !p.startsWith('[')) return '';
  
  // Remove tie-bar combining chars (e.g., d͡ʒ → dʒ, t͡ʃ → t͡ʃ)
  p = p.replace(/\u0361/g, ''); // U+0361 COMBINING DOUBLE INVERTED BREVE
  
  // Remove parenthesized alternative sounds like (ɹ), (ə), etc.
  p = p.replace(/[()]/g, '');
  
  // Remove syllable separator dots (optional — keep for readability)
  // Commented out: some users prefer dots for syllable breaks
  // p = p.replace(/(?<=[^\s])\.(?=[aeiouəɪɛɔʊɑæɒʌɜɚɝɹ])/gi, '');
  
  // Fix truncated phonetics ending with hyphen (e.g., /ˈkjɔː-/)
  if (p.endsWith('-') && p.length < 10) {
    return ''; // Reject obviously truncated entries
  }
  
  // Minimum viable length: /x/ = 3 chars
  if (p.length < 4) return '';
  
  // Ensure proper closing
  const openChar = p[0];
  const closeChar = openChar === '/' ? '/' : ']';
  if (!p.endsWith(closeChar)) {
    p += closeChar;
  }
  
  return p;
}

/**
 * Select the best phonetic from an array of phonetic objects
 * Strategy: pick the longest valid (non-truncated) phonetic
 */
function selectBestPhonetic(phonetics) {
  if (!phonetics || !Array.isArray(phonetics) || phonetics.length === 0) {
    return '';
  }
  
  const candidates = [];
  
  for (const p of phonetics) {
    const raw = (p.text || '').trim();
    if (!raw) continue; // Skip empty (like resilient's case)
    
    const cleaned = cleanPhonetic(raw);
    if (!cleaned) continue; // Skip invalid after cleaning
    
    candidates.push({ cleaned, raw, length: cleaned.length });
  }
  
  if (candidates.length === 0) return '';
  
  // Sort by length descending — longer phonetics tend to be more complete
  candidates.sort((a, b) => b.length - a.length);
  
  return candidates[0].cleaned;
}

async function fetchFromDictionary(word) {
  try {
    const response = await fetch(`${DICT_API_BASE}${encodeURIComponent(word)}`);
    
    if (!response.ok) {
      if (response.status === 404) return null;
      throw new Error(`Dictionary API ${response.status}`);
    }
    
    const data = await response.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    
    const entry = data[0];
    const wordText = entry.word || word;
    
    // Extract phonetic — use smart selection (longest valid, clean)
    let phonetic = '';
    if (entry.phonetics && Array.isArray(entry.phonetics)) {
      phonetic = selectBestPhonetic(entry.phonetics);
    }
    
    // Extract audio URL
    let audioUrl = '';
    if (entry.phonetics && Array.isArray(entry.phonetics)) {
      const withAudio = entry.phonetics.find(p => p.audio);
      if (withAudio) audioUrl = withAudio.audio;
    }
    
    // Extract meanings — v1 format uses `meaning` object { pos: [defs...] }
    const meanings = [];
    const meaningObj = entry.meaning; // NOT entry.meanings
    
    if (typeof meaningObj === 'object' && meaningObj !== null) {
      for (const [posRaw, defs] of Object.entries(meaningObj)) {
        if (Array.isArray(defs) && defs.length > 0) {
          const pos = normalizePOS(posRaw);
          for (const def of defs.slice(0, 2)) { // Max 2 definitions per POS
            if (def && typeof def === 'object') {
              meanings.push({
                partOfSpeech: pos,
                definitionEn: def.definition || '',
                exampleSentence: def.example || '',
              });
            }
          }
        }
      }
    }
    
    // If still no meanings, create a basic noun entry
    if (meanings.length === 0) {
      meanings.push({
        partOfSpeech: 'noun',
        definitionEn: wordText,
        exampleSentence: '',
      });
    }
    
    return { word: wordText, phonetic, audioUrl, meanings };
  } catch (error) {
    console.error(`Dict error "${word}":`, error.message);
    return null;
  }
}

// ========================
// Oxford Dictionaries API (Primary)
// ========================

/**
 * Fetch dictionary data from the Oxford Dictionaries API.
 * Returns the same shape as fetchFromDictionary() for seamless swapping.
 * 
 * Oxford API response structure:
 * results[0].lexicalEntries[].entries[].senses[]
 *   → definitions[], examples[], pronunciations[] (phonetic + audio)
 */
async function fetchFromOxford(word) {
  // Check if credentials are configured
  if (!OXFORD_APP_ID || !OXFORD_APP_KEY) {
    console.log('    [oxford] Skipped: no APP_ID/APP_KEY in .env');
    return null;
  }

  try {
    const url = `${OXFORD_API_BASE}/${encodeURIComponent(word.toLowerCase())}`;
    const response = await fetch(url, {
      headers: {
        'app_id': OXFORD_APP_ID,
        'app_key': OXFORD_APP_KEY,
        'Accept': 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) return null;
    if (response.status === 403 || response.status === 401) {
      console.error(`    [oxford] Auth failed (${response.status}): check APP_ID and APP_KEY`);
      return null;  // Don't throw — let fallback handle it
    }
    if (!response.ok) {
      console.warn(`    [oxford] HTTP ${response.status} for "${word}"`);
      return null;
    }

    const data = await response.json();
    
    if (!data.results || !Array.isArray(data.results) || data.results.length === 0) {
      return null;
    }

    const result = data.results[0];
    const wordText = result.word || word;

    // === Extract phonetic ===
    let phonetic = '';
    let audioUrl = '';

    for (const lexEntry of result.lexicalEntries || []) {
      for (const entry of lexEntry.entries || []) {
        for (const pron of entry.pronunciations || []) {
          if (pron.phoneticSpelling && !phonetic) {
            phonetic = cleanPhonetic(pron.phoneticSpelling);
          }
          if (pron.audioUrl && !audioUrl) {
            audioUrl = pron.audioUrl;
          }
          if (phonetic && audioUrl) break;
        }
        // Also check lexicalEntry-level pronunciations
        for (const pron of lexEntry.pronunciations || []) {
          if (pron.phoneticSpelling && !phonetic) {
            phonetic = cleanPhonetic(pron.phoneticSpelling);
          }
          if (pron.audioUrl && !audioUrl) {
            audioUrl = pron.audioUrl;
          }
          if (phonetic && audioUrl) break;
        }
      }
      if (phonetic) break;
    }

    // === Extract meanings by part of speech ===
    const meanings = [];

    for (const lexEntry of result.lexicalEntries || []) {
      const posRaw = lexEntry.lexicalCategory?.id || lexEntry.lexicalCategory || '';
      const pos = normalizePOS(posRaw);

      for (const entry of lexEntry.entries || []) {
        const senses = extractSensesRecursively(entry.senses || [], pos, 0);
        
        for (const s of senses.slice(0, 3)) {  // Max 3 per POS
          meanings.push({
            partOfSpeech: pos,
            definitionEn: s.definition || '',
            exampleSentence: s.example || '',
          });
        }
      }
    }

    // If still no meanings, create a basic noun entry
    if (meanings.length === 0) {
      meanings.push({
        partOfSpeech: 'noun',
        definitionEn: wordText,
        exampleSentence: '',
      });
    }

    return { word: wordText, phonetic, audioUrl, meanings };
  } catch (error) {
    console.warn(`    [oxford] Error for "${word}":`, error.message);
    return null;
  }
}

/**
 * Recursively extract senses from Oxford's nested sense/subsense structure.
 * Oxford can have sense → subsense → subsense up to several levels deep.
 * 
 * @param {Array} senses - Array of sense objects
 * @param {string} pos - Part of speech
 * @param {number} depth - Current recursion depth
 * @returns {Array} Flattened array of {definition, example}
 */
function extractSensesRecursively(senses, pos, depth) {
  if (!senses || !Array.isArray(senses)) return [];
  
  // Prevent infinite loops — max 3 levels deep
  if (depth > 3) return [];
  
  const results = [];
  
  for (const sense of senses) {
    // This sense's own definition & example
    if (sense.definitions && Array.isArray(sense.definitions) && sense.definitions[0]) {
      results.push({
        definition: sense.definitions[0],
        example: (sense.examples && sense.examples[0]?.text) || '',
      });
    }
    
    // Cross-references (like "see also") — skip these
    if (sense.crossReferenceMarkers) continue;
    
    // Recurse into subsenses (nested)
    if (sense.subsenses && sense.subsenses.length > 0) {
      results.push(...extractSensesRecursively(sense.subsenses, pos, depth + 1));
    }
    
    // Also recurse into "entries" inside a sense (rare but possible)
    if (sense.entries) {
      for (const subEntry of sense.entries) {
        if (subEntry.senses) {
          results.push(...extractSensesRecursively(subEntry.senses, pos, depth + 1));
        }
      }
    }
  }
  
  return results;
}

// ========================
// Free Dictionary API (Fallback)
// ========================

/**
 * Common Traditional Chinese → Simplified mappings.
 * MyMemory sometimes returns TC even when we request zh-CN.
 */
const TRAD_TO_SIMPL = {
  '開心': '开心', '快樂': '快乐', '學習': '学习', '觀看': '观看',
  '喜歡': '喜欢', '時間': '时间', '問題': '问题', '關於': '关于',
  '可以': '可以', '這個': '这个', '那個': '那个', '這裡': '这里',
  '那裡': '那里', '因為': '因为', '所以': '所以', '已經': '已经',
  '沒有': '没有', '什麼': '什么', '怎麼': '怎么', '對於': '对于',
  '發現': '发现', '變得': '变得', '應該': '应该', '感覺': '感觉',
  '計劃': '计划', '嘗試': '尝试', '承諾': '承诺', '壓力': '压力',
  '練習': '练习', '最終': '最终', '處理': '处理', '結果': '结果',
  '經常': '经常', '通常': '通常', '可能': '可能', '重要': '重要',
  '需要': '需要', '知道': '知道', '想要': '想要', '認為': '认为',
  '現在': '现在', '還是': '还是', '或者': '或者', '他們': '他们',
  '它們': '它们', '她們': '她们', '我們': '我们', '你們': '你们',
  '看看': '看看', '說話': '说话', '說明': '说明', '解釋': '解释',
  '詳細': '详细', '複雜': '复杂', '簡單': '简单', '難以': '难以',
  '並且': '并且', '關係': '关系', '聯繫': '联系', '影響': '影响',
  '進行': '进行', '準備': '准备', '決定': '决定', '完成': '完成',
  '開始': '开始', '繼續': '继续', '改變': '改变', '保持': '保持',
};

/**
 * Check if a string contains Traditional Chinese characters (not in SC).
 * Uses a simple heuristic: presence of known TC-only chars.
 */
function hasTraditionalChinese(text) {
  // Common TC-only characters (rarely used in SC)
  const tcChars = /[\u958b\u559c\u6a02\u5b78\u7fd2\u89c0\u770b\u559c\u6b61\u6642\u9593\u554f\u984c\u95dc\u65bc\u9019\u500b\u90a3\u500b\u9019\u88e1\u90a3\u88e1\u56e0\u70ba\u6240\u4ee5\u5df2\u7d93\u6c92\u6709\u4ec0\u9ebc\u600e\u9ebc\u5c0d\u65bc\u767c\u73fe\u8b8a\u5f97\u61C9\u8A72\u611F\u89BA\u8A08\u5283\u5617\u8A66\u627F\u8AFE\u58D3\u529B\u7DF4\u7FD2\u6700\u7EC8\u8655\u7406\u7D50\u679C\u7D93\u5E38\u901A\u5E38\u53EF\u80FD\u91CD\u8981\u9700\u8981\u77E5\u9053\u60F3\u8981\u8A8D\u70BA\u73FE\u5728\u9084\u662F\u6216\u8005\u4ED6\u5011\u5B83\u5011\u5979\u5011\u6211\u5011\u4F60\u5011]/;
  return tcChars.test(text);
}

/**
 * Convert Traditional Chinese to Simplified using our mapping table.
 */
function tradToSimplified(text) {
  let result = text;
  for (const [tc, sc] of Object.entries(TRAD_TO_SIMPL)) {
    result = result.replace(new RegExp(tc, 'g'), sc);
  }
  return result;
}

/**
 * Garbage patterns to reject from translation results.
 * These indicate failed or low-quality translations.
 */
const GARBAGE_PATTERNS = [
  /^[nva]\./i,           // "n.阐述", "v.run", "adj.happy"
  /^\s*$/,                // Empty / whitespace only
  /^[a-z]{3,}$/i,         // Pure Latin (no actual translation)
  /\[.*?\]$/,             // Trailing bracketed content
  /^[-=+#]+$/,            // Symbol-only
];

// ========================
// Translation Correction Table
// ========================
// Words where MyMemory consistently returns wrong translations.
// Maps: word+pos → correct translation (or just word → fallback)
// Priority: higher than any API result.

const TRANSLATION_OVERRIDES = {
  // === Verbs commonly mistranslated ===
  'run': { verb: '跑；跑动；运行', noun: '奔跑；跑步；运行' },
  'get': { verb: '得到；获得；变得', noun: '获得物' },
  'set': { verb: '设置；放置；设立', noun: '一套；集合' },
  'take': { verb: '拿；取；花费；接受', noun: '拿取；一次拍摄' },
  'make': { verb: '制造；做；使', noun: '制作；型号；品牌' },
  'go': { verb: '去；走；进行', noun: '尝试；围棋' },
  'come': { verb: '来；到达；出现', noun: '到来；到来时' },
  'see': { verb: '看见；理解；查看', noun: '看到；视野' },
  'know': { verb: '知道；认识；了解', noun: '知识；知晓' },
  'think': { verb: '思考；认为；想', noun: '想法；思想' },
  'want': { verb: '想要；需要', noun: '需求；缺乏' },
  'give': { verb: '给；给予；提供', noun: '给予；弹性' },
  'find': { verb: '找到；发现；查明', noun: '发现物' },
  'tell': { verb: '告诉；讲述；分辨', noun: '讲述' },
  'ask': { verb: '问；请求；要求', noun: '询问；要求' },
  'work': { verb: '工作；起作用；运作', noun: '工作；著作；作品' },
  'seem': { verb: '似乎；好像；看来', noun: '' },
  'feel': { verb: '感觉；觉得；触摸', noun: '感觉；触感' },
  'try': { verb: '尝试；努力；试用', noun: '尝试' },
  'leave': { verb: '离开；留下；遗弃', noun: '许可；假期' },
  'call': { verb: '呼叫；称呼；打电话', noun: '电话呼叫；号召' },
  'keep': { verb: '保持；保留；继续', noun: '保持；生活必需品' },
  'let': { verb: '让；允许；出租', noun: '出租；租屋' },
  'begin': { verb: '开始；起初', noun: '开始' },
  'show': { verb: '展示；显示；表明', noun: '展览；表演' },
  'hear': { verb: '听到；听见；听取', noun: '听力范围' },
  'play': { verb: '玩；演奏；扮演', noun: '游戏；戏剧；比赛' },
  'run': { verb: '跑；运行；经营', noun: '跑；运行；连续' },
  'move': { verb: '移动；搬家；感动', noun: '移动；行动；步骤' },
  'live': { verb: '居住；生活；生存', noun: '现场直播；生活' },
  'believe': { verb: '相信；认为', noun: '信仰；信念' },
  'bring': { verb: '带来；拿来；引起', noun: '带来' },
  'happen': { verb: '发生；碰巧；偶然出现', noun: '' },
  'write': { verb: '写；写作；编写', noun: '书写；文字作品' },
  'provide': { verb: '提供；供给；准备', noun: '供应；供给' },
  'sit': { verb: '坐；位于；开会', noun: '坐' },
  'stand': { verb: '站立；忍受；位于', noun: '站立；立场；摊位' },
  'lose': { verb: '丢失；输掉；失去', noun: '失败；损失' },
  'pay': { verb: '支付；付款；有利', noun: '工资；报酬' },
  'meet': { verb: '遇见；满足；迎接', noun: '会议；运动会' },
  'include': { verb: '包括；包含', noun: '' },
  'continue': { verb: '继续；延续；持续', noun: '继续；延续' },
  'change': { verb: '改变；更换；变化', noun: '改变；变化；零钱' },

  // === Adjectives ===
  'happy': { adjective: '开心的；快乐的；幸福的', noun: '快乐的人' },
  'good': { adjective: '好的；优秀的；有益的', noun: '好事；好处' },
  'new': { adjective: '新的；新鲜的', noun: '新事物' },
  'first': { adjective: '第一的；首先的', noun: '第一；冠军' },
  'last': { adjective: '最后的；上一个的', noun: '最后一人' },
  'long': { adjective: '长的；长期的', noun: '长时间；长元音' },
  'great': { adjective: '伟大的；极好的；重大的', noun: '伟人' },
  'little': { adjective: '小的；少量的', noun: '少量；几乎没有' },
  'own': { adjective: '自己的；特有的', noun: '自己的东西' },
  'other': { adjective: '其他的；另外的', noun: '其他人' },
  'old': { adjective: '老的；旧的；古老的', noun: '老人；古人' },
  'right': { adjective: '正确的；右边的；合适的', noun: '右边；权利' },
  'big': { adjective: '大的；重要的', noun: '大人物' },
  'high': { adjective: '高的；高级的；高度的', noun: '高点；最高点' },
  'different': { adjective: '不同的；有区别的', noun: '' },
  'small': { adjective: '小的；小规模的', noun: '小号；小写字母' },
  'large': { adjective: '大的；大规模的', noun: '大号' },
  'next': { adjective: '下一个的；紧接着的', noun: '下一个人' },
  'early': { adjective: '早的；早期的', noun: '清晨' },
  'important': { adjective: '重要的；重大的', noun: '重要人物' },
  'few': { adjective: '很少的；少数的', noun: '少数人' },
  'public': { adjective: '公共的；公开的', noun: '公众；大众' },
  'bad': { adjective: '坏的；糟糕的；严重的', noun: '坏人；坏事' },
  'same': { adjective: '相同的；同样的', noun: '同样的事物' },
  'able': { adjective: '能够的；有能力的', noun: '' },

  // === Nouns ===  
  'time': { noun: '时间；次数；倍', verb: '计时；安排时间' },
  'year': { noun: '年；年份；学年', verb: '年度；历时一年' },
  'people': { noun: '人们；人民；民族', verb: '居住于' },
  'way': { noun: '方式；方法；道路', verb: '为...开路' },
  'day': { noun: '天；白天；日子', verb: '度过一天' },
  'man': { noun: '男人；人类；男子', verb: '配备人员' },
  'thing': { noun: '事情；东西；物体', verb: '' },
  'world': { noun: '世界；领域；界', verb: '' },
  'life': { noun: '生命；生活；人生', verb: '活着' },
  'hand': { noun: '手；帮助；指针', verb: '传递；递交' },
  'part': { noun: '部分；零件；角色', verb: '分开；分离' },
  'place': { noun: '地方；地点；位置', verb: '放置；安置' },
  'case': { noun: '情况；案例；箱子', verb: '装箱' },
  'point': { noun: '点；要点；观点', verb: '指出；瞄准' },
  'end': { noun: '末端；结束；目标', verb: '结束；终止' },
  'side': { noun: '边；侧面；一方', verb: '支持；站在...一边' },
  'head': { noun: '头；头部；首脑', verb: '朝向；领导' },
  'problem': { noun: '问题；难题；习题', verb: '' },
  'example': { noun: '例子；范例；榜样', verb: '' },
  'resilient': { adjective: '有弹性的；有韧性的；能恢复的', noun: '' },
  'elaborate': { verb: '详细阐述；精心制作', adjective: '详尽的；精心制作的；复杂的', noun: '' },
};

function isGarbageTranslation(text) {
  if (!text || typeof text !== 'string') return true;
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;
  for (const pattern of GARBAGE_PATTERNS) {
    if (pattern.test(trimmed)) return true;
  }
  // Too many Latin letters mixed in (garbled)
  const latinCount = (trimmed.match(/[a-zA-Z]/g) || []).length;
  if (latinCount > trimmed.length * 0.4) return true;
  return false;
}

/**
 * Translate an English word/phrase to Chinese using MyMemory API.
 * Enhanced with: TC→SC conversion, garbage filtering, quality scoring.
 * 
 * @param {string} text - English text to translate
 * @param {object} opts - Options
 * @param {string} opts.pos - Part of speech hint (for context)
 * @param {number} opts.maxLen - Maximum acceptable length
 * @returns {{text: string, score: number} | null}
 */
async function translateToChinese(text, opts = {}) {
  try {
    const response = await fetch(
      `${MYMEMORY_API_BASE}?q=${encodeURIComponent(text)}&langpair=en|zh-CN`
    );
    if (!response.ok) return null;
    
    const data = await response.json();
    if (data.responseStatus !== 200 || !data.responseData?.translatedText) {
      return null;
    }
    
    let t = data.responseData.translatedText.trim();
    
    // Reject same-as-input
    if (t.toLowerCase() === text.toLowerCase()) return null;
    
    // Max length check
    const maxLen = opts.maxLen || 40;
    if (t.length > maxLen) return null;
    
    // Garbage filter
    if (isGarbageTranslation(t)) return null;
    
    // Traditional → Simplified conversion
    if (hasTraditionalChinese(t)) {
      t = tradToSimplified(t);
      // Re-check after conversion
      if (!t || t.length > maxLen) return null;
    }
    
    // Quality score (higher = better)
    let score = 100;
    
    // Prefer concise translations for single-word lookups
    if (text.split(/\s+/).length <= 2 && t.length <= 6) score += 10;
    // Penalize very long translations for short inputs
    if (text.length < 10 && t.length > 15) score -= 10;
    // Penalize if it contains punctuation artifacts
    if (/^[，。；：！？、]/.test(t)) score -= 5;
    
    return { text: t, score };
  } catch {
    return null;
  }
}

/**
 * Smart translation: tries multiple strategies and picks the best result.
 * Strategy priority:
 * 0. Translation override table (curated correct translations)
 * 1. Direct definition translation (most accurate for the specific sense)
 * 2. Word-level translation (broader, may not match specific POS)
 * 3. Context-augmented translation (word + POS hint)
 * 4. Override table fallback (if word exists but no pos match)
 */
async function smartTranslate(definitionEn, word, pos) {
  
  // Strategy 0: Check override table first (highest priority)
  const lookupKey = word.toLowerCase();
  if (TRANSLATION_OVERRIDES[lookupKey]) {
    const overrides = TRANSLATION_OVERRIDES[lookupKey];
    // Exact POS match → use it immediately
    if (pos && overrides[pos]) {
      console.log(`    [smart-zh] "${word}" (${pos}) → "${overrides[pos]}" [override-table]`);
      return overrides[pos];
    }
    // No exact pos match but word has any override → save as fallback
  }

  const candidates = [];  // Array of {text, source, score}
  
  // Strategy 1: Translate the full definition text
  if (definitionEn && definitionEn !== word && definitionEn.length <= 30) {
    const r1 = await translateToChinese(definitionEn, { pos });
    if (r1) candidates.push({ ...r1, source: 'def' });
  }
  
  // Strategy 2: Translate just the word
  const r2 = await translateToChinese(word, { pos });
  if (r2) candidates.push({ ...r2, source: 'word' });
  
  // Strategy 3: Context-augmented — prepend POS to disambiguate
  const posHints = {
    verb: '(动词)',
    noun: '(名词)',
    adjective: '(形容词)',
    adverb: '(副词)',
  };
  if (pos && posHints[pos]) {
    const r3 = await translateToChinese(`${posHints[pos]} ${word}`, { pos, maxLen: 25 });
    if (r3) {
      const cleaned = r3.text.replace(/^[（(][^）)]*[）)]\s*/, '').trim();
      if (cleaned && !isGarbageTranslation(cleaned)) {
        candidates.push({ text: cleaned, source: 'pos-hint', score: r3.score + 5 });
      }
    }
  }
  
  // Pick the highest-scored candidate
  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    const winner = candidates[0];
    
    // Final quality gate: reject known-bad translations
    const BAD_TRANSLATIONS = {
      'run': ['得分', '得分', '跑', '跑'],  // MyMemory's wrong translation for run
      'elaborate': [],  // anything from API is likely wrong
    };
    
    // If this word is in the bad list and the result matches a bad value
    const badValues = BAD_TRANSLATIONS[lookupKey];
    if (badValues && badValues.includes(winner.text)) {
      // Fall through to override table instead
    } else {
      console.log(`    [smart-zh] "${word}" (${pos}) → "${winner.text}" [${winner.source}, score=${winner.score}]`);
      return winner.text;
    }
  }
  
  // Strategy 4: Fallback to override table (any available entry for this word)
  const overrides = TRANSLATION_OVERRIDES[lookupKey];
  if (overrides) {
    // Try exact pos first, then any non-empty entry
    if (pos && overrides[pos]) {
      console.log(`    [smart-zh] "${word}" (${pos}) → "${overrides[pos]}" [override-fallback]`);
      return overrides[pos];
    }
    // Return first non-empty value
    for (const v of Object.values(overrides)) {
      if (v) {
        console.log(`    [smart-zh] "${word}" (${pos}) → "${v}" [override-any-pos]`);
        return v;
      }
    }
  }
  
  return '';
}

// ========================
// Wiktionary Fallback for Phonetic
// ========================

/**
 * Fetch phonetic from Wiktionary when Free Dictionary API returns empty.
 * Uses MediaWiki API to extract IPA from wikitext.
 */
async function fetchPhoneticFromWiktionary(word) {
  try {
    const url = `${WIKTIONARY_API_BASE}?action=parse&page=${encodeURIComponent(word)}&prop=wikitext&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    
    const data = await res.json();
    const wikitext = data.parse?.wikitext?.['*'] || '';
    
    // Match {{IPA|en|/.../}} template pattern
    const ipaMatch = wikitext.match(/IPA\|en\|\/([^\/]+)\//);
    if (ipaMatch && ipaMatch[1]) {
      const ipa = '/' + ipaMatch[1].trim() + '/';
      const cleaned = cleanPhonetic(ipa);
      if (cleaned) return cleaned;
    }
    
    return null;
  } catch {
    return null;
  }
}

// ========================
// Incomplete Word Correction
// ========================

/**
 * Common suffixes to strip when looking up partial/incomplete word forms.
 * Ordered from longest to shortest for greedy matching.
 */
const WORD_SUFFIXES = [
  'ing', 'ingly', 'tion', 'sion', 'ness', 'ment', 'able', 'ible',
  'ful', 'less', 'ous', 'ive', 'al', 'ic', 'ed', 'er', 'est', 'ly',
  's', 'es', "'s",
];

/**
 * Try to find the correct complete word from an incomplete/partial selection.
 * E.g., "pensing" → "pens" (or "think" via more complex logic)
 *       "bestperforming" → "perform"
 * Returns the corrected word, or original if no correction found.
 */
async function correctPartialWord(word) {
  // Strategy 1: Strip common suffixes to get root
  const lowerWord = word.toLowerCase();
  
  for (const suffix of WORD_SUFFIXES) {
    if (lowerWord.endsWith(suffix) && lowerWord.length > suffix.length + 2) {
      const root = lowerWord.slice(0, -suffix.length);
      // Try Oxford first for corrected root
      try {
        const oxfordResult = await fetchFromOxford(root);
        if (oxfordResult && oxfordResult.meanings?.length > 0) {
          console.log(`  [partial fix] "${word}" → "${root}" [oxford]`);
          return { word: root, method: `去${suffix}` };
        }
        // Fallback to Free Dictionary
        const testRes = await fetch(`${DICT_API_BASE}${encodeURIComponent(root)}`);
        if (testRes.ok) {
          const data = await testRes.json();
          if (Array.isArray(data) && data.length > 0 && data[0].meaning) {
            console.log(`  [partial fix] "${word}" → "${root}"`);
            return { word: root, method: `去${suffix}` };
          }
        }
      } catch { /* continue trying */ }
    }
  }

  // Strategy 2: Split compound/camelCase words
  // e.g., "convolutionsentirely" → try "convolution", "sentirely"
  // e.g., "bestperforming" → try "performing", "perform"
  const splitPatterns = [];
  
  // Find camelCase or just-joined-word boundaries
  for (let i = 3; i < lowerWord.length - 3; i++) {
    // Boundary: lowercase→uppercase OR common prefix end
    if (
      /[a-z][A-Z]/.test(lowerWord.slice(i, i + 2)) ||
      (/[a-z]{3}/.test(lowerWord.slice(i - 3, i)) && /^[aeiou]/.test(lowerWord.slice(i)))
    ) {
      const part1 = lowerWord.slice(0, i);
      const part2 = lowerWord.slice(i);
      splitPatterns.push(part1, part2);
      break;
    }
  }

  // Also try splitting at common morpheme boundaries
  for (let i = Math.max(4, lowerWord.length / 2); i < lowerWord.length - 3; i++) {
    const part1 = lowerWord.slice(0, i);
    const part2 = lowerWord.slice(i);
    
    for (const candidate of [part1, part2]) {
      if (!splitPatterns.includes(candidate)) {
        splitPatterns.push(candidate);
        break;
      }
    }
    break;
  }

  // Test each candidate
  for (const candidate of splitPatterns) {
    if (candidate.length < 3 || candidate === lowerWord) continue;
    try {
      // Try Oxford first
      const oxfordResult = await fetchFromOxford(candidate);
      if (oxfordResult && oxfordResult.meanings?.length > 0) {
        console.log(`  [compound fix] "${word}" → "${candidate}" [oxford]`);
        return { word: candidate, method: '拆分匹配' };
      }
      // Fallback to Free Dictionary
      const testRes = await fetch(`${DICT_API_BASE}${encodeURIComponent(candidate)}`);
      if (testRes.ok) {
        const data = await testRes.json();
        if (Array.isArray(data) && data.length > 0 && data[0].meaning) {
          console.log(`  [compound fix] "${word}" → "${candidate}"`);
          return { word: candidate, method: '拆分匹配' };
        }
      }
    } catch { /* continue */ }
  }

  return null; // No correction possible
}

/**
 * Translate an English example sentence to Chinese.
 * Uses MyMemory API with relaxed length limits for sentences.
 */
async function translateExampleToChinese(sentence) {
  if (!sentence || sentence.trim().length === 0) return '';
  
  try {
    const response = await fetch(
      `${MYMEMORY_API_BASE}?q=${encodeURIComponent(sentence)}&langpair=en|zh-CN`
    );
    if (!response.ok) return '';
    
    const data = await response.json();
    if (data.responseStatus === 200 && data.responseData?.translatedText) {
      const t = data.responseData.translatedText.trim();
      // Reject if same as input
      if (t.toLowerCase() === sentence.toLowerCase()) return '';
      // Reject if too long or garbled
      if (t.length > 120) return '';
      return t;
    }
    return '';
  } catch {
    return '';
  }
}

// ========================
// Daily Conversation Example Templates
// ========================
// When Dictionary API lacks examples, generate conversational ones.
// Designed for spoken English practice — casual, practical, daily-use patterns.

/**
 * Template library organized by POS. Each template has:
 *   en: English template with {word} placeholder
 *   zh: Chinese reference translation (not sent to client, for quality control)
 * 
 * Patterns are designed to be:
 * - Conversational & natural (how people actually speak)
 * - Covering common scenarios (work, study, daily life, social)
 * - Useful for oral practice (short enough to memorize, long enough to show context)
 */
const CONVERSATION_TEMPLATES = {
  noun: [
    // Daily life / objects
    { en: "I need to buy some {word} on my way home.", zh: "我回家路上需要买点{word}。" },
    { en: "Can you pass me the {word}?", zh: "能递给我{word}吗？" },
    { en: "Where did you put the {word}?", zh: "你把{word}放哪儿了？" },
    { en: "This {word} is really important to me.", zh: "这个{word}对我真的很重要。" },
    { en: "I've been looking for a good {word} everywhere.", zh: "我一直在到处找好的{word}。" },
    { en: "Do you have any extra {word} I could borrow?", zh: "你有额外的{word}可以借给我吗？" },
    // Abstract nouns
    { en: "The {word} of this situation is quite interesting.", zh: "这件事的{word}挺有意思的。" },
    { en: "I learned a lot about {word} from that book.", zh: "我从那本书里学到了很多关于{word}的知识。" },
    { en: "What's your opinion on the {word} here?", zh: "你对这里的{word}有什么看法？" },
    { en: "The {word} really surprised me yesterday.", zh: "昨天的{word}真的让我很惊讶。" },
  ],
  verb: [
    // Actions / daily activities
    { en: "I usually {word} every morning before work.", zh: "我通常每天上班前都会{word}。" },
    { en: "Can you help me {word} this afternoon?", zh: "今天下午你能帮我{word}吗？" },
    { en: "I'm planning to {word} with my friends this weekend.", zh: "我计划这个周末和朋友们一起{word}。" },
    { en: "You should try to {word} more often.", zh: "你应该多尝试{word}。" },
    { en: "Did you manage to {word} everything on time?", zh: "你按时把所有事情都{word}了吗？" },
    { en: "I need some time to think about whether to {word}.", zh: "我需要时间考虑一下是否要{word}。" },
    { en: "She promised she would {word} it by Friday.", zh: "她承诺周五之前会{word}它。" },
    { en: "It's not easy to {word} well under pressure.", zh: "在压力下很难{word}得好。" },
    { en: "If you keep practicing, you'll eventually learn how to {word}.", zh: "如果你坚持练习，最终会学会如何{word}的。" },
    { en: "I've been trying to {word} for a while now.", zh: "我已经在尝试{word}有一段时间了。" },
  ],
  adjective: [
    // Descriptions / feelings
    { en: "That movie was really {word}, you should watch it.", zh: "那部电影真的太{word}了，你应该看看。" },
    { en: "I feel so {word} today, I don't know why.", zh: "今天感觉好{word}啊，不知道为什么。" },
    { en: "She's the most {word} person I've ever met.", zh: "她是我见过最{word}的人了。" },
    { en: "Is this {word} enough for the presentation?", zh: "这对演讲来说够{word}吗？" },
    { en: "The food here tastes absolutely {word}.", zh: "这里的食物味道真的非常{word}。" },
    { en: "He looks pretty {word} in that outfit.", zh: "他穿那身衣服看起来挺{word}的。" },
    { en: "I was surprised at how {word} the results were.", zh: "结果比我想象的要{word}得多。" },
    { en: "It's getting too {word} outside, let's stay in.", zh: "外面太{word}了，我们待在里面吧。" },
    { en: "My mom always says I should be more {word}.", zh: "我妈总说我应该更{word}一点。" },
    { en: "That's a very {word} idea, let's try it!", zh: "这是个很{word}的主意，我们试试看！" },
  ],
  adverb: [
    // Manner / frequency
    { en: "She speaks English very {word}.", zh: "她英语说得很{word}。" },
    { en: "I {word} finish my homework before dinner.", zh: "我通常晚饭前{word}完成作业。" },
    { en: "He arrived {word} than expected.", zh: "他到达的时间比预期的要{word}。" },
    { en: "Can you explain it more {word}? I didn't quite catch that.", zh: "你能更{word}解释一遍吗？我没完全听懂。" },
    { en: "Everything went {word} according to plan.", zh: "一切都按计划{word}进行了。" },
    { en: "I {word} wake up early to exercise.", zh: "我{word}早起锻炼身体。" },
    { en: "She handled the situation really {word}.", zh: "她处理那个情况处理得真{word}。" },
    { en: "The team performed {word} better than last time.", zh: "团队这次表现{word}比上次好多了。" },
    { en: "Please drive more {word}, the roads are slippery.", zh: "请开得{word}一点，路有点滑。" },
    { en: "I completely agree with you on this point {word}.", zh: "在这点上我{word}完全同意你的看法。" },
  ],
};

/**
 * Pick N random templates from a category without repetition.
 */
function pickTemplates(templates, count, usedIndices = new Set()) {
  const available = [];
  for (let i = 0; i < templates.length; i++) {
    if (!usedIndices.has(i)) available.push(i);
  }
  
  // Shuffle available
  for (let i = available.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [available[i], available[j]] = [available[j], available[i]];
  }
  
  return available.slice(0, count).map(idx => ({ ...templates[idx], _idx: idx }));
}

/**
 * Detect common verb inflection forms and return appropriate template variants.
 * Returns adjusted word + template selection hints.
 */
function detectWordForm(word) {
  if (/ing$/.test(word)) {
    // Present participle / gerund (e.g., running, maximizing)
    return { form: 'ing', base: word.replace(/ing$/, '') };
  }
  if (/ed$/.test(word)) {
    // Past tense / past participle
    return { form: 'ed', base: word.replace(/ed$/, '') };
  }
  if (/es?$/.test(word) && !/^(she|he|it)$/.test(word)) {
    // Third person singular
    return { form: '3sg', base: word.replace(/es?$/, '') };
  }
  return { form: 'base', base: word };
}

// Templates specifically for -ing forms (present continuous / gerund usage)
const ING_TEMPLATES = [
  { en: "I'm really enjoying {word} these days.", zh: "我最近真的很享受{word}的过程。" },
  { en: "Keep {word}! You're doing great.", zh: "继续{word}！你做得很好。" },
  { en: "She's been busy {word} all morning.", zh: "她一上午都在忙着{word}。" },
  { en: "{word} is one of my favorite things to do.", zh: "{word}是我最喜欢做的事情之一。" },
  { en: "Stop {word} and listen to me for a second.", zh: "别{word}了，先听我说一下。" },
  { en: "I started {word} last month and it's changed everything.", zh: "我上个月开始{word}，一切都变了。" },
  { en: "Thanks for {word}, it means a lot to me.", zh: "谢谢你帮我{word}，这对我很重要。" },
  { en: "Are you interested in {word} together sometime?", zh: "你有兴趣一起{word}吗？" },
];

// Templates for past tense (-ed forms)
const ED_TEMPLATES = [
  { en: "I already {word} that yesterday.", zh: "我昨天已经{word}了那个。" },
  { en: "She {word} it without thinking twice.", zh: "她毫不犹豫地就{word}了它。" },
  { en: "We {word} everything on time.", zh: "我们按时{word}了所有事情。" },
  { en: "Have you ever {word} something like this before?", zh: "你以前有没有{word}过类似的东西？" },
  { en: "He finally {word} after trying so many times.", zh: "试了那么多次之后，他终于{word}了。" },
];

/**
 * Generate a conversational example for a word given its POS.
 * Handles different verb forms intelligently (base/-ing/-ed).
 * Returns null if no suitable template found.
 */
function generateConversationalExample(word, pos) {
  const templates = CONVERSATION_TEMPLATES[pos];
  if (!templates || templates.length === 0) return null;
  
  const formInfo = detectWordForm(word);
  let candidateTemplates = templates;

  // If verb with special form, use form-specific templates instead
  if (pos === 'verb') {
    if (formInfo.form === 'ing' && ING_TEMPLATES.length > 0) {
      candidateTemplates = ING_TEMPLATES;
    } else if (formInfo.form === 'ed' && ED_TEMPLATES.length > 0) {
      candidateTemplates = ED_TEMPLATES;
    }
  }
  
  // Pick a random template from candidates
  const template = candidateTemplates[Math.floor(Math.random() * candidateTemplates.length)];
  const sentence = template.en.replace('{word}', word);
  
  return {
    en: sentence,
    source: 'generated',
    pos,
  };
}

/**
 * Ensure each POS has at least one example by generating 
 * conversational sentences when dictionary examples are missing.
 * Returns an array of examples grouped by POS, with Chinese translations.
 * 
 * Strategy:
 * 1. Collect real examples from Dictionary API per POS
 * 2. For POSes lacking examples, generate conversational ones
 * 3. Target: at least 2-3 total examples, ideally covering all POSes
 */
async function buildExamplesByPOS(enriched, actualWord) {
  // Group meanings by POS
  const byPOS = {};
  for (const m of enriched) {
    if (!byPOS[m.partOfSpeech]) byPOS[m.partOfSpeech] = [];
    byPOS[m.partOfSpeech].push(m);
  }

  const allExamples = [];  // Final result array

  // Step 1: Collect real examples from Dictionary API (per POS, max 2)
  for (const [pos, meanings] of Object.entries(byPOS)) {
    let countForPos = 0;
    for (const m of meanings) {
      if (countForPos >= 2) break;
      if (m.exampleSentence && m.definitionZh) {
        const exZh = await translateExampleToChinese(m.exampleSentence);
        if (exZh || m.exampleSentence) {  // Include even without perfect translation
          allExamples.push({
            en: m.exampleSentence,
            zh: exZh || '',
            pos,
            definitionZh: m.definitionZh,
            source: 'dictionary',
          });
        }
        countForPos++;
      }
    }
  }

  // Step 2: Fill gaps with generated conversation examples
  const posKeys = Object.keys(byPOS);
  const existingPOS = new Set(allExamples.map(ex => ex.pos));

  // First priority: ensure every POS has at least 1 example
  for (const pos of posKeys) {
    if (!existingPOS.has(pos)) {
      const generated = generateConversationalExample(actualWord, pos);
      if (generated) {
        const exZh = await translateExampleToChinese(generated.en);
        allExamples.push({
          en: generated.en,
          zh: exZh || '',
          pos,
          source: 'generated',
        });
        existingPOS.add(pos);
      }
    }
  }

  // Step 3: If we still have fewer than 3 examples, add more generated ones
  // (prioritize POSes that already have dictionary examples — they're most relevant words)
  const MIN_EXAMPLES = Math.min(3, posKeys.length + 1);
  while (allExamples.length < MIN_EXAMPLES && posKeys.length > 0) {
    // Cycle through POSes, adding a second generated example for each
    for (const pos of posKeys) {
      if (allExamples.length >= MIN_EXAMPLES) break;
      
      // Only add second generated example if we don't have many yet for this POS
      const countForPos = allExamples.filter(e => e.pos === pos).length;
      if (countForPos < 2) {
        const generated = generateConversationalExample(actualWord, pos);
        if (generated) {
          const exZh = await translateExampleToChinese(generated.en);
          allExamples.push({
            en: generated.en,
            zh: exZh || '',
            pos,
            source: 'generated',
          });
        }
      }
    }
    
    // Safety: break if we've tried everything
    if (allExamples.length >= MIN_EXAMPLES) break;
  }

  return allExamples.slice(0, 4);  // Max 4 examples total
}

// ========================
// Main Translation Orchestrator
// ========================

export async function translateWord(word) {
  if (!word || !word.trim()) throw new Error('Word is empty');
  
  const cleanWord = word.trim().toLowerCase();
  if (!/^[a-zA-Z'-]+$/.test(cleanWord)) {
    throw new Error('请选择一个英文单词');
  }
  
  // 1. DB record (use original selection as key)
  const wordRecord = findOrCreateWord(cleanWord);
  
  // 2. Primary dictionary lookup (dual-source: Oxford → Free Dictionary)
  
  // Try Oxford API first (premium quality)
  let dictResult = await fetchFromOxford(cleanWord);
  let dataSource = 'oxford';
  
  // Fallback to Free Dictionary if Oxford failed
  if (!dictResult) {
    dictResult = await fetchFromDictionary(cleanWord);
    dataSource = 'free-dict';
  }
  
  console.log(`  [source] "${cleanWord}" ← ${dataSource}`);
  
  // Phonetic
  let phonetic = dictResult?.phonetic || '';
  if (!phonetic) {
    const wikiPhonetic = await fetchPhoneticFromWiktionary(cleanWord);
    if (wikiPhonetic) {
      phonetic = wikiPhonetic;
      console.log(`  [phonetic fallback] ${cleanWord} ← Wiktionary: ${wikiPhonetic}`);
    }
  }
  if (phonetic) {
    updatePhonetic(wordRecord.id, phonetic);
    if (dictResult) dictResult.phonetic = phonetic;
  }

  // === If primary lookup succeeded, proceed normally ===
  let actualWord = cleanWord;
  let correction = null;
  let finalDictResult = dictResult;

  // === Only try correction when dict lookup FAILED or returned empty meanings ===
  if (!finalDictResult || !finalDictResult.meanings || finalDictResult.meanings.length === 0) {
    console.log(`  [correction attempt] "${cleanWord}" not found, trying partial/compound fix...`);
    
    // Try suffix stripping first
    for (const suffix of WORD_SUFFIXES) {
      if (cleanWord.endsWith(suffix) && cleanWord.length > suffix.length + 2) {
        const root = cleanWord.slice(0, -suffix.length);
        // Try Oxford first for corrected word
        let rootResult = await fetchFromOxford(root);
        if (!rootResult) rootResult = await fetchFromDictionary(root);
        
        if (rootResult && rootResult.meanings?.length > 0) {
          finalDictResult = rootResult;
          actualWord = root;
          correction = { word: root, method: `去${suffix}` };
          console.log(`  [partial fix] "${cleanWord}" → "${root}"`);
          break;
        }
      }
    }
    
    // Then try compound splitting (only if suffix stripping didn't work)
    if (!finalDictResult && cleanWord.length > 8) {
      const candidates = [];
      
      // Try splitting at common boundaries
      for (let i = Math.max(4, Math.floor(cleanWord.length * 0.35)); i < cleanWord.length - 3; i++) {
        candidates.push(cleanWord.slice(0, i));
        candidates.push(cleanWord.slice(i));
      }
      
      for (const candidate of candidates) {
        if (candidate.length < 4 || candidate === cleanWord) continue;
        // Try Oxford first
        let candResult = await fetchFromOxford(candidate);
        if (!candResult) candResult = await fetchFromDictionary(candidate);
        
        if (candResult && candResult.meanings?.length > 0) {
          finalDictResult = candResult;
          actualWord = candidate;
          correction = { word: candidate, method: '拆分匹配' };
          console.log(`  [compound fix] "${cleanWord}" → "${candidate}"`);
          break;
        }
      }
    }
    
    // Update phonetic for corrected word
    if (finalDictResult && !phonetic) {
      phonetic = finalDictResult.phonetic || '';
      if (!phonetic) {
        const wikiP = await fetchPhoneticFromWiktionary(actualWord);
        if (wikiP) phonetic = wikiP;
      }
      if (phonetic) updatePhonetic(wordRecord.id, phonetic);
    }
  }

  // Get Chinese translation for the (possibly corrected) word
  const zhTranslation = await translateToChinese(actualWord);
  
  // Fallback: no dict result at all
  if (!finalDictResult) {
    const fbPhonetic = phonetic || '';
    
    // Use smart translation even for fallback
    let fbZh = '';
    if (zhTranslation && !isGarbageTranslation(zhTranslation)) {
      fbZh = hasTraditionalChinese(zhTranslation) ? tradToSimplified(zhTranslation) : zhTranslation.text || zhTranslation;
    }
    
    if (!fbZh) {
      console.log(`  [skip] "${cleanWord}" - no translation found, not saving`);
      return formatResponse({ 
        word: cleanWord, phonetic: fbPhonetic, audioUrl: '', meanings: [] 
      }, wordRecord);
    }
    
    const fb = {
      word: actualWord, phonetic: fbPhonetic, audioUrl: '',
      meanings: [{ partOfSpeech: 'noun', definitionEn: actualWord,
                  definitionZh: fbZh, exampleSentence: '' }],
    };
    saveTranslations(wordRecord.id, [fb.meanings[0]]);
    return formatResponse(fb, wordRecord);
  }
  
  // 3. Enrich each meaning with Chinese translation (smart multi-strategy)
  const enriched = [];
  let hasAnyTranslation = false;
  
  for (const m of finalDictResult.meanings) {
    let zh = '';
    try {
      // Use smart translation with POS context for better accuracy
      const defText = (m.definitionEn || '').trim();
      zh = await smartTranslate(defText || actualWord, actualWord, m.partOfSpeech);
      
      // Fallback to plain word translation if smart failed
      if (!zh && zhTranslation) {
        // Ensure zhTranslation is clean
        const cleaned = isGarbageTranslation(zhTranslation) ? '' : 
          (hasTraditionalChinese(zhTranslation) ? tradToSimplified(zhTranslation) : zhTranslation);
        zh = cleaned;
      }
    } catch {}
    
    if (zh) hasAnyTranslation = true;
    enriched.push({ ...m, definitionZh: zh });
  }
  
  // KEY FIX: Don't save words without any Chinese translation
  if (!hasAnyTranslation && !zhTranslation) {
    console.log(`  [skip] "${cleanWord}" → "${actualWord}" - no Chinese translation available`);
    finalDictResult.meanings = enriched;
    return formatResponse(finalDictResult, wordRecord);
  }

  // 4. Build examples — grouped by POS, with conversational fallbacks
  const examplesWithZh = await buildExamplesByPOS(enriched, actualWord);
  console.log(`  [examples] "${actualWord}" → ${examplesWithZh.length} examples (${examplesWithZh.filter(e => e.source === 'generated').length} generated)`);

  // 5. Save to DB (only meanings with translations)
  saveTranslations(wordRecord.id, enriched.filter(m => m.definitionZh));
  
  // 6. Return response
  finalDictResult.meanings = enriched;
  const response = formatResponse(finalDictResult, wordRecord);
  
  // Attach correction info and examples
  if (correction && correction.word !== cleanWord) {
    response.originalWord = cleanWord;
    response.correctedWord = actualWord;
    response.correctionMethod = correction.method;
  }
  
  if (examplesWithZh.length > 0) {
    response.examples = examplesWithZh.slice(0, 4);
  } else {
    response.examples = [];
  }
  
  return response;
}

function saveTranslations(wordId, meanings) {
  for (const m of meanings) {
    try {
      addTranslation({ wordId, partOfSpeech: m.partOfSpeech,
        definitionEn: m.definitionEn, definitionZh: m.definitionZh || '',
        exampleSentence: m.exampleSentence || '' });
    } catch (err) {
      const msg = err.message || '';
      if (!/UNIQUE|constraint|duplicate/i.test(msg)) console.error('Save error:', msg);
    }
  }
}

function formatResponse(result, record) {
  const grouped = {};
  for (const m of result.meanings) {
    (grouped[m.partOfSpeech] ||= []).push({
      en: m.definitionEn, zh: m.definitionZh, example: m.exampleSentence,
    });
  }
  
  // Check if there are any valid translations
  const hasValidTranslation = Object.values(grouped).some(defs =>
    defs.some(d => d.zh)
  );
  
  return {
    word: result.word,
    phonetic: result.phonetic || record.phonetic || '',
    audioUrl: result.audioUrl || '',
    totalLookups: record.total_lookups,
    firstSeen: record.first_seen_at,
    meanings: grouped,
    allMeanings: result.meanings,
    hasTranslation: hasValidTranslation,
    originalWord: result.originalWord || null,
    correctedWord: result.correctedWord || null,
    correctionMethod: result.correctionMethod || null,
    examples: result.examples || [],
  };
}
