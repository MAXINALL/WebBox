# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-17

---

## 1. 设计系统与 Token 规范

### 1.1 美学原则
- **莫兰迪暖灰白极简**：以暖纸灰底色（`--bg-base: #f7f7f5`）、纯白工作面（`--bg-surface: #ffffff`）、炭黑主字（`--text-primary: #1a1917`）构成高对比低噪音界面，保持单一强调色（`--accent: #2563eb`）。
- **无装饰克制**：禁止无信息价值的假封面渐变、运行状态指示点、Slogan 与冗余解释文案；二级操作收进按需展开的三点菜单。
- **零硬编码色值**：`src/styles.css` 中除 `:root` 变量声明外，禁止裸写 `#hex`、`rgb()` / `rgba()`；HTML 与 JS 模板禁止出现内联 `style="..."`。

### 1.2 全局 CSS 变量定义（41 个语义 Token）
详见 [src/styles.css](file:///d:/Temp/Demo/WebAppBox/src/styles.css#L1-L57)：
- **背景层级**：`--bg-base`、`--bg-surface`、`--bg-elevated`、`--bg-subtle`、`--bg-hover`、`--bg-btn-grey`、`--bg-btn-grey-hover`、`--bg-active-pill`、`--bg-backdrop`、`--bg-drop-overlay`、`--bg-placeholder`
- **边框令牌**：`--border-default`、`--border-hover`、`--border-subtle`、`--border-focus`
- **文字层级**：`--text-primary`、`--text-secondary`、`--text-muted`、`--text-inverse`
- **状态与强调**：`--accent`、`--accent-subtle`、`--status-running`、`--status-error`、`--status-error-bg`、`--close-hover-bg`、`--scrollbar-thumb`、`--scrollbar-thumb-hv`
- **阴影、圆角、字体与动效**：`--shadow-sm` / `md` / `lg`、`--radius-sm` / `md` / `lg` / `card` / `pill`、`--font-sans` / `mono`、`--ease-out` / `in`、`--duration-fast` / `normal`

---

## 2. 窗口与双栏布局

- **默认窗口尺寸**：`860 × 580`（最小 `680 × 460`），自定义 `36px` 无边框标题栏，右上角窗口控制按钮为直角铺满（`46 × 36`），关闭按钮悬停使用 `--close-hover-bg`。
- **左侧边栏（`196px`）**：应用标题、分类列表、按需显现的插件扩展区块（无条目时自动隐藏 `.is-hidden`）、底部固定「设置」入口。
- **主内容区（居中限宽 `720px`）**：顶部页头展示当前分类标题、计数与「添加」按钮；空状态在无应用时通过 `.empty-state` 居中提示。

---

## 3. 应用卡片与无感交互规范

- **双列纯排版卡片（`.app-card`）**：横向排列 `38×38` 暖灰圆角图标徽章（`.card-icon-badge`）、应用名与分类摘要（`.card-meta`）、以及悬停/键盘聚焦/菜单打开时显现的三点菜单（`.card-more-dropdown`）。
- **无感托管交互**：点击卡片主体直接触发启动服务并打开窗口；关闭窗口时由后端自动回收本地服务（仅在开启「局域网共享」时保持常驻）。
- **层叠规范**：悬停或聚焦卡片提升 `z-index: 20`，菜单打开时（`.app-card:has(.card-more-dropdown.show)`）提升至 `z-index: 80` 且取消位移避免菜单被下排卡片遮挡。

---

## 4. 设置页与原生弹窗规范

- **设置页三段式骨架**：所有设置 Tab 统一遵循 `<h2 class="settings-page-title">` -> 可选 `.settings-group-section-title` -> `.codex-card-group` -> `.codex-settings-row`。
- **原生 `<dialog>` 顶层体系（`.modal-dialog`）**：全站弹窗采用原生 `<dialog closedby="any">` 配合 `showModal()`、`@starting-style` 与 `transition-behavior: allow-discrete`，并支持 `prefers-reduced-motion` 降级与 `overscroll-behavior: contain`。
- **`CustomSelect` 顶层渲染**：打开下拉时优先挂载至所属 `<dialog>`（否则 `document.body`）并启用 `popover="manual"` 避开 `inert` 与容器裁切，销毁时通过 `AbortController` 统一解绑监听器。
- **GPU 护栏**：主窗口隐藏或最小化时挂载 `body.webbox-anims-paused`，全面暂停动画与过渡。
