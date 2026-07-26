# 网页盒子 (WebAppBox) 前端 UI/UX 设计与 1:1 复刻全景规范文档
> **文档目标**：本文档旨在提供一份无歧义、完整且自包含的前端设计与实现全景规范。任何 AI 智能体或开发者仅依赖本文档即可从 0 开始 100% 精确复刻出“网页盒子”的前端界面、样式体系与交互逻辑。

---

## 目录
1. [设计系统与 Token 规范 (Design Tokens & Theme System)](#1-设计系统与-token-规范)
2. [标题栏与窗口控制规范 (Custom Titlebar System)](#2-标题栏与窗口控制规范)
3. [整体布局与侧边栏规范 (Layout & Sidebar)](#3-整体布局与侧边栏规范)
4. [应用卡片与组件规范 (App Card & Components)](#4-应用卡片与组件规范)
5. [应用设置与 Modal 弹窗规范 (Compact Modal System)](#5-应用设置与-modal-弹窗规范)
6. [原生黑箭头与破框防御规范 (WebView2 Protection)](#6-原生黑箭头与破框防御规范)
7. [关键 HTML DOM 模板与结构 (DOM Blueprint)](#7-关键-html-dom-模板与结构)
8. [核心 CSS 样式表全量清单 (Complete CSS Design Tokens)](#8-核心-css-样式表全量清单)
9. [前端交互状态机与逻辑 (Interactive Logic)](#9-前端交互状态机与逻辑)

---

## 1. 设计系统与 Token 规范

### 1.1 设计美学哲学 (Codex 莫兰迪风格)
- **色彩调性**：全盘采用低饱和、沉稳高雅的 Codex 莫兰迪色系（暖灰、乳白、低彩度淡黄、炭黑）。严禁使用高饱和度纯红、纯蓝、纯绿。
- **圆角体系**：
  - 窗口/卡片大容器：`12px` / `16px`
  - 文本框与内嵌组：`8px`
  - 主操作按钮/标签：`20px` 胶囊圆角
  - 标题栏控制按钮：`0px` 直角铺满（依赖操作系统 HWND 窗口边缘原生裁剪）
- **字体族**：`Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`

### 1.2 全局 CSS 变量定义 (Design Tokens)
```css
:root {
  /* 基础背景层级 */
  --bg-app: #f4f4f5;              /* 软件全局底层背景色 (纯净暖灰) */
  --bg-sidebar: #eaeaea;          /* 侧边栏背景色 */
  --bg-surface: #ffffff;          /* 内容卡片/弹窗主表面背景 */
  --bg-card-highlight: #FAF6F0;   /* 应用卡片视觉顶部预览区背景 (暖调浅米黄) */

  /* 文字颜色体系 */
  --text-primary: #18181b;        /* 主要文字/标题 (莫兰迪深黑) */
  --text-secondary: #71717a;      /* 次要描述/标签文字 (中灰) */
  --text-muted: #a1a1aa;          /* 弱化占位符文字 */

  /* 边框与分割线 */
  --border-default: #e4e4e7;      /* 默认浅灰边框 */
  --border-subtle: #f4f4f5;       /* 极浅分割线 */

  /* 状态色与 Accent (莫兰迪调和色) */
  --accent-primary: #18181b;       /* 核心按键背景 */
  --accent-primary-hover: #27272a; /* 核心按键 Hover */
  --badge-warning-bg: #fee2e2;     /* 今日未练/警示 Badge 背景 (浅粉) */
  --badge-warning-text: #dc2626;   /* 警示文字 */
  --badge-success-bg: #d1fae5;     /* 已完成 Badge 背景 (浅绿) */
  --badge-success-text: #059669;   /* 成功文字 */

  /* 阴影体系 */
  --shadow-sm: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
  --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
  --shadow-modal: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
}
```

---

## 2. 标题栏与窗口控制规范

### 2.1 无边框窗口与控制按钮
- **物理尺寸**：标题栏整体高度固定 `36px`。
- **按钮布局**：右上角依次为【最小化】、【最大化/还原】、【关闭】按钮。
  - 尺寸：每个按钮固定 `height: 36px; width: 46px; border-radius: 0;`
  - **关键裁剪原则**：**严禁手写 CSS 圆角**！控制按钮铺满直角，完全依赖 Windows 系统 HWND 原生裁切圆角。
  - **Hover 样式**：
    - 最小化 / 最大化：`:hover` 背景色为 `rgba(0, 0, 0, 0.06)`
    - 关闭按钮：`:hover` 背景色为 `#e81123`，图标颜色变为 `#ffffff`；非 Hover 状态下背景为透明，绝不常驻红色！

### 2.2 最大化与还原图标感应算法
```javascript
async function updateMaximizeIcon() {
  const isMax = await appWindow.isMaximized();
  const titlebarMax = document.getElementById('titlebar-maximize');
  if (!titlebarMax) return;

  if (isMax) {
    // 窗口已最大化，渲染“重叠双方框”图标 (提示“还原”)
    titlebarMax.innerHTML = `
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3.5 1.5h7v7h-7z"/>
        <path d="M1.5 3.5v7h7"/>
      </svg>
    `;
    titlebarMax.title = "还原";
  } else {
    // 普通窗口，渲染“单正方形”图标 (提示“最大化”)
    titlebarMax.innerHTML = `
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2">
        <rect x="1" y="1" width="8" height="8" rx="0.5"/>
      </svg>
    `;
    titlebarMax.title = "最大化";
  }
}
```

---

## 3. 整体布局与侧边栏规范

### 3.1 页面布局划分
应用采用经典左右双栏结构，底层填充 `--bg-app`：
1. **左侧侧边栏 (Sidebar)**：`width: 220px; flex-shrink: 0; padding: 16px;`
2. **右侧主内容区 (Main Area)**：`flex: 1; height: calc(100vh - 36px); overflow-y: auto; padding: 20px;`

### 3.2 侧边栏元素组成
- **顶部 Header**：logo 图标与“网页盒子”应用标题（`font-size: 16px; font-weight: 600;`）。
- **分类导航组**：
  - 分类标题“分类”（`font-size: 12px; color: var(--text-secondary); margin-bottom: 8px;`）。
  - 分类项：包含“全部”及各自定义分类。激活态为莫兰迪灰胶囊块（`background: #e4e4e7; font-weight: 500;`）。
- **底部全局设置入口**：固定在侧边栏底部，包含齿轮 SVG 图标与“全局设置”文本。

---

## 4. 应用卡片与组件规范

### 4.1 卡片结构与网格 (App Card Grid)
- **容器网格**：`display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px;`
- **卡片外观**：
  - 容器：`background: var(--bg-surface); border-radius: 16px; overflow: hidden; border: 1px solid var(--border-default); transition: all 0.2s ease;`
  - Hover 效果：`transform: translateY(-2px); box-shadow: var(--shadow-md);`

### 4.2 卡片区域拆解
1. **顶部视觉展示区 (Card Hero Area)**：
   - 高度：`140px`
   - 背景色：`var(--bg-card-highlight)` (#FAF6F0) 或调和灰色。
   - 居中放置 48x48px 应用图标或默认 SVG 占位图。
   - 左上角绝对定位状态 Badge（如“今日未练”浅红胶囊块）。
2. **底部操作与信息区 (Card Footer)**：
   - Padding: `12px 16px`
   - 应用名称（`font-weight: 600; font-size: 14px;`）与分类 Tag（如“健康”浅灰胶囊）。
   - 右侧操作按钮组：
     - **【启动】按钮**：莫兰迪深黑胶囊按钮（`background: #18181b; color: #fff; padding: 6px 16px; border-radius: 20px; font-size: 12px;`）。运行中状态变为无边框纯暖灰。
     - **【三点收纳】按钮**：圆形三点 SVG 图标按钮，点击展开下拉菜单。

### 4.3 三点下拉菜单规范 (Dropdown Rules)
- **菜单项组成**：
  - `显示为`（内嵌“图标”、“卡片”选项组，**绝对不带任何向右或向左箭头 SVG**）。
  - `复制链接`（仅服务启动且有 LAN 地址时显现）。
  - `设置`（触发打开应用设置 Modal）。
  - `导出` / `删除`（危险项红字）。
- **极简原则**：消灭一切无意义的二次侧向箭头，防止在靠近屏幕边缘时出现“箭头指向右，菜单弹在左”的方向矛盾。

---

## 5. 应用设置与 Modal 弹窗规范

### 5.1 Modal 一屏双列紧凑布局 (Compact Grid System)
- **痛点解决**：彻底消除深层弹窗右侧垂直滚动条！所有配置在一屏内高密度呈现。
- **弹窗尺寸与容器**：
  - `width: 520px; max-height: 90vh; border-radius: 16px; padding: 24px; background: #ffffff;`
- **双列网格布局 blueprint**：
  ```css
  #settings-modal .form-grid-2col {
    display: grid;
    grid-template-columns: 1fr 1fr; /* 50% + 50% 左右双列 */
    gap: 12px;
    margin-bottom: 12px;
  }
  ```
- **配置 Section 压缩**：每个配置 Section margin 控制在 `12px` 以内，整体 Modal 高度压合在 `400px` 左右。

### 5.2 Modal 底部按钮体系
- **【保存】按钮**：`background: #18181b; color: #ffffff; padding: 8px 20px; border-radius: 20px; font-weight: 500;`
- **【取消】按钮**：`background: #f4f4f5; color: #18181b; padding: 8px 20px; border-radius: 20px; border: none;`
- **点击防丢逻辑**：`cancelBtn` 必须绑定 `modal.style.display = 'none';`，并在节点替换/初始化时执行双重绑定保障。

---

## 6. 原生黑箭头与破框防御规范

### 6.1 WebView2 / Chromium 伪元素物理抹杀
在 Windows 平台的 WebView2 内核中，`<input>` 输入框如果使用了原生联想提示，浏览器会自动注入黑色的向下箭头伪元素（`calendar-picker-indicator`）和原生的白色破框弹窗。

**必选全量防御 CSS**：
```css
/* 彻底抹杀 Chromium/WebView2 自带的原生黑箭头与破框浮层 */
input::-webkit-calendar-picker-indicator {
  display: none !important;
  opacity: 0 !important;
  -webkit-appearance: none !important;
}
```

### 6.2 文本框组件纯净规范
所有分类标签、应用名称等表单输入框，一律使用最纯粹的标准 `form-input`：
```html
<div class="form-group">
  <label for="settings-app-group">分类标签</label>
  <input type="text" id="settings-app-group" class="form-input" placeholder="如：健康、刷题 (留空为未分类)" />
</div>
```

---

## 7. 关键 HTML DOM 模板与结构

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>网页盒子</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <!-- 自定义 100% 铺满原生标题栏 -->
  <div id="titlebar" class="titlebar">
    <div class="titlebar-title">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
        <line x1="8" y1="21" x2="16" y2="21"></line>
        <line x1="12" y1="17" x2="12" y2="21"></line>
      </svg>
      <span>网页盒子</span>
    </div>
    <div class="titlebar-controls">
      <button id="titlebar-minimize" class="titlebar-btn" title="最小化">
        <svg width="10" height="1" viewBox="0 0 10 1"><rect width="10" height="1"/></svg>
      </button>
      <button id="titlebar-maximize" class="titlebar-btn" title="最大化">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="1" y="1" width="8" height="8" rx="0.5"/>
        </svg>
      </button>
      <button id="titlebar-close" class="titlebar-btn close-btn" title="关闭">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" stroke-width="1.2">
          <path d="M1 1l8 8M9 1l-8 8"/>
        </svg>
      </button>
    </div>
  </div>

  <!-- 应用主容器 -->
  <div class="app-container">
    <!-- 侧边栏 -->
    <aside class="sidebar">
      <div class="sidebar-header">
        <h3>分类</h3>
      </div>
      <nav class="sidebar-nav" id="category-list">
        <button class="nav-item active" data-category="all">全部</button>
        <button class="nav-item" data-category="健康">健康</button>
        <button class="nav-item" data-category="刷题">刷题</button>
      </nav>
      <div class="sidebar-footer">
        <button id="btn-global-settings" class="btn-text">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
          <span>全局设置</span>
        </button>
      </div>
    </aside>

    <!-- 主内容区 -->
    <main class="main-content">
      <div id="app-grid" class="app-grid">
        <!-- 动态渲染的 App Card 节点 -->
      </div>
    </main>
  </div>

  <!-- 应用设置 Modal 弹窗 (紧凑一屏双列) -->
  <div id="settings-modal" class="modal-overlay" style="display: none;">
    <div class="modal-content">
      <div class="modal-header">
        <h3>应用设置</h3>
      </div>
      <div class="modal-body">
        <div class="settings-section">
          <h4>基础信息</h4>
          <div class="form-grid-2col">
            <div class="form-group">
              <label for="settings-app-name">应用名称</label>
              <input type="text" id="settings-app-name" class="form-input" placeholder="请输入应用名称" />
            </div>
            <div class="form-group">
              <label for="settings-app-group">分类标签</label>
              <input type="text" id="settings-app-group" class="form-input" placeholder="如：健康、刷题 (留空为未分类)" />
            </div>
          </div>
        </div>

        <div class="settings-section">
          <h4>数据备份与恢复</h4>
          <div class="btn-group">
            <button id="btn-settings-backup-now" class="btn-secondary">立即执行备份</button>
            <button id="btn-settings-restore-now" class="btn-secondary">从备份恢复</button>
          </div>
        </div>

        <div class="settings-section">
          <h4>桌面快捷方式</h4>
          <button id="btn-settings-shortcut" class="btn-secondary">创建桌面快捷方式</button>
        </div>
      </div>
      <div class="modal-footer">
        <button id="btn-settings-save" class="btn-primary">保存</button>
        <button id="btn-settings-cancel" class="btn-secondary">取消</button>
      </div>
    </div>
  </div>
</body>
</html>
```

---

## 8. 核心 CSS 样式表全量清单

```css
/* 全局基础重置 */
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: var(--bg-app);
  color: var(--text-primary);
  overflow: hidden;
  user-select: none;
}

/* 彻底抹杀 Chromium/WebView2 自带的原生黑箭头与破框浮层 */
input::-webkit-calendar-picker-indicator {
  display: none !important;
  opacity: 0 !important;
  -webkit-appearance: none !important;
}

/* 标题栏结构 */
.titlebar {
  height: 36px;
  background: var(--bg-app);
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-left: 12px;
  -webkit-app-region: drag; /* 允许窗口拖拽 */
}

.titlebar-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
}

.titlebar-controls {
  display: flex;
  height: 100%;
  -webkit-app-region: no-drag; /* 控制按钮禁用拖拽 */
}

.titlebar-btn {
  height: 100%;
  width: 46px;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-primary);
  cursor: pointer;
  border-radius: 0 !important; /* 铺满直角，依赖 HWND 原生裁切 */
  transition: background 0.15s ease;
}

.titlebar-btn:hover {
  background: rgba(0, 0, 0, 0.06);
}

.titlebar-btn.close-btn:hover {
  background: #e81123 !important;
  color: #ffffff !important;
}

/* 主容器与双栏 */
.app-container {
  display: flex;
  height: calc(100vh - 36px);
}

.sidebar {
  width: 220px;
  background: var(--bg-sidebar);
  padding: 16px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.main-content {
  flex: 1;
  padding: 20px;
  overflow-y: auto;
}

/* App Card 样式 */
.app-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}

.app-card {
  background: var(--bg-surface);
  border-radius: 16px;
  border: 1px solid var(--border-default);
  overflow: hidden;
  transition: all 0.2s ease;
}

.app-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

.card-hero {
  height: 140px;
  background: var(--bg-card-highlight);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.card-footer {
  padding: 12px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

/* 按钮体系 */
.btn-primary {
  background: #18181b;
  color: #ffffff;
  border: none;
  padding: 8px 20px;
  border-radius: 20px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s ease;
}

.btn-primary:hover {
  background: #27272a;
}

.btn-secondary {
  background: #f4f4f5;
  color: #18181b;
  border: none;
  padding: 8px 16px;
  border-radius: 20px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.btn-secondary:hover {
  background: #e4e4e7;
}

/* Modal 弹窗 overlay & content */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  width: 520px;
  max-height: 90vh;
  background: #ffffff;
  border-radius: 16px;
  padding: 24px;
  box-shadow: var(--shadow-modal);
}

.form-input {
  width: 100%;
  padding: 8px 14px;
  background: #ffffff;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  font-size: 13px;
  outline: none;
  transition: border-color 0.15s ease;
}

.form-input:focus {
  border-color: #18181b;
}
```

---

## 9. 前端交互状态机与逻辑

1. **模态框事件监听克隆防漏**：
   在打开应用设置 Modal 时，若使用 DOM 克隆技术（`cloneNode(true)`）清除旧的事件监听者，**必须对生成的每一个克隆新节点显式重新绑定事件处理器**（尤其是 `btn-settings-cancel` 隐藏 `modal.style.display = 'none'`）。
2. **三点下拉菜单与边界判断**：
   下拉菜单统一采用右对齐与下方弹出，且菜单项内不再包含横向箭头图标，从设计根源上规避边界溢出导致的视觉矛盾。
3. **数据双向与自动化持久保存**：
   全局设置修改后无需手动点击保存，采用 onChange / input 实时写回持久化配置，并于详情底部显示 `✓ 更改已实时自动持久化保存` 莫兰迪提示。
