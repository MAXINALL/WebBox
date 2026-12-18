# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-18

---

## 1. 技术栈与两层玻璃秩序

- **技术栈**：React 19 + TypeScript + Tailwind CSS v4 + `bilalgursen/liquid-glass`（WebGL2 光学控件与浮层）。`src/components/liquid-glass/` 按上游原样拷贝，业务层仅通过 Props、语义 Class 与 `:root` Token 调用，禁止修改组件库内部文件。
- **三层明度对比**：
  - **外层底色（`--shell-bg`）**：浅色 `#e4e8f0` / 深色 `#090b10`；
  - **主工作区（`.workspace-pane`）**：浅色 `#f2f4f8` / 深色 `#11141c`（不挂 `backdrop-filter`，避免改写 `position: fixed` 包含块）；
  - **分组与卡片浮面（`.settings-surface`、`.app-tile`）**：浅色 `#ffffff` / 深色 `#1b1f2b`，配 `1px solid var(--card-edge)` 轮廓与轻影。
- **两层控件统一法则**：
  - **顶栏与浮层控制层**：页面级操作工具栏统一集成至 `.workspace-header` 右侧（主页 `+ 添加`、插件页 `刷新 | 打开目录`、诊断页 `刷新 | 复制 | 打开目录 | 清空`），与 `GlassDialog` / `GlassToaster` / Portal 菜单共同承担液体玻璃表现。
  - **内容表单内部**：仅保留交互态触发玻璃透镜的 `Switch size="sm"`、`GlassTabs size="sm"`，所有行内次级按钮与 `CompactSelect` 触发器统一使用 `.quiet-btn` / `.quiet-group`。
- **现代细滚动条**：全站定制 `6px` 无箭头圆角滚动条（`--scrollbar-thumb`）。
- **零硬编码色值与零内联样式**：`src/styles.css` 在 `/* ===== 全局重置与基础样式 ===== */` 之后禁止裸写 `#hex`、`rgb()` / `rgba()`；业务 `.ts`/`.tsx` 与 `src/index.html` 禁止出现 `style="..."` 或 JSX `style={{...}}`。
- **原版标志保留**：`BrandMark` 必须原样保留项目原有 `viewBox="0 0 1024 1024"` 开口盒子双路径 SVG。

详见 [src/styles.css](file:///d:/Temp/Demo/WebAppBox/src/styles.css#L1-L165) 中的 `:root` 与 `[data-theme='dark']` 语义 Token 清单。

---

## 2. 统一大卡式桌面小组件与直接拖拽

- **统一桌面小组件网格（`src/components/AppGrid.tsx`、`src/components/NativeWidgets.tsx`）**：
  - 全站应用统一归入同一网格，统一为 `h-[152px] rounded-[22px]` 手机小组件大卡片比例与单色矢量图标系统（`.app-emblem` 直接落于卡片表面，不加灰底与边框嵌套）；
  - 焦点置顶应用附加 `.app-tile.is-featured`（`grid-column: 1 / -1`，`h-[188px]`），在主面板顶部通栏作为最大主卡片展示（默认卡片态采用 `p-5` 内边距与 `18px` 标题字号）；
  - `NativeClockCardBody`：左上单色徽标，左下紧致时间读数（`32px` `tabular-nums`）+ 应用名与右下日期星期；
  - `NativeMediaCardBody`：未播放媒体时保持与默认应用卡片一致的克制大卡片布局；播放或暂停且有曲目时采用上下双区排版——上方由 `54×54` `.widget-art-box` 封面容器与曲名/艺人副标题横排组成（右侧留出 `pr-8` 避让角标按钮），下方由 `3px` 圆角进度条、时间读数与一主两辅三键播控（`.widget-transport-ghost` 上一曲/下一曲 + `.widget-transport-primary` 播放/暂停）构成，并在播放期间做本地秒级进度步进；
  - `PluginCardBody`：通用结构化插件卡片渲染器，消费插件 `card-preview` 槽位返回的 `type: 'card'` 数据，顶部展示应用标识与 `.widget-phase-pill` 徽章，中部展示主标题/副标题与右侧大号指标（`stat` / `statUnit` / `statLabel`），底部以 `.widget-mini-grid` 渲染无框极简分段刻线与轻文字标签（`.widget-mini-chip-bar` + `.widget-mini-chip-label`，不内置具体业务文案与逻辑）；
  - **直接原卡拖拽**：`usePointerDragSort` 通过同步回调 ref 写入 `--drag-x` / `--drag-y` 并为 `.drag-floating-card` 独立设置表面样式（不继承 `.app-tile` 的 `transform` 过渡），拖起真实卡片内容并由 `useFlipGrid` 在松手后平滑落回目标槽位。
- **右键菜单与拖拽**：所有右键及弹出菜单经 `createPortal(..., document.body)` 渲染；顶栏与侧边栏空白区完整接入窗口拖拽及双击最大化。

---

## 3. 设置页（4 大分组页）

- **通用**：外观与窗口 + 分类标签；
- **数据与存储**：自动备份 + 存储占用与清理；
- **插件**：插件列表与配置子页（顶部操作条上移至顶栏）；
- **诊断与关于**：运行日志（开关 + `GlassTabs` 日志级别 + 预览盒，顶部操作条上移至顶栏）+ 关于与配置目录。

---

## 4. 动效编排与 GPU 护栏

- **Compositor 优先**：视图转场、卡片位移、菜单弹收与按钮微交互统一围绕 `transform` / `scale` / `opacity` 驱动，禁止动画触发布局重排属性。
- **空间连续性**：
  - 主界面与设置页切换、插件配置页下钻使用 `.view-stage` 与 `.sidebar-mode-enter`（`data-dir="forward | backward"`），分类/Tab 切换依索引方向使用 `data-dir="up | down"`，顶栏标题 `.header-title-enter` 同步响应方向。
  - 深/浅色主题切换经 `runViewTransition(..., 'theme-switch')` 实现跨界面平滑淡入过渡，并在不支持环境中降级为即时切换。
  - 卡片网格增删、置顶或重排由 `useFlipGrid`（WAAPI `translate3d` + `linear()` 轻量弹性缓动，降级为 `--ease-out-expo`）平滑过渡；悬浮拖拽卡通过 GPU `translate3d(var(--drag-x), var(--drag-y), 0)` 零延迟跟手。
  - 卡片右键菜单、设置下拉菜单与备份菜单统一使用 `useAnimatedMenu`，根据触发位置计算 `data-origin` 并以 `linear()` 弹性展开，关闭时维持动画完成后卸载。
- **无障碍与后台省电**：所有动画与过渡遵循 `prefers-reduced-motion: reduce`（收敛空间位移并保留温和透明度过渡）；窗口隐藏至托盘或页面不可见时挂载 `body.webbox-anims-paused`，全面暂停 CSS 动画、Web Animations FLIP 与轮询。
