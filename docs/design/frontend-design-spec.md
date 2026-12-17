# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-17

---

## 1. 技术栈与统一液态玻璃桌面基线

- **技术栈**：React 19 + TypeScript + Tailwind CSS v4 + `bilalgursen/liquid-glass`（WebGL2 光学控件与浮层）。`src/components/liquid-glass/` 按上游原样拷贝，业务层仅通过 Props、语义 Class 与 `:root` Token 调用，禁止修改组件库内部文件。
- **统一柔和材质层次（取代“2018 扁平线框 + 2026 肥胶囊”混搭）**：
  - **外层空气画布（`--shell-bg`）**：柔和冷雾渐变，承托右侧半透雾面主工作区（`.workspace-pane`）。
  - **分组浮面（`.settings-surface`）**：取消 `1px` 硬边框线框，改用 `--surface-elevated` 与轻量环境阴影（`--surface-elevated-shadow`）承载设置行与统计区，行间仅保留缩进内发丝线（`::before` `20px` 缩进）。
  - **材质边界（严禁在纯白底上贴 `clear` 灰胶囊）**：所有静止在浅/深面板上的 `GlassButton`、`GlassButtonGroup` 与 `CompactSelect` 必须显式使用 `material="tinted"`，并配合 `bg-[var(--glass-control-bg)]` 或 `bg-[var(--glass-elevated-bg)]`（主按钮使用 `bg-[var(--accent-bg)] text-[var(--accent-fg)]`）；`GlassLens` 承担导航滑动透镜，`GlassDropdownMenu` / `GlassTabs` 承担弹层与分段折射。
- **零硬编码色值与零内联样式**：`src/styles.css` 在 `/* ===== 全局重置与基础样式 ===== */` 之后禁止裸写 `#hex`、`rgb()` / `rgba()`；业务 `.ts`/`.tsx` 与 `src/index.html` 禁止出现 `style="..."` 或 JSX `style={{...}}`。
- **原版标志保留**：左侧边栏与关于页必须原样呈现项目原有 `viewBox="0 0 1024 1024"` 开口盒子双路径 SVG，仅随 `--brand-mark` Token 适配浅/深色，不包外框方盒。

详见 [src/styles.css](file:///d:/Temp/Demo/WebAppBox/src/styles.css#L1-L150) 中的 `:root` 与 `[data-theme='dark']` 语义 Token 清单。

---

## 2. 桌面双栏窗口架构与控件尺度

- **默认窗口尺寸**：`860 × 580`（最小 `680 × 460`），无边框透明主窗配合 Windows Mica。
- **桌面尺度铁律（禁止移动端大尺寸控件）**：
  - `Switch`：全站统一 `size="sm"`（`22 × 50px`）；
  - 选择器：禁止使用固定 `48 × 256px` 的 `GlassSelect`；少项固定选项使用 `GlassTabs size="sm"`（`36px` 高），动态单选列表使用 `CompactSelect`（基于 `GlassDropdownMenu` + `GlassButtonGroup size="sm"`，`32px` 高、宽贴合内容）；
  - 按钮合并：同一行多个关联或二级操作统一收进单个 `GlassButtonGroup size="sm"`，低频项收进相邻 `···` `GlassDropdownMenu`。
- **左侧边栏（`212px`）**：应用分类导航与设置导航均接入垂直 `GlassLens` 滑动透镜，选中胶囊使用 `.sidebar-lens-pill`（`rounded-[11px]`）。

---

## 3. 应用网格去嵌套与自适应展示

- **真实封面优先 + 无图紧凑磁贴**：
  - 有封面应用以 `16:10` 比例满出血呈现于 `.app-tile`（`rounded-[16px]`），移除图片与标题间多余分割线；
  - 无封面应用（`76px` 高）**取消描边 `.icon-well` 外框**，直接渲染按应用语义匹配的 `22px` 单色线性图标（`AppSemanticMark`）与应用名；
  - 仅保留名称与按需显示的「局域网」胶囊，支持拖拽排序与右键 / 悬停 `···` 上下文菜单。

---

## 4. GPU 护栏

- 窗口隐藏至托盘或页面不可见时挂载 `body.webbox-anims-paused`，全面暂停 CSS 动画与过渡。
