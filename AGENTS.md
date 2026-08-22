# WebBox (网页盒子) 项目规则

## 前端设计（每次涉及前端 UI 必须遵守）

**设计规范是唯一权威**：`docs/design/frontend-design-spec.md`（莫兰迪静谧极简设计 Morandi Typographic Minimalism）。

任何前端设计/修改（新页面、新组件、样式调整、交互改动）开始前，必须：

1. 先阅读 `docs/design/frontend-design-spec.md`（色彩哲学、排版层级、Design Tokens 规范、网格与组件体系）
2. 严格核对 `:root` 中的 CSS 变量清单（`src/styles.css`），禁止自造私有色彩或尺寸
3. 设计与编码完成后自查是否违反基座复用、色彩配额与去内联样式铁律

硬性禁止：

- **新增颜色（配额制）**：所有色彩必须通过 CSS 变量（`var()`）引用 `:root` 色板（`--bg-base` / `--bg-surface` / `--text-primary` / `--text-secondary` / `--accent` / `--status-running` / `--status-error` 等），严禁在 CSS 规则或 JS 模板中裸写 `#hex` / `rgb()` / `rgba()` 色值；新增色值必须经由用户显式确认。
- **Token 语义化命名，禁止颜色名**：Token 必须以功能与层级命名（如 `--bg-hover`、`--status-running`），严禁使用 `--red`、`--blue` 等颜色名。
- **严禁行内样式（Zero Inline Styles）**：JS 模板字符串中一律禁止出现 `style="..."`；DOM 元素显隐与尺寸控制必须使用全局原子类（如 `.is-hidden`、`.is-flex`、`.is-block`、`.is-inline-flex`、`.is-full-width`）或预定义的组件修饰类。
- **发明新卡片容器/新按钮体系/新选择器**：必须复用已有全局基座（`.app-card`、`.codex-settings-row`、`.btn-primary`、`.btn-secondary`、`.btn-codex-action`、`CustomSelect` 组件）。
- **新样式必须全局基座化注册再引用，禁止孤立类**：严禁为单一页面/局部元素自造私有类名（如 `.about-hero-*`、`.xxx-custom-*`）；任何新组件必须先在 `docs/design/frontend-design-spec.md` 登记尺寸规范与 Token 档位并获用户批准，再在 `src/styles.css` 注册为全局可复用基座，最后在业务中引用。
- **设置页三段式结构铁律（严格一致性）**：所有设置 Tab 视图必须 100% 遵循统一视觉层级：`顶层标题 <h2 class="settings-page-title">...</h2>` -> `可选分组标题 <div class="settings-group-section-title">...</div>` -> `标准卡片容器 .codex-card-group` -> `标准行卡片 .codex-settings-row`。严禁在任何设置 Tab 内私自插入异形 Hero Card、假封面或跳过顶层标题。
- **信息堆砌与假装饰**：遵循纯粹排版极简主义，去除无信息价值的假封面、俗艳渐变与花哨投影。
- **多个强调色并存**：页面保持单一强调色（`--accent`），除状态指示点（运行绿/停止灰/错误红）外，禁止大面积混用高饱和色彩。

### 前端编码前强制自查门禁（AI 自我审查机制，强制执行）

任何涉及前端 UI（HTML、CSS、JS 模板）的方案或编码，AI **必须在思考链与回复中逐项自查并显式声明以下 4 项自检结果**，未通过自查严禁动手写代码：

1. **基座复用核对**：本次改动使用的按钮/输入框/卡片/弹窗/设置行，是否 100% 消费已有基座类与组件（`.btn-primary` / `.btn-secondary` / `.btn-codex-action` / `.app-card` / `.codex-card-group` / `.codex-settings-row` / `CustomSelect`）？是否有任何私有孤立类？
2. **页面结构一致性核对**：若是设置视图，是否严格遵守 `<h2 class="settings-page-title">` + `.codex-card-group` 的三段式统一骨架？（严禁私自插入异形 Hero 或跳过标准标题）
3. **行内样式检查**：JS 模板字符串或 DOM 脚本中是否包含任何 `style="..."` 行内样式？（严禁任何 ad-hoc 行内样式微调，一律靠语义 Class 驱动）
4. **GPU 护栏与动效侵入检查**：窗口隐藏或最小化到托盘时是否受 `body.webbox-anims-paused` 管控？严禁自造不受控的无限循环 CSS/JS 动画。

### 自动化守门员（Doctor 检查与防盲信铁律）
- 项目已集成自动化体检脚本 `scripts/code_doctor.cjs`，可通过 `npm test` 或 `npm run doctor` 一键触发；
- **守门员扫描范围**：CSS Token 覆盖率、裸写色彩检测、模板行内 style 违规、超大单文件 (>500行)、口水复盘注释、Tauri IPC 与 ACL 权限同步率；
- **Doctor 真实能力边界与防盲信铁律（强制铭记）**：Doctor 脚本仅能验证语法规则（死 Token、行内 style、单文件体量、ACL 同步），**绝对无法校验视觉一致性、页面结构统一性与是否重复造轮子**。严禁将“Doctor 体检通过”等同于“UI 合规”，必须严格执行人工白盒视觉结构核对；
- **守门员资产绝对受保护**：`scripts/code_doctor.cjs` 是系统级守门员资产，**严禁 AI 擅自弱化校验规则、删除检查项或蒙混过关**；
- **严禁掩耳盗铃**：遇到体检报错或编译警告时，**必须 100% 从业务代码溯源并根治**，严禁通过修改测试断言或伪造白名单来假装解决问题。

---

## 后端与系统安全规范（Rust & Tauri IPC）

1. **ACL 三件套同步铁律**：新增或修改 `#[tauri::command]` 必须同步更新 `src-tauri/src/lib.rs` 的 `generate_handler!` 与 `src-tauri/permissions/default.toml` 的 `commands.allow` 列表，否则桌面 WebView 会直接拒绝调用。
2. **异步非阻塞铁律**：后端执行外部进程（PowerShell 或可执行文件）及媒体控制（GSMTC）时，严禁在 `async fn` 中直接调用阻塞的 `Command::output()`，必须统一使用 `tokio::task::spawn_blocking` 派发。
3. **宿主命令安全边界**：禁止暴露动态任意代码执行原语，外部系统命令必须由插件在 `manifest.json` 中声明式注册，参数必须结构化校验并通过 stdin / 环境变量传递。
4. **存储路径沙箱隔离**：所有文件读写必须通过 `get_shared_data_path` 进行相对路径防穿越检查，严格限制在 `{config_dir}/shared_data/` 内。
5. **局域网白名单单源查表**：`server.rs` 中的 `LAN_ALLOWED_COMMANDS` 是局域网暴露命令的唯一可信源，严禁在此列表之外放行高危管理命令。

---

## 文档管理（docs/ 命名与维护规则）

**docs/ 目录即状态**：
- `docs/overview.md` = 【系统总览与文档地图】系统原理、全景架构与文档导航总中枢
- `docs/design/` = 现行设计与接口规范（如 `frontend-design-spec.md`、`system-architecture.md`、`plugin-developer-guide.md`）
- `docs/plans/` = 已归档与正在执行的实施计划（如 `code-quality-refactoring-plan.md`）
- `docs/reports/` = 一次性审计/审查/体检全景报告（如 `code-quality-audit-report.md`）
- `docs/notes/` = 事实层（避坑档案，按需查阅）；`docs/notes/enforcement-notes.md` = 强化层（行为规则，每次会话唯一必读）

**文件命名与头部状态行规范**：
- 全小写 kebab-case，禁止驼峰/下划线（如 `code-quality-audit-report.md`）
- 每份 `design/` 与 `plans/` 文档头部必须有状态行：`> 状态：已实现 / 部分实现 / 设计稿 / 已过时 · 最后核对：YYYY-MM-DD`
- 重命名或移动文档必须使用 `git mv` 并同步更新所有跨目录引用链接。

**规则自我更新（强制执行）**：
- 规则与 notes **不是永恒正确的**：当实测结果与规则矛盾时，**以实测为准，当场修正文档**（改 `AGENTS.md` 或 `docs/notes/` 对应条目，注明日期与原因，git 提交），禁止"按旧规则办事"或将错就错。
- 修正文档与遵守旧规则冲突时，**修正优先**，并在回复中说明"规则已更新：……"。

---

## 通用准则

- **默认输出中文**。在与用户的交互中，除非用户明确要求使用其他语言，否则一律使用中文进行回复。
- **禁止使用 emoji**，除非用户主动提出。图标统一使用 SVG 图标代替。
- **代码版本控制（Git 边做边提交）**：涉及代码的修改动手前先确认 Git 状态，每完成一部分修改立即提交一次，边做边提交，确保每步均可单独回滚。
- **问题型提问绝不构成编码授权（强制执行）**：用户问"怎么优化/怎么改/怎么处理/你觉得应该怎么做/解决方案是什么"等方案型问题——即使此前已有落地授权，**授权不可跨问题延续**，新问题必须重新输出方案并等待明确授权词（"开始/开始编码/动手吧/实施/改吧"等）后才可动代码；**动手前最后一条用户消息必须含授权词**，没有就只给方案。
- **前端资源热更新**：`src/` 下的 HTML/CSS/JS 修改在 `npm run tauri dev` 模式下热更新即时生效，无需重新执行 `cargo build`。
- **零警告门禁**：`cargo check` / `cargo build` 不允许产生任何 warning（存量已全部清零）。新增代码产生的警告必须在当下立即清理。
- **验证与测试纪律（安全隔离）**：自动化测试若涉及写操作，必须在独立临时路径进行或先备份受影响的数据文件；测试结束后必须核对数据未被污染。
- **防臆测与提问优先门禁（强制执行）**：严禁凭空臆测、举例引导或替用户做决定。凡是需求中存在模糊、未显式指定的区域，第一时间提出澄清问题，等待用户确认。
- **禁止口头承诺与表演性表态（强制执行，绝不空谈）**：严禁在回复中使用“我保证”、“我以后一定”、“彻底敲醒了我”、“绝不再犯”等情绪化、无实质效力的口头承诺与反思套话。发现问题或踩坑时，**唯一允许的闭环动作是且仅是：修改规则文档（AGENTS.md / docs/notes/）、加固自动化测试/校验脚本、或者给出客观准确的根因分析与可落地的实施方案**。回复保持冷峻、客观、陈述事实与方案，绝不做任何口头保证。
