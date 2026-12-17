# 网页盒子 (WebBox) 前端 UI/UX 设计规范

> 状态：已实现 · 最后核对：2026-12-17

---

## 1. 技术栈与美学基线

- **技术栈**：React 19 + TypeScript + Tailwind CSS v4 + `bilalgursen/liquid-glass`（WebGL2 光学控件与浮层）。`src/components/liquid-glass/` 按上游原样拷贝，业务层仅通过 Props、语义 Class 与 `:root` Token 调用，不直接修改组件库内部文件。
- **双外观中性秩序（Daylight Neutral & Obsidian Dark）**：
  - 浅色模式以微冷云母灰外框（`--shell-bg: #f1f2f5`）承托纯白浮起主画布（`--pane-bg: #ffffff`），高对比深墨主强调（`--accent-bg: #111318`）；
  - 深色模式采用黑曜石底色（`--shell-bg: #0b0c0f`）配深灰工作区（`--pane-bg: #12141a`）与纯白强调。
- **零硬编码色值与零内联样式**：`src/styles.css` 在 `/* ===== 全局重置与基础样式 ===== */` 之后禁止裸写 `#hex`、`rgb()` / `rgba()`；业务 `.ts`/`.tsx` 与 `src/index.html` 禁止出现 `style="..."` 或 JSX `style={{...}}`。
- **克制原则**：禁止无信息价值的假封面渐变、运行状态绿点、搜索框、Slogan 与冗余解释文案。

详见 [src/styles.css](file:///d:/Temp/Demo/WebAppBox/src/styles.css#L1-L115) 中的 `:root` 与 `[data-theme='dark']` 语义 Token 清单。

---

## 2. 桌面双栏窗口架构（侧边栏 + 浮起主画布）

- **默认窗口尺寸**：`860 × 580`（最小 `680 × 460`），无边框透明主窗配合 Windows Mica。
- **左侧边栏（`216px`）**：
  - 主导航模式：应用标识（支持 `data-tauri-drag-region` 拖拽）、动态分类导航与数量计数、底部浅/深色外观切换及「设置」入口；
  - 设置模式：「← 返回」与三组设置导航（偏好：常规/分类；数据：备份/存储；扩展与诊断：插件/日志/关于）。
- **右侧浮起主画布（`.inset-pane`）**：带 `1px` 细描边与顶部微高光；集成式顶栏（`h-13`）提供分类/设置标题、空白拖拽区、唯一主按钮「添加」（仅应用视图）以及右上角窗口控制按钮（最小化/最大化/关闭）。

---

## 3. 自适应应用展示与按需交互

- **真实封面优先 + 无图紧凑降级**：
  - 优先加载 `{config_dir}/thumbnails/{id}.*` 自定义封面或应用根目录 `{cover,preview}.{svg,png,jpg,jpeg,webp}`，以 `16:10` 比例渲染在卡片上半区；若设为焦点置顶（`pinned`）且有多个封面应用，在宽屏下自动跨 2 列展示；
  - 尚未配置封面的应用自动渲染为紧凑「图标 + 名称」卡片（`.app-card-surface`，`72px` 高），不留空白占位框。
  - 所有布局采用响应式 `auto-fill` 网格，适应任意应用数量（`0` 到多屏滚动）与窗口宽度。
- **零常驻按钮堆叠**：卡片静态下仅保留应用名与按需显示的「局域网」标识；点击主体直接启动服务并打开独立窗口；支持拖拽排序（`reorderApps`）；右键卡片任意区域或悬停点击右上角 `28×28` 图标按钮展开毛玻璃上下文菜单（`.glass-context-menu`）。

---

## 4. 设置页、弹窗与 GPU 护栏

- **统一细分割行骨架**：7 个设置 Tab 统一使用 `.hairline-row` 分割行，搭配 `bilalgursen/liquid-glass` 的 `Switch`、`GlassSelect`、`GlassButton` 与 `GlassDialog`。
- **GPU 护栏**：窗口隐藏至托盘或页面不可见时挂载 `body.webbox-anims-paused`，全面暂停动画与过渡。
