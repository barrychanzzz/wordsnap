# 🔬 WordSnap 技术亮点深度复盘

> **项目**：WordSnap — 划线翻译学英语 Chrome 扩展  
> **架构**：Chrome Extension (Manifest V3) + Node.js Backend (ESM)  
> **开发周期**：2026-04-09 ~ 2026-04-10  
> **GitHub**：[barrychanzzz/wordsnap](https://github.com/barrychanzzz/wordsnap)

---

## 📊 一句话总览

> WordSnap 不是又一个"查词插件"——它是一个 **全栈双语词典引擎**，融合了 3 套翻译 API、4 层质量优化、5 天间隔重复算法，以及一套精心打磨的温暖学术风 UI。

---

## 🏆 十大技术亮点

### ⭐ 1. 三源并行翻译架构 (Tri-Source Translation Engine)

**问题**：单一 API 无法兼顾权威性、覆盖面和中文翻译质量。

**方案**：

```
用户查词
    │
    ▼
┌─────────────────────┐
│  Oxford API v2      │ ← Primary（权威词典）
│  • 完整音标 + 发音   │
│  • 多层级义项(sense) │
│  • 真实例句          │
│  • 词性精确定位      │
└─────────┬───────────┘
          │ 失败时
          ▼
┌─────────────────────┐
│  Free Dictionary v1 │ ← Fallback（开源兜底）
│  • 基础定义 + 音标   │
│  • 覆盖 Oxford 缺漏  │
└─────────┬───────────┘
          │ 始终并行调用
          ▼
┌─────────────────────┐
│  MyMemory API       │ ← Chinese Translation
│  • 英→中机器翻译     │
│  • 繁体→简体自动转换  │
└─────────────────────┘
```

**技术细节**：
- Oxford API 使用递归函数 `extractSensesRecursively()` 解析其深层嵌套的 `sense/subsense` 结构（最深 3 层），这是牛津特有的数据结构，普通扁平化解析会丢失大量义项。
- Fallback 链路透明切换——前端完全无感知使用的是哪个数据源，后端在响应中附带 `dataSource` 字段标记来源。

---

### ⭐ 2. 四层翻译质量保障系统 (4-Layer Quality Assurance)

**这不是简单的 API 调用——而是一套完整的翻译质量管道**：

| 层级 | 策略 | 解决的问题 |
|------|------|-----------|
| **L1** | `TRANSLATION_OVERRIDES` 人工校对表 | MyMemory 对高频词的系统性错误（run→"得分"、elaborate→"n.阐述"） |
| **L2** | 定义文本优先翻译（非单词级） | 同一词不同义项需要不同中文释义（run 作为名词 vs 动词） |
| **L3** | POS 上下文增强请求 | "run (verb)" 比 "run" 翻译更精准 |
| **L4** | 繁→简自动转换 + 垃圾过滤 | MyMemory 返回繁体中文、无效结果（"n.阐述"、纯拉丁文） |

**关键实现**：
```javascript
// smartTranslate() — 按 quality score 择优
const candidates = [
  translateDefinition(definition),     // L2: 最准确
  translateWordWithPOS(word, pos),     // L3: 带词性提示
  translateWordPlain(word),            // 兜底
];
return candidates.filter(qualityScore).sort(bestFirst)[0];
```

**效果对比**（实测数据）：

| 单词 | 原始 MyMemory | 经过 4 层处理 |
|------|--------------|-------------|
| run (v) | 得分 ❌ | 跑；运行；经营 ✅ |
| elaborate | n.阐述 ❌ | 详细阐述；精心制作 ✅ |
| happy (adj) | 開心（繁体） | 开心的；快乐的 ✅ |
| resilient | 弹性（单字） | 有弹性的；能恢复的 ✅ |

---

### ⭐ 3. Extension Context Invalidated 优雅降级

**Chrome Extension 开发的经典陷阱**：用户刷新扩展后，已加载页面的 Content Script 与 Background 的通信通道断裂。`chrome.runtime.sendMessage()` 直接抛出 `"Extension context invalidated"` 错误。

**常规做法**：盲目重试 N 次 → 控制台刷屏报错 → 用户困惑。

**WordSnap 方案**：

```javascript
// 1️⃣ 前置检测 — 不发已知必失败的消息
if (!chrome.runtime?.id) {
  showFriendlyError("扩展已更新，请刷新页面 (F5)");
  return;
}

// 2️⃣ 精确捕获 — 只对 context invalidated 特殊处理
try {
  await chrome.runtime.sendMessage({...});
} catch (err) {
  if (isContextInvalidated(err)) {
    showFriendlyError("扩展已更新，请刷新页面 (F5)");
    return; // 不重试 — 这是一个不可恢复错误
  }
  throw err; // 其他错误正常重试
}
```

**设计决策**：
- 重试从 3 次降到 2 次（context 失效只等 800ms 尝试 1 次）
- 友好中文提示替代技术性 Error Message
- 全局拖拽事件加 try-catch 守卫，防止 tooltip 被移除后崩溃

---

### ⭐ 4. innerHTML 后事件重生模式 (Post-innerHTML Rebinding Pattern)

**DOM 编程的经典陷阱**：`innerHTML = ...` 替换内容 = 所有子元素的事件监听器被销毁。

**场景重现**：
```
createTooltipElement() → 绑定拖拽 mousedown ✅
    ↓
showTranslationResult() → innerHTML = 新内容 → 拖拽失效！❌
```

**解决方案 — 抽取可复用的初始化函数**：

```javascript
function initDragOnTooltip(el) {
  const header = el.querySelector('.ws-tooltip-header');
  if (!header) return;
  
  header.style.cursor = 'grab';
  header.addEventListener('mousedown', onDragStart);
}

// 在每个可能破坏 DOM 的操作之后重新绑定
function showTranslationResult(data) {
  tooltip.innerHTML = buildHTML(data);  // 销毁旧 listener
  initDragOnTooltip(tooltip);            // 重新绑定 ✅
  renderExamples(data.examples);         // 又一次 innerHTML
  initDragOnTooltip(tooltip);            // 再次绑定 ✅
}
```

**三处调用点**：`createTooltipElement()` / `showTranslationResult()` / `showErrorTooltip()`

**通用原则**：**任何依赖子元素事件的代码，在 `innerHTML` 之后必须重新初始化。**

---

### ⭐ 5. 悬浮窗智能双模定位系统 (Dual-Mode Tooltip Positioning)

**传统做法**：tooltip 固定显示在鼠标光标位置 → 选中的文字和翻译窗口分离，视线跳跃。

**WordSnap 创新**：

```javascript
function positionTooltip(selectionRect) {
  if (selectionRect) {
    // Mode A: absolute 定位 — 紧贴选中文本
    tooltip.style.position = 'absolute';
    tooltip.style.top = selectionRect.bottom + scrollY + 8 + 'px';
    tooltip.style.left = selectionRect.left + scrollX + 'px';
  } else {
    // Mode B: fixed 定位 — fallback 到光标位置
    tooltip.style.position = 'fixed';
    tooltip.style.top =.clientY + 12 + 'px';
    tooltip.style.left =.clientX + '12 + 'px';
  }
}
```

**关键技术**：`getSelectionRect()` 在 `mouseup` 事件中 **同步捕获** `getRangeAt(0).getBoundingClientRect()`——因为选区在异步操作后会丢失，必须在同一事件循环内获取坐标。

---

### ⭐ 6. 按词性分区例句引擎 (POS-Aware Example Engine)

**创新点**：例句不是扁平列表，而是按词性分组展示——每个词性有独立的视觉区块。

**后端策略**（`buildExamplesByPOS`）：

```
输入: word="happy"
输出:
  adjective: [Dictionary真实例句 × 2] + [口语模板补充 × 1]
  noun:      [口语生成模板 × 1]
  
规则:
  1. 每个词性至少 1 条例句
  2. Dictionary API 真实例句优先（标记 source:'dictionary'）
  3. 不足时用口语化模板补充（标记 source:'generated'，带 💬 标签）
  4. 最多返回 4 条
```

**口语模板系统**：
- 40 条模板库覆盖 4 种词性 × 场景（工作/学习/社交/日常）
- 动词形式智能处理：ING_TEMPLATES（8 条）for `-ing` 形式、ED_TEMPLATES（5 条）for `-ed`

**前端渲染**：🔵 名词用法 / 🟢 动词用法 / 🟡 形容词用法 / 🟣 副词用法 ——每组彩色左边框独立区块。

---

### ⭐ 7. 音标清洗与优选管道 (Phonetic Cleaning Pipeline)

**Free Dictionary API 返回的音标数据质量堪忧**：

| 问题 | 示例 | 清洗策略 |
|------|------|---------|
| **乱码字符** | `ˈʒɜː\u0361rnəlɪzəm` | 移除 tie-bar `\u0361` 和括号变体 `(ɹ)` |
| **截断音标** | `/ˈkjɔː-`（curious） | `selectBestPhonetic()` 选择最长完整音标，拒绝截断的 |
| **完全缺失** | resilient 为空 | Wiktionary MediaWiki API 作为第三备用源 |

**三层音标获取链**：
```
Free Dictionary API phonetic text
    ↓ 为空或无效时
Free Dictionary API audio URL 提取
    ↓ 仍为空时
Wiktionary IPA 模板正则匹配: {{IPA|en|/.../}}
```

**关键函数**：
- `cleanPhonetic(text)` — 清洗乱码字符
- `selectBestPhonetics(arr)` — 从多个候选中选择最佳
- `fetchPhoneticFromWiktionary(word)` — 第三备用源爬取

---

### ⭐ 8. 五天滚动间隔重复算法 (5-Day Spaced Repetition Scheduler)

**基于艾宾浩斯遗忘曲线的简化实现**：

```
第 N 天复习范围：第 N-4 天 ~ 第 N 天新学的单词

示例（今天是 Day 5）:
  复习: Day 1 ~ Day 5 的所有单词
  重点: Day 1（即将滑出窗口）& Day 5（刚学）

Day 6 时:
  Day 2 ~ Day 6（Day 1 滚出窗口，不再主动复习）
```

**为什么是 5 天而非标准 SM-2？**
- 轻量级实现，无需复杂的难度评分
- 滚动窗口模型天然适合每日固定频率复习
- 配合三种测验模式（拼写/中英/听力）形成完整闭环

---

### ⭐ 9. 纯 Node.js .env 加载器（零依赖）

**很多项目引入 `dotenv` 依赖只为读取几个环境变量**。WordSpy 用 15 行纯代码实现：

```javascript
// server/src/index.js
const envPath = join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex > 0) {
      process.env[trimmed.slice(0, eqIndex).trim()] 
                 = trimmed.slice(eqIndex + 1).trim();
    }
  }
}
```

**收益**：少一个 npm 依赖 = 更快的 `npm install` + 更小的 attack surface + 无版本冲突风险。

---

### ⭐ 10. 温暖学术风 UI 设计体系 (Warm Academic Design System)

不是常见的蓝白科技风，而是独特的 **纸质笔记本美学**：

| 设计 token | 值 | 用途 |
|-----------|-----|------|
| 背景 | `#FFFDF8` | 暖白色纸张质感 |
| 主文字 | `#3E2C1C` | 墨色，阅读舒适 |
| 强调色 | `#8B6914` | 金色点缀（标题、图标） |
| 卡片背景 | `rgba(255,253,248,0.95)` | 半透明毛玻璃 |
| 圆角 | `16px` | 温柔的视觉语言 |
| 阴影 | `0 8px 32px rgba(62,44,28,0.08)` | 极浅墨色阴影 |

**交互亮点**：
- CSS 3D Transform 卡片翻转闪卡
- 拖拽时 `cursor: grab` → `grabbing` 状态切换 + 阴影加深
- 例句区块彩色左边框（🔵🟢🟡🟣 词性编码）
- Header hover 显示 `⋮⋮` 可拖拽暗示

---

## 🏗️ 架构决策记录 (ADR)

### ADR-01: 为什么选择前后端分离而非纯前端？

| 因素 | 纯扩展方案 | 前后端分离方案 |
|------|----------|-------------|
| API 密钥安全 | ❌ 暴露在前端代码中 | ✅ 存于服务端 .env |
| 数据持久化 | ❌ 仅 localStorage（容量受限） | ✅ SQLite（无限+可查询） |
| 翻译能力 | ❌ 受限于 CORS + 浏览器限制 | ✅ 服务端自由调任何 API |
| 离线可用 | ✅ 无需启动服务 | ❌ 依赖本地服务器 |
| 部署复杂度 | ✅ 零配置 | ❌ 需要 Node.js 运行时 |

**结论**：对于学习工具而言，数据安全和翻译质量优先于部署便利性。未来可通过云部署解决后端依赖问题。

### ADR-02: 为什么选择 SQLite 而非 PostgreSQL/MySQL？

- **零配置**：better-sqlite3 是文件数据库，无需安装数据库服务
- **同步 API**：不像 pg/mysql 的异步驱动，代码更简洁
- **足够用**：单用户场景下性能远超需求
- **便携性**：整个数据库就是一个 `.db` 文件，方便备份迁移

### ADR-03: 为什么选择 Manifest V3？

- Google 已宣布 Manifest V2 废弃时间表
- Service Worker 取代 Background Page（更省内存）
- 但 V3 对 content script 的限制更多（不能使用远程脚本）

---

## 📈 技术栈总览

| 层面 | 技术 | 版本要求 | 选型理由 |
|------|------|---------|---------|
| 扩展规范 | Manifest V3 | Chrome 88+ | Google 强制标准 |
| 前端框架 | Vanilla JS + CSS3 | — | 零依赖，极致轻量 |
| 后端运行时 | Node.js | >= 18.0 | ESM 原生支持 |
| 数据库 | better-sqlite3 | 最新 | 同步 API，高性能 |
| 翻译主源 | Oxford Dictionaries API v2 | — | 权威词典，多层级义项 |
| 翻译备源 | Free Dictionary API v1 | — | 开源免费，覆盖广 |
| 中文翻译 | MyMemory API | — | 支持 150+ 语言对 |
| 发音备用 | Wiktionary MediaWiki API | — | IPA 音标数据 |
| 包管理 | npm workspaces | — | monorepo 管理 |
| 构建打包 | shell script (zip) | — | 零构建步骤，直接加载源码 |

---

## 🎯 关键数字

| 指标 | 数值 |
|------|------|
| 总代码行数 | ~7,900 行 |
| 核心文件数 | 30 个（排除 node_modules） |
| 翻译修正表条目 | 50+ 高频词 |
| 口语例句模板 | 40 条（4 词性 × 10 场景）|
| 间隔重复周期 | 5 天滚动窗口 |
| 测验模式 | 3 种（拼写/对照/听力）|
| API 源数量 | 3 套（Oxford + Free Dict + MyMemory）|
| 翻译质量层级 | 4 层保障 |
| 最大嵌套解析深度 | 3 层（Oxford sense/subsense）|

---

## 💡 开发中的关键教训

### 教训 1：innerHTML 是事件监听器的坟墓
> **永远记住**：设置 `element.innerHTML = newContent` 后，该元素所有后代上的事件监听器全部消失。解决方案是抽取初始化函数，每次 DOM 重写后重新调用。

### 教训 2：SQLite 不是 MySQL
> `GROUP_CONCAT(DISTINCT col, separator)` 在 SQLite 中不支持 DISTINCT + 自定义分隔符组合，必须拆成子查询：`(SELECT GROUP_CONCAT(...) FROM (SELECT DISTINCT ...))`。

### 教训 3：Extension Context Invalidated 不可恢复
> 不要试图重试这个错误。正确做法是友好提示用户刷新页面。浪费重试次数只会让控制台更吵。

### 教训 4：API 返回的数据永远不可信
> 音标可能为空、可能是乱码、可能是截断的。翻译可能返回繁体、可能是垃圾、可能与输入相同。**防御式编程**不是可选的——在处理第三方 API 时它是必须的。

### 教训 5：复合词修正必须保守触发
> 只有在主查询完全失败时才尝试拆分复合词（如 brilliant → brill + iant）。否则正常单词会被错误拆分。

---

## 🚀 未来可探索的方向

- [ ] **云部署后端**：Render / Railway / Fly.io 零成本托管，消除用户本地部署门槛
- [ ] **Service Worker 缓存**：缓存常用单词翻译，减少 API 调用延迟
- [ ] **Anki 导出**：将单词本导出为 .apkg 格式，接入 Anki 生态
- [ ] **Vocab 统计面板**：ECharts / Chart.js 学习曲线可视化
- [ ] **多语言 UI**：i18n 支持日语/韩语/法语学习者
- [ ] **PDF 划词支持**：当前 PDF 的 Selection API 表现不一致
- [ ] **协作功能**：共享单词本、好友排行榜

---

## 📝 总结

WordSnap 的核心技术价值不在于某个单一的算法或组件，而在于**系统的工程思维**：

1. **多源冗余**：没有单点故障——一个 API 挂了，另一个顶上
2. **防御式编程**：假设所有外部输入都是恶意的或有缺陷的
3. **用户体验前置**：从划词到看到翻译的每一步都经过精心设计
4. **零依赖哲学**：能用原生实现的绝不引入第三方包
5. **温暖而不平庸**：在功能之外，UI 设计传递了"学习的愉悦感"

> **"好的工具让你忘了它的存在——你只记得自己学会了什么。"**

---

*Generated with ❤️ by WordSnap Development Team | April 2026*
