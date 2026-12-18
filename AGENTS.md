# WebBox (网页盒子) 项目规则

> 最后更新：2026-12-18（同步 React 19 + Liquid Glass 纯壳架构、Shadow DOM 插件渲染、Capability 最小权限拆分与 `127.0.0.1` 默认隔离绑定）

## 前端设计与纯壳架构（每次涉及前端 UI 必须遵守）

**设计规范是唯一权威**：`docs/design/frontend-design-spec.md`。

任何前端设计/修改（新页面、新组件、样式调整、交互改动）开始前，必须：

1. 先阅读 `docs/design/frontend-design-spec.md`（三层明度、Design Tokens、控件层次、Shadow DOM 插件插槽规范）
2. 严格核对 `:root` 与 `[data-theme='dark']` 中的 CSS 变量清单（`src/styles.css`），禁止自造私有色彩或裸写色值
3. 设计与编码完成后自查是否违反纯壳原则、基座复用与去内联样式铁律

硬性禁止：

- **主程序纯壳铁律**：主程序只提供通用应用列表、生命周期管控、设置骨架与 Shadow DOM 容器（`PluginWidgetHost.tsx`）；严禁在壳子代码中硬编码任何特定应用卡片 UI、业务正则匹配、或业务专属文案/数据结构，所有小组件视图与交互完全由数据目录插件通过 `card-preview` 槽位自绘。
- **零裸写色彩（Token 配额制）**：`src/styles.css` 在 `:root`、`[data-theme='dark']`、`@theme` 之外严禁裸写 `#hex` / `rgb()` / `rgba()` 色值，业务组件仅通过 `var(--...)` 或 Tailwind Token 引用；新增色值必须经由用户显式确认。
- **Token 语义化命名，禁止颜色名**：Token 必须以功能与层级命名（如 `--shell-bg`、`--pane-bg`、`--ink-primary`、`--danger-fg`），严禁使用 `--red`、`--blue` 等颜色名。
- **严禁行内样式（Zero Inline Styles）**：TSX/TS/HTML 中禁止出现 `style="..."`、`style={{...}}` 或直接赋值 `element.style.<prop>`（悬浮拖拽坐标 `--drag-x/y/w/h` 与菜单坐标 `--ctx-x/y` 仅允许通过 `element.style.setProperty('--...', ...)` 写入）。
- **基座与组件库复用**：控件优先复用 `src/components/liquid-glass/`（`GlassButton`、`GlassButtonGroup`、`GlassTabs`、`GlassLens`、`GlassDialog`、`GlassToaster`、`Switch`）与全局基座（`CompactSelect`、`BackupSnapshotList`、`.app-tile`、`.settings-surface`、`.settings-row`、`.quiet-btn`、`.quiet-group`），禁止为单一页面自造孤立样式体系或擅自修改 `liquid-glass` 内部源码。
- **顶栏与设置页统一骨架**：主工作区顶栏通过 `WorkspaceHeader` 的通用 `actions` 插槽接收各视图工具条（禁止将具体 Tab 工具栏硬编码进 `WorkspaceHeader`）；设置页 4 个分组统一使用 `.settings-section-title` + `.settings-surface` + `.settings-row` 结构。
- **禁止无序弹窗/卡片堆砌**：保持三层明度克制排版，除默认 `BrandMark` 标识与 `PluginWidgetHost` 插件自绘区外，避免无信息价值的装饰元素。

### 前端编码前强制自查门禁（AI 自我审查机制，强制执行）

任何涉及前端 UI（HTML、CSS、TSX/TS）的方案或编码，AI **必须在思考链与回复中逐项自查并显式声明以下 4 项自检结果**，未通过自查严禁动手写代码：

1. **纯壳与基座复用核对**：本次改动是否不向主壳引入任何业务专属卡片逻辑，且 UI 控件 100% 消费已有基座组件（`GlassButton` / `GlassButtonGroup` / `GlassDialog` / `GlassTabs` / `Switch` / `CompactSelect` / `.settings-surface` / `.settings-row` / `.quiet-btn` / `.quiet-group`）？
2. **页面与顶栏结构核对**：设置视图是否遵守 `.settings-section-title` + `.settings-surface` + `.settings-row` 结构？顶栏操作条是否通过 `WorkspaceHeader` 的 `actions` 插槽注入？
3. **零内联样式与 Token 检查**：TSX/TS 中是否零 `style="..."`、零 `style={{...}}`、零直接 `.style.<prop>` 赋值？CSS 主题块外是否零裸写 `#hex`/`rgb`/`rgba`？
4. **GPU 护栏与动效侵入检查**：窗口隐藏或最小化到托盘时是否受 `body.webbox-anims-paused` 与 `prefers-reduced-motion` 管控？插件 Shadow DOM widget 是否正确处理 `ctx.isPaused()` 并返回清理函数？

### 自动化守门员（Doctor 检查与防盲信铁律）
- 项目已集成自动化体检脚本 `scripts/code_doctor.cjs`，可通过 `npm test`（`code_doctor.cjs && npx tsc --noEmit`）或 `npm run doctor` 一键触发，任意违规项会以非零退出码拦截通过；
- **守门员扫描范围**：CSS 主题块内/外色彩与死/未定义 Token 检测、内联 style 与直接 DOM `.style.*` 违规、超大单文件 (`>500` 行)、口水复盘注释、Rust `generate_handler!` <-> `allow-all-commands` / `allow-app-window-commands` / `LAN_ALLOWED_COMMANDS` 同步、以及 `src/ipc.ts` <-> Rust 注册命令同步；
- **Doctor 真实能力边界与防盲信铁律（强制铭记）**：Doctor 脚本仅能验证静态规则与契约存在性，**无法替代对视觉一致性、业务解耦、前端交互竞态与后端并发安全的白盒审查**。严禁将“Doctor 体检通过”等同于全面合规；
- **守门员资产绝对受保护**：`scripts/code_doctor.cjs` 是系统级守门员资产，**严禁 AI 擅自弱化校验规则、删除检查项或蒙混过关**；
- **严禁掩耳盗铃**：遇到体检报错或编译警告时，**必须 100% 从业务代码溯源并根治**，严禁通过修改测试断言或伪造白名单来假装解决问题。

---

## 后端与系统安全规范（Rust & Tauri IPC）

1. **ACL 与窗口 Capability 同步铁律**：
   - 新增或修改 `#[tauri::command]` 必须同步更新 `src-tauri/src/lib.rs` 的 `generate_handler!` 与 `src-tauri/permissions/default.toml` 的 `allow-all-commands`；
   - `default.json` capability 仅绑定主窗口 `"main"`；子应用窗口 `app_win_*` 通过 `capabilities/app-window.json` 仅授予 `allow-app-window-commands` 最小运行时子集，禁止向子窗口开放应用管理、目录打开或任意安装命令。
2. **异步非阻塞铁律**：后端执行外部进程（PowerShell 或可执行文件）及媒体控制（GSMTC）时，严禁在 `async fn` 中直接调用阻塞的 `Command::output()` 或同步文件系统遍历，必须统一使用 `tokio::task::spawn_blocking` 派发。
3. **宿主命令安全边界**：禁止暴露动态任意代码执行原语，外部系统命令必须由插件在 `manifest.json` 中声明式注册，参数必须结构化校验并通过 stdin / 环境变量传递。
4. **存储路径沙箱隔离与系统文件保护**：所有文件读写必须通过 `get_shared_data_path` 进行相对路径/符号链接防穿越检查，严格限制在 `{config_dir}/shared_data/` 内；`_` 前缀系统保留文件仅允许主窗口（`"main"`）读写、删除、列举与探测，子应用窗口与局域网均严格禁止访问及过滤隐藏。
5. **局域网网络隔离与白名单单源查表**：每个托管应用默认仅绑定 `127.0.0.1`，仅在显式开启 `lan_shared` 时切换绑定 `0.0.0.0`；`server.rs` 中的 `LAN_ALLOWED_COMMANDS` 是局域网暴露命令的唯一可信源，严禁在此列表之外放行高危管理命令。

---

## 文档管理（docs/ 命名与维护规则）

**docs/ 目录即状态**：
- `docs/overview.md` = 【系统总览与文档地图】系统原理、全景架构与文档导航总中枢
- `docs/design/` = 现行设计与接口规范（如 `frontend-design-spec.md`、`system-architecture.md`、`plugin-developer-guide.md`）
- `docs/plans/` = 已归档与正在执行的实施计划（如 `code-quality-refactoring-plan.md`、`full-audit-remediation-plan.md`）
- `docs/reports/` = 一次性审计/审查/体检全景报告（如 `code-quality-audit-report.md`）
- `docs/notes/` = 事实层（避坑档案，按需查阅）；`docs/notes/enforcement-notes.md` = 强化层（行为规则，每次会话唯一必读）

**文件命名与头部状态行规范**：
- 全小写 kebab-case，禁止驼峰/下划线（如 `code-quality-audit-report.md`）
- 每份 `design/` 与 `plans/` 文档头部必须有状态行：`> 状态：已实现 / 部分实现 / 设计稿 / 已过时 · 最后核对：YYYY-MM-DD`
- 跨文档链接统一使用仓库相对路径，禁止写入本地机器绝对 `file:///` 路径
- 重命名或移动文档必须使用 `git mv` 并同步更新所有跨目录引用链接

**规则自我更新（强制执行）**：
- 规则与 notes **不是永恒正确的**：当实测结果与规则矛盾时，**以实测为准，当场修正文档**（改 `AGENTS.md` 或 `docs/notes/` 对应条目，注明日期与原因，git 提交），禁止"按旧规则办事"或将错就错。
- 修正文档与遵守旧规则冲突时，**修正优先**，并在回复中说明"规则已更新：……"。

---

## 通用准则

- **默认输出中文**。在与用户的交互中，除非用户明确要求其他语言，否则一律使用中文进行回复。
- **禁止使用 emoji**，除非用户主动提出。图标统一使用 SVG 图标代替。
- **代码版本控制（Git 边做边提交）**：涉及代码的修改动手前先确认 Git 状态，每完成一部分修改立即提交一次，边做边提交，确保每步均可单独回滚。
- **问题型提问绝不构成编码授权（强制执行）**：用户问"怎么优化/怎么改/怎么处理/你觉得应该怎么做/解决方案是什么"等方案型问题——即使此前已有落地授权，**授权不可跨问题延续**，新问题必须重新输出方案并等待明确授权词（"开始/开始编码/动手吧/实施/改吧"等）后才可动代码；**动手前最后一条用户消息必须含授权词**，没有就只给方案。
- **前端资源热更新**：`src/` 下的 HTML/CSS/JS/TSX 修改在 `npm run tauri dev` 模式下热更新即时生效，无需重新执行 `cargo build`。
- **零警告门禁**：`cargo check` / `cargo build` 不允许产生任何 warning（存量已全部清零）。新增代码产生的警告必须在当下立即清理。
- **验证与测试纪律（安全隔离）**：自动化测试若涉及写操作，必须在独立临时路径进行或先备份受影响的数据文件；测试结束后必须核对数据未被污染。
- **防臆测与提问优先门禁（强制执行）**：严禁凭空臆测、举例引导或替用户做决定。凡是需求中存在模糊、未显式指定的区域，第一时间提出澄清问题，等待用户确认。
- **禁止口头承诺与表演性表态（强制执行，绝不空谈）**：严禁在回复中使用“我保证”、“我以后一定”、“彻底敲醒了我”、“绝不再犯”等情绪化、无实质效力的口头承诺与反思套话。发现问题或踩坑时，**唯一允许的闭环动作是且仅是：修改规则文档（AGENTS.md / docs/notes/）、加固自动化测试/校验脚本、或者给出客观准确的根因分析与可落地的实施方案**。回复保持冷峻、客观、陈述事实与方案，绝不做任何口头保证。
