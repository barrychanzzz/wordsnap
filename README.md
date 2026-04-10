# 📖 WordSnap - 划线翻译学英语

<p align="center">
  <strong>选中即译 · 自动分类 · 闪卡记忆 · 循环测验</strong><br>
  <em>A smarter way to build vocabulary while browsing</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Chrome-Extension-green?logo=googlechrome" alt="Chrome Extension">
  <img src="https://img.shields.io/badge/Node.js-Backend-blue?logo=nodedotjs" alt="Node.js Backend">
  <img src="https://img.shields.io/badge/Oxford_API-Primary-red?logo=oxford" alt="Oxford API">
  <img src="https://img.shields.io/badge/SQLite-Storage-orange?logo=sqlite" alt="SQLite">
  <img src="https://img.shields.io/badge/License-MIT-yellow" alt="License">
</p>

---

## ✨ 功能亮点

| 功能 | 说明 |
|------|------|
| 🖱️ **划词即时翻译** | 选中任意英文单词，悬浮窗紧贴显示翻译结果 |
| 🎯 **智能词性分类** | 自动识别名词 / 动词 / 形容词 / 副词，按词性分区展示 |
| 🔊 **发音播放** | 支持美式 / 英式发音，一键点击播放 |
| 📝 **例句系统** | Oxford 真实例句 + 口语化生成模板，按词性分组展示 |
| 🃏 **可翻转闪卡** | CSS 3D Transform 卡片翻转效果，沉浸式背单词 |
| 📊 **三大测验模式** | 拼写测试 · 中英对照 · 听力填空 |
| 🔄 **5天间隔重复** | 滚动复习周期，科学巩固记忆 |
| 🎨 **温暖学术风 UI** | 纸质笔记本质感，#FFFDF8 背景，#3E2C1C 墨色 |

## 🏗️ 架构设计

```
┌─────────────────────────────────────────────┐
│              Chrome Extension               │
│  ┌──────────┐  ┌───────────┐  ┌─────────┐  │
│  │ Content   │  │ Service   │  │ Popup   │  │
│  │ Script    │  │ Worker    │  │ Page    │  │
│  │ (划词+UI) │  │ (后台常驻) │  (仪表盘) │  │
│  └────┬─────┘  └─────┬─────┘  └────┬────┘  │
│       └───────────────┼─────────────┘       │
│                       ▼                      │
│              chrome.runtime.sendMessage      │
└──────────────────────┬──────────────────────┘
                       ▼
┌─────────────────────────────────────────────┐
│            Node.js Backend :3210           │
│                                             │
│  ┌─────────────┐  ┌────────────────────┐    │
│  │ Translation │  │     Database       │    │
│  │   Engine    │◀─│   (better-sqlite3) │    │
│  │             │  │                    │    │
│  │ • Oxford ⭐  │  │ • words 表          │    │
│  │ • Free Dict │  │ • translations 表    │    │
│  │ • MyMemory  │  │ • quizzes 表         │    │
│  └─────────────┘  └────────────────────┘    │
└─────────────────────────────────────────────┘
```

### 双源翻译引擎

```
用户查词 → Oxford Dictionaries API (Primary)
              │
              ├── ✅ 成功 → 返回权威定义 + 音标 + 例句 + 词性
              │
              └── ❌ 失败 → Free Dictionary API (Fallback)
                              │
                              └── 返回基础定义（兜底保障）
                              
中文翻译：MyMemory API (始终调用，繁体→简体自动转换)
```

## 🚀 快速开始

### 前置要求

- **Node.js** >= 18.0
- **Chrome 浏览器**
- **Oxford API 密钥**（可选，无则使用 Free Dictionary 兜底）

### 1️⃣ 克隆 & 安装

```bash
git clone https://github.com/barrychanzzz/wordsnap.git
cd wordsnap
npm install
```

### 2️⃣ 配置环境变量

```bash
# 创建配置文件
cat > server/.env << 'EOF'
OXFORD_APP_ID=你的App_ID
OXFORD_APP_KEY=你的App_Key
EOF
```

> 💡 获取 Oxford API 密钥：[developer.oxforddictionaries.com](https://developer.oxforddictionaries.com/)（免费额度足够个人使用）

### 3️⃣ 启动后端服务

```bash
npm run dev:server
# 服务运行在 http://localhost:3210
```

### 4️⃣ 加载 Chrome 扩展

1. 打开 Chrome，访问 `chrome://extensions/`
2. 开启右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**
4. 选择项目中的 `extension/` 目录
5. 🎉 完成！打开任意网页划选单词即可体验

### 一键启动（开发模式）

```bash
npm run dev        # 同时启动后端 + 扩展开发模式
npm run start      # 仅启动后端
```

## 📁 项目结构

```
wordsnap/
├── extension/                 # Chrome 扩展前端
│   ├── manifest.json          # Manifest V3 配置
│   ├── popup.html             # 弹出页面
│   ├── privacy-policy.html    # 隐私政策页
│   ├── public/icons/          # 图标资源 (16/32/48/128px)
│   └── src/
│       ├── background/        # Service Worker（后台常驻）
│       ├── content/           # Content Script（划词翻译核心）
│       │   ├── index.js       # 划词、翻译、悬浮窗、拖拽逻辑
│       │   └── styles.css     # 悬浮窗样式
│       ├── popup.js           # 弹出页面脚本
│       └── styles/popup.css   # 弹出页面样式
│
├── server/                    # Node.js 后端服务
│   ├── .env                   # 环境变量（API密钥，不提交Git）
│   ├── src/
│   │   ├── index.js           # 服务入口 + .env 加载
│   │   ├── db/database.js     # SQLite 数据库操作层
│   │   ├── routes/            # API 路由
│   │   │   ├── translate.js   # POST /api/translate（核心翻译接口）
│   │   │   ├── words.js       # GET /api/words（单词列表）
│   │   │   ├── translations.js # GET /api/translations（翻译记录）
│   │   │   ├── quiz.js        # GET /api/quiz（测验题目）
│   │   │   └── dashboard.js   # GET /api/dashboard（统计数据）
│   │   ├── services/
│   │   │   ├── translation.js # 翻译引擎（双源策略 + 4层翻译优化）
│   │   │   └── scheduler.js   # 5天循环测验调度器
│   │   └── sql/schema.sql     # 数据库建表SQL
│   └── data/                  # 运行时数据目录
│       └── wordsnap.db        # SQLite 数据库文件
│
├── build.sh                   # 一键打包脚本
├── PUBLISH_TO_CHROME_WEB_STORE.md  # Chrome 商店发布指南
├── README.md                  # 本文件
└── package.json               # 根 package.json (workspaces管理)
```

## 🛠️ 技术栈

| 层面 | 技术选型 | 说明 |
|------|----------|------|
| 扩展框架 | Manifest V3 | Chrome 最新扩展标准 |
| 前端交互 | Vanilla JS + CSS3 | 零依赖，轻量高效 |
| 后端运行时 | Node.js (ESM) | 现代 JavaScript 模块化 |
| 数据库 | better-sqlite3 | 同步 SQLite，高性能 |
| 翻译引擎 | Oxford API v2 + MyMemory | 权威词典 + 中文翻译 |
| 兜底词典 | Free Dictionary API v1 | 开源免费备用方案 |
| 发音增强 | Wiktionary API | 音标清洗与优选 |

## 🧪 翻译质量保障

WordSnap 实现了 **4 层翻译质量优化策略**：

1. **高频词修正表** — 50+ 常见词按词性精确校对
2. **义项级翻译** — 不同词性匹配不同中文释义
3. **垃圾过滤** — 过滤 "n.阐述" 等 API 返回的无效结果
4. **繁转简自动转换** — 修复 MyMemory 返回繁体中文的问题
5. **Quality Score 排序** — 多个候选翻译按质量评分择优

## 📦 打包发布

```bash
# 一键打包为 ZIP（用于提交到 Chrome Web Store）
./build.sh
# 输出: releases/wordsnap-v1.0.0.zip
```

详见 [PUBLISH_TO_CHROME_WEB_STORE.md](./PUBLISH_TO_CHROME_WEB_STORE.md)

## 🤝 Contributing

欢迎 Issue 和 Pull Request！主要贡献方向：

- 🌍 多语言支持扩展
- 🔌 更多词典 API 接入
- 📱 移动端适配
- 🎨 新主题风格
- 📈 学习数据可视化

## 📄 License

[MIT](LICENSE)

---

<p align="center">
  Made with ❤️ by <a href="https://github.com/barrychanzzz">barrychanzzz</a>
</p>
