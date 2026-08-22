# 强化层：行为规则（每次会话唯一必读）

> 状态：2026-08-22 建立 · 最后核对：2026-08-22
> 定位：**本文件是每次会话唯一必读**的行为规则（"下一次怎么做"）。事实/根因/证据一律不在此处，按"来源"引用查事实层文档（按需，默认不读）。
> 验证状态：✅ 本会话实测 · 📝 来源早期会话（未复验，执行前需谨慎）

---

## 一、前端样式与 Token 规范（来源：docs/design/frontend-design-spec.md）

1. **绝对禁止内联样式与 Ad-hoc 硬编码**：所有颜色、间距、字体必须使用 `:root` 中声明的 Design Token（`var(--...)`），严禁在 JS 模板字符串或 DOM 操作中拼接 `style="..."` 或设置 `element.style.*`。 ✅
2. **状态与动态显示统一走 Class**：显隐与布局变化必须通过 `element.classList.toggle('active')` 或 `.is-hidden` 驱动，样式规则声明在全局/组件级 CSS 中。 ✅
3. **GPU 护栏规范**：窗口隐藏或最小化到托盘时必须通过 `body.webbox-anims-paused` 挂起所有 CSS/JS 动画渲染，防止后台空转。 ✅
4. **设置视图三段式统一骨架**：所有设置 Tab 必须遵循 `<h2 class="settings-page-title">` + `.codex-card-group` + `.codex-settings-row` 结构，严禁为单页面自造私有 Hero 卡片或私有类名。 ✅
5. **Doctor 盲区防范**：Doctor 仅做语法静态扫描，绝不能替代人工对设计一致性与基座复用的白盒审查。 ✅

## 二、Rust 后端与 IPC 命令规范（来源：docs/notes/development-pitfalls.md）

1. **ACL 三件套同步铁律**：新增或修改 `#[tauri::command]` 必须同步更新 `src-tauri/src/lib.rs` 的 `generate_handler!` 与 `src-tauri/permissions/default.toml` 的 `commands.allow` 列表，否则桌面 WebView 会直接拒绝调用。 ✅
2. **异步非阻塞铁律**：后端执行外部进程（PowerShell 或可执行文件）及媒体控制（GSMTC）时，严禁在 `async fn` 中直接调用阻塞的 `Command::output()`，必须统一使用 `tokio::task::spawn_blocking` 派发。 ✅
3. **宿主命令安全边界**：禁止暴露任意代码执行的原语，外部系统命令必须由插件在 `manifest.json` 中声明式注册，参数必须结构化校验并通过 stdin / 环境变量传递。 ✅

## 三、局域网服务与文件安全规范（来源：docs/design/system-architecture.md）

1. **存储路径沙箱隔离**：所有文件读写必须通过 `get_shared_data_path` 进行相对路径防穿越检查，严格限制在 `{config_dir}/shared_data/` 内。 ✅
2. **局域网白名单单源查表**：`server.rs` 中的 `LAN_ALLOWED_COMMANDS` 是局域网暴露命令的唯一可信源，严禁在此列表之外放行高危管理命令。 ✅

## 四、系统日志与错误监控规范（来源：src/utils/logger.js & src-tauri/src/logger.rs）

1. **统一日志出口**：前端所有调试与异常记录统一走 `log.debug/info/warn/error`，由 `logger.js` 异步打入本地 `{config_dir}/logs/webbox.log` 文件，禁止私自遗留裸 `console.log`。 ✅
2. **全局未捕获异常监控**：`main.js` 启动时必须初始化 `initLogger()`，确保 `window.onerror` 与 `unhandledrejection` 能够自动捕获并向用户展示非阻塞 Toast 提示。 ✅
3. **日志文件 5MB 轮转与线程锁**：Rust 后端写入日志必须持有 `LOG_WRITE_LOCK` 互斥锁，并在文件超过 5MB 时自动滚动为 `webbox.prev.log`，防止磁盘无限增长。 ✅

## 五、规则归属原则（防膨胀）

- 进 **AGENTS.md**（自动注入）：跨主题通用、违反代价高、必须常驻的底线（授权、防臆测、零警告、验证纪律）。
- 进 **本文件**（强化层，每次必读）：主题相关、细节多、可一句话表达的规则（启动/进程/数据安全/样式规范/日志规范）。
- 进 **docs/notes/**（事实层，按需查）：发生了什么、为什么（根因、证据、排除过程）。
- 禁止双份维护：同一规则只在一处存在，他处只做引用。
