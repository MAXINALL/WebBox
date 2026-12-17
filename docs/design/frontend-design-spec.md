# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-17

---

## 1. 技术栈与分层秩序

- **技术栈**：React 19 + TypeScript + Tailwind CSS v4 + `bilalgursen/liquid-glass`（WebGL2 光学控件与浮层）。`src/components/liquid-glass/` 按上游原样拷贝，业务层仅通过 Props、语义 Class 与 `:root` Token 调用，禁止修改组件库内部文件。
- **清晰三层表面对比（取消浅白套纯白与脏灰胶囊）**：
  - **外层底色（`--shell-bg`）**：浅色 `#e9edf4` / 深色 `#0b0d12` 承托侧边栏；
  - **主工作区（`.workspace-pane`）**：浅色 `#f5f7fa` / 深色 `#13161f`（禁止在 `.workspace-pane` 上挂载 `backdrop-filter`，避免改变 `position: fixed` 包含块导致浮层漂移）；
  - **分组与卡片浮面（`.settings-surface`、`.app-tile`）**：浅色 `#ffffff` / 深色 `#1c202c` 配轻量环境阴影。
- **玻璃边界与原生次级控件**：
  - 液态玻璃控件专用于 `Switch size="sm"`、`GlassTabs size="sm"`、侧边栏 `GlassLens` 滑动透镜、主操作 `+ 添加`、浮层操作组（`--glass-elevated-bg`）及 `GlassDialog` / `GlassDropdownMenu` / `GlassToaster`；
  - 白色浮面内部的次级操作统一使用 `.quiet-btn` 与 `.quiet-group`（零发灰脏影）。
- **零硬编码色值与零内联样式**：`src/styles.css` 在 `/* ===== 全局重置与基础样式 ===== */` 之后禁止裸写 `#hex`、`rgb()` / `rgba()`；业务 `.ts`/`.tsx` 与 `src/index.html` 禁止出现 `style="..."` 或 JSX `style={{...}}`。
- **原版标志保留**：`BrandMark` 必须原样保留项目原有 `viewBox="0 0 1024 1024"` 开口盒子双路径 SVG。

详见 [src/styles.css](file:///d:/Temp/Demo/WebAppBox/src/styles.css#L1-L165) 中的 `:root` 与 `[data-theme='dark']` 语义 Token 清单。

---

## 2. 交互细节、桌面窗口拖拽与卡片重排

- **右键菜单零漂移**：所有卡片与存储菜单必须经 `createPortal(..., document.body)` 挂载到文档根部，使用 `--ctx-x` / `--ctx-y` 按视口安全边距钳制。
- **桌面拖拽**：
  - 卡片排序通过 `PointerEvent`（6px 防误触阈值 + 浮层预览 + 实时索引重排）实现；
  - 顶栏 `<header data-tauri-drag-region>`、标题、侧边栏顶部品牌区及空白弹性区域均支持拖拽窗口，双击顶栏空白区切换最大化/还原。
- **真实图标 + 插件小组件生态**：
  - 优先展示插件 `card-preview` 小组件（支持卡片右键「显示方式」实时切换）；
  - 无封面与无小组件卡片采用 `.app-emblem` 质感徽标，优先级：真实网页 `favicon` / 本地 `get_app_icon` -> 插件 `card-icons` -> 双层精绘语义图标；同时支持插件角标（`card-badges`）与侧边栏推荐/快捷槽位（`recommendations` / `sidebar-items`）。

---

## 3. 设置页整合（4 大分组页）

- **通用**：外观与窗口（深色外观 / 窗口置顶 / 默认启动分类 `CompactSelect`）+ 分类标签。
- **数据与存储**：自动备份 + 存储占用（三项概览与内联 SVG 占比条 + 应用存储列表与 `.quiet-group` 菜单）。
- **插件**：安装提示 + 合并工具条 + 插件列表与子页配置。
- **诊断与关于**：运行日志（`Switch size="sm"` + `GlassTabs size="sm"` 日志级别 + 工具条 + 日志框）+ 关于与配置目录。

---

## 4. GPU 护栏

- 窗口隐藏至托盘或页面不可见时挂载 `body.webbox-anims-paused`，全面暂停 CSS 动画与过渡。
