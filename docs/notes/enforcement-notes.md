# 强化层：行为规则（每次会话唯一必读）

> 状态：2026-08-22 建立 · 最后核对：2026-12-18
> 定位：**本文件是每次会话唯一必读**的行为规则（"下一次怎么做"）。事实/根因/证据一律不在此处，按"来源"引用查事实层文档（按需，默认不读）。

---

## 一、前端纯壳、样式与 Token 规范（来源：docs/design/frontend-design-spec.md）

1. **主壳与插件边界**：主壳只负责卡片网格、应用生命周期与通用 `PluginWidgetHost`（Shadow DOM 隔离）宿主渲染，严禁在壳内硬编码任何特定业务小组件 UI 或名称正则。
2. **禁止内联样式与裸写色彩**：所有颜色必须来自 `:root` 与 `[data-theme='dark']` 中的 Design Token（`var(--...)`），严禁在 JSX/TS/HTML 中写入 `style="..."`、`style={{...}}` 或直接设置 `element.style.<prop>`（仅运行时坐标 `--drag-*` / `--ctx-*` 可用 `style.setProperty` 写入）。
3. **动态状态统一走 Class / data-* 属性**：显隐、展开、关闭退场与布局变化通过语义 Class 或 `data-*` 属性驱动。
4. **GPU 护栏规范**：窗口隐藏或最小化到托盘时通过 `body.webbox-anims-paused` 挂起 CSS 动画与 FLIP/轮询，插件 `mount(root, ctx)` 必须尊重 `ctx.isPaused()` 并在返回清理函数中释放定时器。
5. **设置视图与顶栏统一骨架**：设置页 4 个分组遵循 `.settings-section-title` + `.settings-surface` + `.settings-row`；顶栏操作条通过 `WorkspaceHeader` 的通用 `actions` 插槽传入。
6. **Doctor 盲区防范**：`npm test`（`code_doctor.cjs && npx tsc --noEmit`）仅做静态与契约校验，不能替代人工白盒视觉一致性和并发竞态审查。

## 二、Rust 后端与 IPC 命令规范（来源：docs/notes/development-pitfalls.md）

1. **ACL 与窗口 Capability 同步铁律**：新增或修改 `#[tauri::command]` 必须同步更新 `src-tauri/src/lib.rs` 的 `generate_handler!` 与 `src-tauri/permissions/default.toml` 的 `allow-all-commands`；涉及子应用窗口的命令需核对 `allow-app-window-commands`。
2. **异步非阻塞铁律**：后端执行外部进程（PowerShell 或可执行文件）、媒体控制（GSMTC）或递归磁盘遍历时，严禁在 `async fn` 中直接调用阻塞 IO 或 `Command::output()`，必须统一使用 `tokio::task::spawn_blocking` 派发。
3. **宿主命令安全边界**：禁止暴露任意代码执行原语，外部系统命令必须由插件在 `manifest.json` 中声明式注册，参数必须结构化校验并通过 stdin / 环境变量传递。
4. **原子持久化与 ID 校验**：所有按 `app.id` 拼路径或修改 `apps.json` 的操作必须先通过 `validate_app_id`，配置文件通过全局互斥锁 + 唯一临时文件原子替换写入。

## 三、局域网服务与文件安全规范（来源：docs/design/system-architecture.md）

1. **存储路径沙箱隔离与 `_` 系统文件门禁**：所有文件读写必须通过 `get_shared_data_path` 执行分量与符号链接防穿越检查，严格限制在 `{config_dir}/shared_data/` 内；`_` 前缀系统保留文件仅允许主窗口（`"main"`）访问，子应用窗口与局域网端全面拦截读/写/删/探测并过滤列举。
2. **默认本地绑定与局域网白名单**：应用 HTTP 服务默认仅绑定 `127.0.0.1`，仅在显式开启 `lan_shared` 时重启并绑定 `0.0.0.0`；`server.rs` 中的 `LAN_ALLOWED_COMMANDS` 是局域网暴露命令的唯一可信源，且 `/api/invoke` 在 `lan_shared == false` 时一律拒绝。

## 四、系统日志与错误监控规范（来源：src-tauri/src/logger.rs）

1. **统一日志出口**：后端日志统一经 `logger::log_message` 写入，前端异常可通过 `api.logClientMessage` 上报，关键交互失败必须向用户展示非阻塞 `toast.error`。
2. **日志文件 5MB 轮转与线程锁**：Rust 后端写入日志必须持有 `LOG_WRITE_LOCK` 互斥锁，并在文件超过 5MB 时自动滚动为 `webbox.prev.log`。

## 五、规则归属原则（防膨胀）

- 进 **AGENTS.md**（自动注入）：跨主题通用、违反代价高、必须常驻的底线（授权、防臆测、零警告、验证纪律）。
- 进 **本文件**（强化层，每次必读）：主题相关、细节多、可一句话表达的规则（纯壳约束/进程/数据安全/样式规范/日志规范）。
- 进 **docs/notes/**（事实层，按需查）：发生了什么、为什么（根因、证据、排除过程）。
- 禁止双份维护：同一规则只在一处存在，他处只做引用。
