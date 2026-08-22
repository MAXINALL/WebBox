# 网页盒子 (WebAppBox) 前端 UI/UX 设计与复刻全景规范文档

> 状态：已实现 · 最后核对：2026-08-22
> **文档目标**：本文档旨在提供一份无歧义、完整且自包含的前端设计与实现全景规范。任何智能体或开发者依赖本文档即可从 0 开始精确复刻出“网页盒子”的前端界面、样式体系与交互逻辑。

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

### 1.1 设计美学哲学 (莫兰迪静谧极简风格)
- **色彩调性**：全盘采用低饱和、沉稳高雅的莫兰迪色系（暖灰、乳白、低彩度淡黄、炭黑）。严禁使用高饱和度纯红、纯蓝、纯绿。
- **圆角体系**：
  - 窗口/卡片大容器：`var(--radius-lg)` (12px) / `var(--radius-card)` (14px)
  - 文本框与内嵌组：`var(--radius-md)` (8px)
  - 标题栏控制按钮：`0px` 直角铺满（依赖操作系统 HWND 窗口边缘原生裁剪）
- **字体族**：`var(--font-sans)`（即 `-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif`）

### 1.2 全局 CSS 变量定义 (Design Tokens)
```css
:root {
  /* 背景层级 */
  --bg-base:       #fafafa;     /* 页面底色 — 清爽微灰 */
  --bg-surface:    #ffffff;     /* 卡片/面板 — 纯白 */
  --bg-elevated:   #ffffff;     /* 悬浮/弹窗 — 纯白 */
  --bg-hover:      #fafafa;     /* 悬停态背景 */
  --bg-active:     #f4f4f5;     /* 按下态背景 */

  /* 纯粹超浅纯暖灰按钮背景 */
  --bg-btn-grey:   #f4f4f5;
  --bg-btn-grey-hover: #e4e4e7;

  /* 极浅边框令牌 */
  --border-default:     #e4e4e7;
  --border-hover:       #d4d4d8;
  --border-focus:       #2563eb;

  /* 文字 */
  --text-primary:    #18181b;   /* 主文字 — 清爽近黑 */
  --text-secondary:  #71717a;   /* 副文字/弱化子项 — 标准中灰 */
  --text-muted:      #a1a1aa;   /* 提示文字 — 浅灰 */
  --text-inverse:    #ffffff;

  /* 强调色 */
  --accent:          #2563eb;
  --accent-hover:    #1d4ed8;
  --accent-light:    rgba(37, 99, 235, 0.08);

  /* 状态色 */
  --status-running:     #10b981;   /* 运行中 — 实心绿点、呼吸环、成功文字 */
  --status-running-bg:  rgba(16, 185, 129, 0.12);  /* 极淡绿晕、局域网标签底 */
  --status-stopped:     #a1a1aa;   /* 已停止 — 灰点 */
}
```

---

## 2. 标题栏与窗口控制规范

### 2.1 无边框窗口与控制按钮
- **物理尺寸**：标题栏整体高度固定 `36px`。
- **按钮布局**：右上角依次为【最小化】、【最大化/还原】、【关闭】按钮。
  - 尺寸：每个按钮固定 `height: 36px; width: 46px; border-radius: 0;`
  - **裁剪原则**：控制按钮铺满直角，依赖 Windows 系统 HWND 原生裁切圆角。
  - **Hover 样式**：
    - 最小化 / 最大化：`:hover` 背景色为 `rgba(0, 0, 0, 0.06)`
    - 关闭按钮：`:hover` 背景色为 `#e81123`，图标颜色变为 `#ffffff`；非 Hover 状态下背景为透明。

---

## 3. 整体布局与侧边栏规范

### 3.1 页面布局划分
应用采用经典左右双栏结构：
1. **左侧侧边栏 (Sidebar)**：`width: 220px; flex-shrink: 0; padding: 16px;`
2. **右侧主内容区 (Main Area)**：`flex: 1; height: calc(100vh - 36px); overflow-y: auto; padding: 20px;`

### 3.2 侧边栏元素组成
- **顶部 Header**：logo 图标与“网页盒子”应用标题（`font-size: 16px; font-weight: 600;`）。
- **分类导航组**：分类项包含“全部”及各自定义分类。激活态为莫兰迪灰胶囊块（`background: #e4e4e7; font-weight: 500;`）。
- **底部全局设置入口**：固定在侧边栏底部，包含齿轮 SVG 图标与“全局设置”文本。

---

## 4. 应用卡片与组件规范

### 4.1 卡片结构与网格 (App Card Grid)
- **容器网格**：`display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px;`
- **卡片外观**：
  - 容器：`background: var(--bg-surface); border-radius: 16px; overflow: hidden; border: 1px solid var(--border-default); transition: all 0.2s ease;`
  - Hover 效果：`transform: translateY(-2px); box-shadow: var(--shadow-md);`

### 4.2 卡片区域拆解
1. **顶部视觉展示区 (Card Hero Area)**：比例固定为 `16:10`（使用 `aspect-ratio: 16 / 10` 宽画幅）。背景色为莫兰迪渐变色。
2. **底部操作与信息区 (Card Footer)**：Padding: `12px 16px`。包含应用名称、分类 Tag、启动按钮与三点操作菜单。
