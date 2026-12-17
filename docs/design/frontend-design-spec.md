# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-17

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

## 2. 原生卡片小组件与桌面交互

- **原生 React 小组件卡片（`src/components/NativeWidgets.tsx`）**：
  - 移除旧版 HTML 字符串注入与演示假数据，重构为与 `.app-tile` 同源的原生组件；
  - `NativeMediaCardBody`：接入真实 Windows GSMTC（`get_media_info` / `control_media`），呈现专辑封面、曲目、细进度条与切歌/播放控制；
  - `NativeClockCardBody`：纯正建筑感实时时钟与日期星期；
  - 随 `music-widgets` / `clock-widgets` 插件启停状态动态生效，并支持右键「显示方式」与紧凑图标互切。
- **右键菜单与拖拽**：所有右键及弹出菜单经 `createPortal(..., document.body)` 渲染；卡片排序通过 `PointerEvent` 实现，顶栏与侧边栏空白区完整接入窗口拖拽及双击最大化。

---

## 3. 设置页（4 大分组页）

- **通用**：外观与窗口 + 分类标签；
- **数据与存储**：自动备份 + 存储占用与清理；
- **插件**：插件列表与配置子页（顶部操作条上移至顶栏）；
- **诊断与关于**：运行日志（开关 + `GlassTabs` 日志级别 + 预览盒，顶部操作条上移至顶栏）+ 关于与配置目录。

---

## 4. GPU 护栏

- 窗口隐藏至托盘或页面不可见时挂载 `body.webbox-anims-paused`，全面暂停 CSS 动画与过渡。
