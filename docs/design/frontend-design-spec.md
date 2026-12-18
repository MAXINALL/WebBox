# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-18

---

## 1. 技术栈、纯壳架构与两层玻璃秩序

- **技术栈**：React 19 + TypeScript + Tailwind CSS v4 + `bilalgursen/liquid-glass`（已按实际使用裁剪保留 20 个核心源文件）。业务层通过 Props、语义 Class 与 `:root` / `[data-theme='dark']` Token 调用，禁止修改组件库内部实现。
- **主壳纯粹性**：桌面主壳只包含通用应用网格（`AppGrid.tsx`）、通用数据/状态 hook（`useAppLibrary.ts`、`useDashboardPlugins.ts`、`usePointerDragSort.ts`、`useFlipGrid.ts`）、通用容器（`PluginWidgetHost.tsx`）、顶栏/侧栏骨架及弹窗/设置页，不包含任何业务特定小组件或应用专属正则。
- **三层明度对比**：
  - **外层底色（`--shell-bg`）**：浅色 `#e4e8f0` / 深色 `#090b10`；
  - **主工作区（`.workspace-pane`）**：浅色 `#f2f4f8` / 深色 `#11141c`（不挂 `backdrop-filter`，避免改写 `position: fixed` 包含块）；
  - **分组与卡片浮面（`.settings-surface`、`.app-tile`）**：浅色 `#ffffff` / 深色 `#1b1f2b`，配 `1px solid var(--card-edge)` 轮廓与轻影。
- **两层控件统一法则**：
  - **顶栏与浮层控制层**：`WorkspaceHeader` 通过通用 `actions?: ReactNode` 插槽渲染各页面操作条（主页 `+ 添加`、插件页 `刷新 | 打开目录`、诊断页 `刷新 | 复制 | 打开目录 | 清空`），与 `GlassDialog` / `GlassToaster` / Portal 菜单共同承担液体玻璃表现。
  - **内容表单与复用基座**：表单内部保留 `Switch size="sm"` 与 `GlassTabs size="sm"`，所有行内次级按钮、`CompactSelect` 与历史快照列表（`BackupSnapshotList`）统一复用 `.quiet-btn` / `.quiet-group` / `.snapshot-option`。
- **零硬编码色值与零内联样式**：`src/styles.css` 在 `:root`、`[data-theme='dark']`、`@theme` 之外禁止裸写 `#hex`、`rgb()` / `rgba()`；业务 `.ts`/`.tsx` 与 `src/index.html` 禁止出现 `style="..."`、JSX `style={{...}}` 或直接赋值 `.style.<prop>`。
- **原版标志保留**：`BrandMark` 保留项目原有 `viewBox="0 0 1024 1024"` 开口盒子双路径 SVG。

详见 [src/styles.css](../../src/styles.css#L1-L155) 中的 `:root` 与 `[data-theme='dark']` 语义 Token 清单。

---

## 2. 统一大卡式桌面小组件与直接拖拽

- **统一桌面小组件网格（`src/components/AppGrid.tsx`）**：
  - 普通应用采用 `h-[152px] rounded-[22px]` 卡片规格与通用单色应用标识；焦点置顶应用附加 `.app-tile.is-featured`（`grid-column: 1 / -1`，`h-[188px]`）在网格顶部通栏展示。
  - **Shadow DOM 通用小组件宿主（`src/components/PluginWidgetHost.tsx`）**：当用户为某应用启用了插件 `card-preview` 展示模式时，卡片主体直接挂载 `PluginWidgetHost`，在独立 Shadow Root 中继承主壳主题 Token、传入 `app`、`iconSrc`、`featured`、`WebBox`、`isPaused()`、`refresh()` 与 `onRefresh(handler)` 上下文，由插件全权自绘 DOM 与 scoped CSS；窗口聚焦、可见性恢复或 `webbox://dashboard-updated` 触发时通过 `onRefresh` 就地刷新，不重建 Shadow DOM；交互元素标记 `data-no-drag` 后通过 `composedPath()` 自动免于触发卡片拖拽与启动。
  - **SVG 净化防护**：来自插件的图标 SVG 或旧式 `{ type: 'html' }` 片段统一经 `Icons.tsx` / `PluginWidgetHost.tsx` 的 DOMParser 白名单净化器剥离脚本、危险协议与事件属性后渲染。
  - **分组拖拽与直接原卡悬浮**：`AppGrid` 与 `usePointerDragSort` 按置顶区与常规区隔离拖拽排序区间，保证不跨区越界混排；拖拽层使用 `.drag-floating-card` 独立渲染并通过 `useFlipGrid`（每次测量前取消未完成的 WAAPI 动画）平滑落位。
- **右键菜单与拖拽**：所有右键及弹出菜单经 `createPortal(..., document.body)` 渲染，打开时快照运行态与可用模式列表，关闭退场期间不跳变。

---

## 3. 设置页（4 大分组页）

- **通用（`SettingsGeneralTabs.tsx`）**：外观与窗口（深色外观、窗口置顶、默认启动分类）+ 分类标签管理（保留系统名拦截与删除分类联动清理应用标签）。
- **数据与存储（`SettingsStorageTab.tsx`）**：自动备份开关与目录 + SVG 存储占用比例条 + 各应用清缓存与 `BackupSnapshotList` 历史还原。
- **插件（`SettingsPluginsTab.tsx`）**：启用/禁用（含 `_disabled_plugins.json` 回滚与动态脚本加载）、表单配置子页（文本输入防抖写入）与 `.zip` 拖入安装。
- **诊断与关于（`SettingsDiagnosticsTabs.tsx`）**：运行日志级别切换、日志预览、顶栏动作与 Tauri 运行时动态版本号展示。

---

## 4. 动效编排与 GPU 护栏

- **Compositor 优先**：视图转场、卡片位移、菜单弹收与按钮微交互统一围绕 `transform` / `scale` / `opacity` 驱动，禁止动画触发布局重排属性。
- **空间连续性**：
  - 侧栏与内容舞台在真实模式切换后使用 `.sidebar-mode-enter` / `.view-stage`（`data-dir="forward | backward | up | down"`）响应导航方向；主题切换经 `runViewTransition(..., 'theme-switch')` 平滑过渡。
  - 网格重排由 `useFlipGrid` 驱动；右键及下拉菜单统一使用 `useAnimatedMenu` 按触发角展开与退场卸载。
- **无障碍与后台省电**：所有动画遵循 `prefers-reduced-motion: reduce`；窗口隐藏至托盘或页面不可见时挂载 `body.webbox-anims-paused`，暂停 CSS 动画、Web Animations 与后台轮询。
