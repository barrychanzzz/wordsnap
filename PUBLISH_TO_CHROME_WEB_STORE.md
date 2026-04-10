# 🚀 WordSnap — Chrome 商店发布完整指南

> 本文档涵盖从准备到上架的全部流程。按顺序执行即可。

---

## 一、发布前检查清单（必须全部通过 ✅）

### 1. 扩展代码就绪

| 检查项 | 状态 | 说明 |
|--------|------|------|
| manifest.json 合法 | ✅ | MV3 格式，字段齐全 |
| 权限最小化 | ✅ | storage / activeTab / scripting / contextMenus |
| host_permissions | ✅ | localhost:3210 + <all_urls>（content script 需要） |
| 无 eval() / 内联脚本 | ✅ | MV3 严格禁止，当前代码已合规 |
| 图标文件存在 | ⚠️ | 有但质量需确认（见下文） |
| 隐私政策 | ❌ | **必需** — 商店要求 |
| 打包构建 | ❌ | **需要** zip 脚本 |

### 2. Chrome 商店硬性要求

| 要求 | WordSnap 现状 | 操作 |
|------|--------------|------|
| **隐私政策页面 URL** | 无 | 需要部署一个 HTML 页面 |
| **图标 128x128** | 有但仅 792B | 可能太简单，建议重做 |
| **商店截图 (至少 1 张)** | 无 | 需要截图扩展使用界面 |
| **详细描述** | 需要写 | 见下方模板 |
| **开发者信息** | 需要注册 | Google 开发者账号 $5 一次性费用 |
| **内容安全策略** | 已内联 CSS | ✅ 合规 |

---

## 二、准备工作（按顺序）

### Step 1：注册 Google 开发者账号

1. 访问 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
2. 用 Google 账号登录
3. 支付 **$5 USD** 注册费（一次性，终身有效）
4. 填写开发者名称、联系方式等

> 💡 这个账号可以发布任意数量的扩展，不限时。

### Step 2：制作商店素材

#### A. 扩展图标（最重要）

Chrome 商店要求：

| 尺寸 | 用途 | 规格 |
|------|------|------|
| **128×128 px** | 商店主图标 | PNG，不透明背景，圆角由商店自动加 |
| **48×48 px** | 扩展管理页 | PNG |
| **32×32 px** | Chrome 工具栏按钮 | PNG |
| **16×16 px** | favicon | PNG |

**设计建议**：
- 当前图标是一个简单的笔记本样式图，792 字节的 128px 图可能分辨率不够
- 推荐风格：保持温暖学术风（纸质笔记本质感）
- 可以用 AI 图像工具生成更精致的版本
- 背景：纯色或透明均可（推荐 #FFFDF8 或深色 #3E2C1C）

#### B. 商店截图（5 张为佳）

需要展示扩展的核心功能：
1. **划词翻译效果** — 悬浮窗显示翻译结果
2. **拖拽移动** — 展示可交互性
3. **例句功能** — 口语例句区域
4. **Popup 页面** — 统计面板
5. **闪卡/测试** — 学习功能（如果实现了）

截图规格：
- **1280×800 px** 或 **640×400 px**
- PNG 或 JPEG（无水印）

#### C. 宣传图（可选但推荐）
- **440×280 px** — 小宣传 tile（侧边栏显示）
- **1400×560 px** — 大宣传图（Marquee）

---

### Step 3：撰写商店文案

#### 简短描述（132 字符以内）
```
选中英文单词即时翻译，自动分类保存，生成闪卡与循环测验。
温暖学术风设计，让背单词像翻笔记一样自然。
```

#### 详细描述
```markdown
WordSnap 是一款极简而强大的英语学习工具。

📖 核心功能
• 划词即译 — 选中网页上的英文单词，即时显示中文释义
• 词性智能分类 — 自动识别名词/动词/形容词/副词，精准翻译
• 例句学习 — 按词性分组展示真实例句 + 口语练习模板
• 发音播放 — 点击 🔊 即刻听取标准美式发音
• 可拖拽悬浮窗 — 翻译结果自由定位，不遮挡阅读
• 循环测验系统 — 5天滚动复习，科学记忆曲线

✨ 设计理念
温暖学术风 UI — 纸质笔记本质感，让每次查词都像在笔记本上做标注。
没有花哨动画，只有专注的学习体验。

🔧 技术细节
• 本地 Node.js 后端，数据完全存储在你的电脑上
• 使用 Free Dictionary API 提供权威英文释义
• 支持 Chrome 110+ (Manifest V3)

📝 使用方式
1. 安装扩展并启动本地后端服务
2. 浏览任意英文网页
3. 选中不懂的单词 → 即时查看翻译 → 自动保存
4. 在 Popup 中查看统计和开始测验

⚠️ 注意事项
本扩展需要配合本地后端服务运行。首次使用请按照引导启动后端服务。
```

#### 分类与标签
- **类别**: Productivity > Education
- **语言**: English, 中文(简体)
- **标签**: `translate`, `dictionary`, `vocabulary`, `learning`, `english`, `flashcard`, `language`

---

### Step 4：创建隐私政策页面

Chrome 商店**强制要求**有隐私政策 URL。你有两种选择：

#### 方案 A：GitHub Pages（免费，推荐）
1. 创建 GitHub 仓库（如 `wordsnap-extension`）
2. 新建 `privacy-policy.html` 文件
3. 启用 GitHub Pages
4. 得到 URL: `https://你的用户名.github.io/wordsnap-extension/privacy-policy.html`

#### 方案 B：部署到自己的服务器

下面是隐私政策模板：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>WordSnap 隐私政策</title>
<style>
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; color: #333; line-height: 1.7; }
h1 { color: #3E2C1C; border-bottom: 2px solid #8B6914; padding-bottom: 10px; }
h2 { color: #5a4020; margin-top: 30px; }
.update-date { color: #888; font-size: 14px; }
</style>
</head>
<body>
<h1>WordSnap 隐私政策</h1>
<p class="update-date">最后更新时间：2025 年 4 月</p>

<h2>1. 数据收集</h2>
<p>WordSnap 尊重您的隐私。本扩展的工作原理如下：</p>
<ul>
<li><strong>选中的文本</strong>：仅在您主动选中英文单词时，将该文本发送至您本地运行的后端服务进行翻译处理。</li>
<li><strong>翻译记录</strong>：查询的单词及其翻译结果存储在您本地设备的 SQLite 数据库中，不会上传到任何远程服务器。</li>
<li><strong>网络请求</strong>：后端服务可能会请求以下外部 API 以提供翻译服务：
    <ul>
    <li>Free Dictionary API（获取英文释义和音标）</li>
    <li>MyMemory Translation API（获取中文翻译）</li>
    </ul>
    仅将待翻译的单词发送给这些服务。
</li>
</ul>

<h2>2. 数据存储</h2>
<p>所有用户数据均存储在您的本地设备上：</p>
<ul>
<li>单词翻译记录：本地 SQLite 数据库</li>
<li>浏览器扩展设置：Chrome Storage API</li>
<li>不会向我们的服务器发送任何个人身份信息</li>
</ul>

<h2>3. 第三方服务</h2>
<p>本扩展依赖以下第三方服务：</p>
<table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;">
<tr><th>服务</th><th>用途</th><th>数据处理</th></tr>
<tr><td>Free Dictionary API</td><td>获取英文释义、音标、例句</td><td>发送查询的单词</td></tr>
<tr><td>MyMemory API</td><td>英译中翻译</td><td>发送查询的文本</td></tr>
</table>

<h2>4. 权限说明</h2>
<p>本扩展请求以下权限的原因：</p>
<ul>
<li><strong>&lt;all_urls&gt;</strong>：允许在所有网页上注入 Content Script 以实现划词功能</li>
<li><strong>storage</strong>：保存用户的偏好设置</li>
<li><strong>activeTab</strong>：获取当前活动标签页的访问权限</li>
<li><strong>scripting</strong>：动态注入脚本</li>
<li><strong>contextMenus</strong>：添加右键菜单快捷翻译</li>
<li><strong>localhost:3210</strong>：与本地后端服务通信</li>
</ul>

<h2>5. 用户权利</h2>
<ul>
<li>您可以随时卸载本扩展，所有本地数据将被清除</li>
<li>您可以随时删除本地数据库文件以清除所有翻译记录</li>
<li>我们不会追踪您的浏览行为或收集使用统计数据</li>
</ul>

<h2>6. 联系方式</h2>
<p>如有任何关于隐私的问题，请通过以下方式联系我们：</p>
<p>📧 Email: [你的邮箱地址]</p>
<p>🐙 GitHub Issues: [你的仓库地址]/issues</p>

<h2>7. 政策更新</h2>
<p>如果我们更新此隐私政策，我们将在此处更新日期并修改说明。重大变更将通过扩展通知的方式告知用户。</p>
</body>
</html>
```

---

## 三、打包上传

### Step 5：创建打包 ZIP

```bash
# 进入扩展目录
cd /Users/barry/WorkBuddy/20260408210247/extension

# 排除不必要的文件，创建干净的发布包
zip -r ../wordsnap-release.zip \
  manifest.json \
  popup.html \
  src/ \
  public/ \
  -x "*.map" \
  -x "node_modules/*"
```

或者用这个一键脚本：

```bash
#!/bin/bash
# build.sh — WordSnap 发布包构建脚本
set -e

EXT_DIR="/Users/barry/WorkBuddy/20260408210247/extension"
OUTPUT_DIR="/Users/barry/WorkBuddy/20260408210247/releases"
VERSION=$(grep '"version"' "$EXT_DIR/manifest.json" | head -1 | sed 's/.*": "//;s/".*//')

mkdir -p "$OUTPUT_DIR"

echo "📦 Building WordSnap v${VERSION}..."

cd "$EXT_DIR"

# Create clean zip (exclude dev files)
zip -r "$OUTPUT_DIR/wordsnap-v${VERSION}.zip" \
  manifest.json \
  popup.html \
  src/index.js \
  src/content/ \
  src/background/ \
  public/ \
  -x "*.map" "node_modules/*" "*.DS_Store"

echo ""
echo "✅ Done! Package: $OUTPUT_DIR/wordsnap-v${VERSION}.zip"
ls -lh "$OUTPUT_DIR/wordsnap-v${VERSION}.zip"
```

### Step 6：上传到 Chrome 商店

1. 登录 [Developer Dashboard](https://chrome.google.com/webstore/devconsole)
2. 点击 **"+ 新增项目"**
3. 上传 ZIP 文件
4. 填写商店详情（见上方文案模板）
5. 上传截图和图标
6. 填写隐私政策 URL
7. 选择分发范围：**公开**

---

## 四、审核注意事项

### Chrome 审核要点（常见被拒原因）

| 审核项 | 要求 | WordSnap 状态 |
|--------|------|--------------|
| 单一明确用途 | 扩展必须有清晰的单一功能 | ✅ 划词翻译 |
| 权限合理性 | 每个权限都要有明确解释 | ✅ 需补充说明文案 |
| 无隐藏代码 | 不能有混淆的远程加载脚本 | ✅ 全部本地代码 |
| 隐私政策 | 必须有可访问的隐私页面 | ⚠️ 需要部署 |
| 内容安全 | 不含恶意/成人内容 | ✅ 教育工具 |
| 广告规范 | 如有广告必须明确声明 | ✅ 无广告 |

### 可能的审核问题及应对

#### Q1: 为什么需要 `<all_urls>` 权限？
**回答模版**：
> 此权限用于在用户浏览的任意网页上注入 Content Script，实现划词即时翻译功能。我们不读取页面内容——只在用户**主动选中文字**时才对选中的文本进行处理。

#### Q2: 数据是否会上传？
**回答模版**：
> 所有数据存储在用户本地设备。唯一的外部通信是调用免费的词典 API 和翻译 API 获取释义，这些请求只包含用户主动查询的单个单词。

#### Q3: 为什么需要本地后端？
**回答模版**：
> 为了保护用户隐私并提供更好的离线体验，我们选择本地架构而非云端服务。这意味着用户的词汇库和学习进度完全由自己掌控。

---

## 五、审核后的维护

### 版本更新流程

```bash
# 1. 更新 manifest.json 中的 version
# 2. 运行构建脚本
./build.sh
# 3. 在 Developer Dashboard 上传新 ZIP
# 4. 填写更新说明
# 5. 提交审核（通常已有扩展的更新审核更快，1-3 天）
```

### 版本号规范
- `1.0.0` → 首次发布
- `1.0.1` → Bug 修复
- `1.1.0` → 小功能新增
- `2.0.0` → 大版本重构

---

## 六、发布后推广（可选）

1. **Product Hunt 发布** — 工具类产品的好渠道
2. **Reddit r/chrome, r/languagelearning** — 分享工具
3. **V2EX / 即刻** — 中文开发者社区
4. **少数派** — 效率工具推荐
5. **Hacker News Show HN** — 技术向受众

---

## 七、快速行动清单

按优先级排列：

- [ ] **① 注册 Google 开发者账号并支付 $5**
- [ ] **② 制作高质量 128x128 图标**
- [ ] **③ 截取 5 张功能截图 (1280×800)**
- [ ] **④ 部署隐私政策页面（GitHub Pages 最快）**
- [ ] **⑤ 运行打包脚本生成 ZIP**
- [ ] **⑥ 填写商店信息并提交审核**
- [ ] **⑦ 等待审核（通常 1-3 个工作日）**

---

*祝 WordSnap 上架顺利！🎉*
