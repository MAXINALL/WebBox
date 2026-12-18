# WebBox 全量白盒审计与系统性整改计划

> 状态：已完成 · 最后核对：2026-12-18

本文档用于持久化追踪全栈审计后的三阶段系统性整改任务，确保在多轮迭代与上下文切换中不遗漏任何一项修复与验收标准。

---

## 阶段 1：安全止血 + Rust 后端契约与持久化加固

- [x] **局域网隔离与白名单收敛**（`src-tauri/src/server.rs`）：默认仅绑定 `127.0.0.1`，仅当开启 `lan_shared` 时重启并绑定 `0.0.0.0`；移除 `get_shared_data_base_path`；剥离局域网 `list_plugins` 的 `_dir` 物理路径；阻断局域网读取/列举 `_` 系统保留文件；`write_shared_data` 成功后发射 `webbox://dashboard-updated`。
- [x] **共享存储沙箱加固**（`src-tauri/src/commands/shared_fs.rs`）：拒绝 `""`、`"."`、`.`/`..`/根路径分量与符号链接越狱；改为单文件 10MB 上限 + 唯一临时文件原子替换；非 `main` 窗口禁止写/删 `_` 系统保留文件；补充单元测试。
- [x] **窗口 Capability 与权限拆分**（`src-tauri/permissions/default.toml`、`src-tauri/capabilities/default.json`、`src-tauri/capabilities/app-window.json`）：移除死命令 `get_thumbnail`；`default.json` 收窄为 `windows: ["main"]`；新建 `app-window.json` 仅授予 `app_win_*` 最小安全业务命令集 `allow-app-window-commands`。
- [x] **统一应用 ID 校验与原子配置落盘**（`src-tauri/src/config.rs`、`src-tauri/src/thumbnail.rs`）：删除死文件 `thumbnail.rs`；新增 `validate_app_id(id)`；`save_config` 增加 `CONFIG_FILE_LOCK` 与唯一 `.tmp` 文件原子替换；启动加载失败时不静默覆写磁盘配置。
- [x] **应用管理与入口检测修复**（`src-tauri/src/commands/app_config.rs`）：全部按 `id` 拼路径入口调用 `validate_app_id`；`update_app` 先校验存在与防自删，再经临时目录原子替换；`add_app` 校验单文件 `.html/.htm` 且落盘失败回滚目录；`reorder_apps` 去重；`detect_entry` 异步化 + 大小写不敏感；`get_app_icon` 限制最多读 16KB。
- [x] **Web 服务、桥接与主窗口生命周期修复**（`src-tauri/src/commands/web_server.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/server.rs`）：
  - 删除死命令 `get_thumbnail` 与死路由 `/_webbox_lan_bridge.js`；
  - `server.rs` 仅对真实 HTML 请求注入桥接脚本（大小写不敏感查找 `</head>`），异步路径走 `spawn_blocking`，日志接入 `logger`，`get_local_ip` 增加本机私有网段网卡兜底；
  - `launch_app_by_name` 对 Base64 `_webbox_params` 做 URL 百分号编码（防 `+` 变空格）；删除 `port == 0` 重复死分支；关窗发射 `webbox://running-changed`；`export_app` 改 `-LiteralPath`；`clear_app_cache` 校验 `id` 与关窗状态；
  - `lib.rs` 修复 `--open-app` 下主窗口按需创建与仅全应用窗关闭才退出；清理 `_install_tmp`/`_update_tmp`；Cron 读盘迁入 `spawn_blocking` 并并发触发通知。
- [x] **备份还原与 Cron 修复**（`src-tauri/src/commands/backup.rs`、`src-tauri/src/commands/cron.rs`）：
  - `backup.rs` 校验 `validate_app_id`；`calculate_path_size` 跳过符号链接防递归爆栈；毫秒级时间戳防同秒碰撞；不静默吞掉整块复制失败；`restore_backup` 消除 async 同步 IO、清除全扩展名缩略图、二阶段失败回滚；
  - `cron.rs` 修复非法范围静默退化为全匹配，支持 `start/step` 与周日 `7 -> 0` 归一化，补充单元测试。
- [x] **插件安装与宿主命令安全加固**（`src-tauri/src/commands/plugin.rs`、`src-tauri/src/commands/plugin_host.rs`）：
  - `plugin.rs` 改 `-LiteralPath`，以校验后的 `manifest.name` 为最终目录名，备份旧插件原子替换；`list_plugins`/`get_plugin_script` 异步化；`open_plugins_folder` 改用 `tauri_plugin_opener`；
  - `plugin_host.rs` 复用 `validate_plugin_name` 修复 `"."`；文件 IO 迁入 `spawn_blocking`；输出限 2MB；独立线程写 stdin 防死锁；Windows 超时 `taskkill /F /T /PID`；拒绝未知 schema type 与数值等价比较。
- [x] **系统能力与类型声明对齐**（`src-tauri/src/commands/system_utils.rs`、`src-tauri/src/lan_bridge.js`、`webbox.d.ts`）：
  - `volume_up/down` 不强求活跃媒体会话；窗口控制边界校验；`thumbnail_base64` 4MB 上限；`run_powershell_script` 加 `-NonInteractive`；`get_initialization_script` 补 `canonicalize` 防穿越；
  - `lan_bridge.js` 修复 `<head>` 阶段 `document.body === null` 竞态与假 `app.launch`，对齐 URL Base64 解码；
  - `webbox.d.ts` 移除未实现的 `WebBox.bus`，修正 `repeatMode` 注释（`1=单曲/2=列表`）。

---

## 阶段 2：彻底纯壳子化（小组件 100% 交还插件）

- [x] **清除壳子内置小组件与硬编码**：删除 `src/components/NativeWidgets.tsx`、`src/components/PluginCardWidget.tsx` 及对应壳子专用 CSS。
- [x] **新建 Shadow DOM 通用插件挂载器**（`src/components/PluginWidgetHost.tsx`）：支持插件 `card-preview` 槽位返回 `mount(root, ctx)` 或 `{ type: 'html', html, css }`，同时兼容 `getPreviews` 与 `getPreview`，继承壳子深浅主题 CSS 变量并带卸载清理。
- [x] **净化 `useDashboardPlugins.ts`**：移除硬编码 `'music-widgets'` / `'clock-widgets'` 与名称正则劫持，移除死事件 `'shared-data-updated'`，为插件槽位补充 `appId` 优先/兼容 `appName` 匹配，并通过 `webbox:widget-refresh` + `ctx.onRefresh` 就地刷新免重建闪烁。
- [x] **净化 `Icons.tsx` 与封堵 SVG XSS**：移除 7 条中文业务词正则（未配图标/封面的应用统一渲染通用默认应用图标），对插件返回的 `<svg>` 进行严格白名单/节点清洗（剔除 `<script>`、`on*` 事件与 `javascript:`）。
- [x] **三个小组件插件 100% 自绘迁移**：更新数据目录 `clock-widgets`、`music-widgets`、`studyloop-widget`（同步仓内 `plugins/clock-widgets/index.js`），全部通过 `card-preview` 自主渲染界面与交互，以后调整任意小组件外观永久免重装壳子。

---

## 阶段 3：前端缺陷全量修复、去耦合、真守门员、裁剪库与双代理验收

- [x] **修通前端 IPC 与类型契约**（`src/ipc.ts`、`src/types.ts`）：修复 `launchAppByName` 传 `{ appName }`、`backupApp` 返回 `Promise<void>`、非 Tauri 写操作显式抛错拒绝假成功；`MediaInfo.appName` 对齐后端；清理死字段。
- [x] **前端高耦合与 Bug 清零**：
  - `App.tsx` & `useAppLibrary.ts` & `WorkspaceHeader.tsx`：顶栏改通用 `actions?: ReactNode` 插槽消除 `plugins`/`diagnostics` 写死耦合，拆分 `useAppLibrary.ts`；监听 `webbox://running-changed` 实时更新运行态；`lan_url` 为空时不展示 `127.0.0.1` 误导地址；`alwaysOnTop` 失败回滚；`refreshData` 防并发竞态；抽离重复拉取与错误提示。
  - `AppModals.tsx`：保留应用全部 `tags`（不截断为 `tags[0]`）；移除硬编码 `例如：刷题`；`export`/`shortcut` 加 `busy` 保护；`LanShareDialog` 清理定时器。
  - `SettingsGeneralTabs.tsx`：删除分类同步清理所有应用关联标签；拦截 `'全部'`/`'未分类'` 保留名；修复 Enter+Blur 双提交；移除 `glassSync` 定时器空 `<span>` hack。
  - `SettingsPluginsTab.tsx`：消除关闭再开启启动插件重复执行，增加动态脚本加载异常捕获与状态回滚；`loadPlugins` 捕获错误；输入设置防抖落盘且不触发全站封面重拉。
  - `SettingsStorageTab.tsx` & `BackupSnapshotList.tsx`：补齐 `try/catch`；恢复备份失败时不关闭弹窗；修复 `0 B` 备份色条溢出；提取公共备份列表组件消除与 `AppModals.tsx` 重复代码；取消 `loadStorage` 竞态。
  - `SettingsDiagnosticsTabs.tsx`：版本号从 Tauri `getVersion()` 动态读取；空日志复制提示；清理 `actionsRef` 耦合；补齐 `openLogsFolder` / `openConfigFolder` 错误处理。
  - `Sidebar.tsx`：消除重复标题表与首屏误播动画，修复推荐/插件项 key 碰撞。
  - `useAppImporter.ts`：拖入 `.zip` 安装后自动刷新并加载插件列表；非插件页拒绝把非网页文件误当应用导入；移除硬编码窗口标签 `app_win_`；冲突弹窗改为队列。
  - `useFlipGrid.ts` & `usePointerDragSort.ts` & `AppGrid.tsx` & `CardContextMenu.tsx`：先 cancel 旧 WAAPI 动画再测 `getBoundingClientRect()`；按 `pinned` 分组防止置顶与非置顶越界混排回弹；修复右键菜单关闭退场时的内容瞬间抽离跳变。
- [x] **升级守门员 `scripts/code_doctor.cjs`**：违规（死 Token、未定义 Token、裸写色值、内联 style/setProperty、超大文件、ACL 失配、`ipc.ts` <-> Rust 命令失配）时 `process.exitCode = 1`；消除中文注释锚点依赖与正则盲区；`npm test` 集成 `tsc --noEmit` 校验。
- [x] **裁剪 `src/components/liquid-glass/`**：移除未被引用的 20 个多余组件文件并精简 `index.ts`，配合 `vite.config.js` 分块消除单 bundle > 500KB 警告。
- [x] **文档同步**：更新 `AGENTS.md` 与 `docs/`（对齐实际架构、消除旧类名描述与全部本地路径 `file:///` 链接）。
- [x] **全量测试与双子代理复审验收**：
  - 通过 `cargo check` / `cargo test`、`npm test`、`npx tsc --noEmit`、`npm run build`；
  - 经 R1~R4 四轮双子代理独立全量白盒复审，最终均确认 `PASSED_ZERO_ISSUES`；
  - 全部勾选完成、打包安装更新本机 `D:\Program\网页盒子\` 并推送 GitHub。
