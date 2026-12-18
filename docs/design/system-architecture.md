# WebBox 系统概览与技术架构 (System Architecture)

> 状态：已实现 · 最后核对：2026-12-18

网页盒子 (WebBox) 是一款基于 Tauri v2 + Rust + React 19 构建的本地网页应用（Web App）管理与插件扩展桌面平台。本文件说明系统分层、网络与窗口隔离边界以及核心运行机制。

---

## 1. 核心工作原理与技术架构

### A. 纯壳前端与 Shadow DOM 插件宿主
*   **主壳零业务硬编码**：前端（`src/App.tsx`、`src/hooks/useAppLibrary.ts`、`src/components/AppGrid.tsx`）仅管理应用配置、运行状态与网格交互；所有小组件 UI、样式与定时刷新由插件通过 `card-preview` 槽位挂载至 `PluginWidgetHost.tsx` 的 Shadow DOM 容器自绘。
*   **窗口 Capability 隔离**：`src-tauri/capabilities/default.json` 仅授予主窗口 `"main"` 完整命令集；子应用窗口（`app_win_*`）绑定 `src-tauri/capabilities/app-window.json` 与 `allow-app-window-commands`，隔离管理型命令。

### B. 双通道 WebView 注入与 API Bridge 机制
*   **软件内运行 (Tauri WebView)**：在 WebView 加载页面前通过 `initialization_script` 注入 Bridge，底层通过进程内 IPC（`__TAURI_INTERNALS__.invoke`）通信。
*   **局域网浏览器运行**：启用局域网分享时，Axum 服务向真实 HTML 响应的 `</head>`（大小写不敏感匹配，上限 5MB）前注入内联 Bridge（`lan_bridge.js`），将 API 调用转为 `fetch('/api/invoke')` 并受 `LAN_ALLOWED_COMMANDS` 白名单约束。

### C. 多微服务托管与网络隔离
*   每个应用启动时在独立端口运行 Axum 静态文件服务（`server.rs`），提供独立的浏览器 Origin 隔离。
*   服务默认仅绑定 `127.0.0.1`；仅当应用显式开启 `lan_shared` 时才切换绑定 `0.0.0.0` 并响应 `/api/invoke`。

### D. 插件沙箱与受控宿主命令
*   运行时将已启用插件用立即执行函数封装注入 `createPluginSandbox(window.WebBox, name)`，限定各插件的 `pluginName` 与槽位归属。
*   声明 `hostCommands` 的插件由 `plugin_host.rs` 在 `spawn_blocking` 中异步执行受控子进程，校验参数 Schema 并限制输出体积与超时进程树回收。

### E. 路径防越权共享存储与原子落盘
*   `shared_fs.rs` 对所有传入路径做 `.` / `..` / 根路径分量与符号链接解析校验，限制写入范围在 `{config_dir}/shared_data/`；`_` 前缀系统保留文件拒绝非主窗口写入与局域网访问。
*   配置落盘（`config.rs`）与备份还原（`backup.rs`）均采用互斥锁与临时文件/目录原子替换。

### F. 异步 Cron 调度器与 GPU 护栏
*   `cron.rs` 在异步轮询中读取 `_schedules.json` 并按 Cron 表达式触发系统通知；
*   主窗口隐藏时通过 `webbox-anims-paused` 挂起前端动画与组件轮询，恢复可见时自动解除。

---

## 2. 开发者文档导览 (Developer Document Map)

*   **插件与底层 API 开发手册**：[插件与 API 开发指南](plugin-developer-guide.md)
*   **前端界面设计规范**：[前端设计规范](frontend-design-spec.md)
*   **避坑与事实层档案**：[开发避坑档案](../notes/development-pitfalls.md)
*   **强化层行为规则**：[强化层行为规则](../notes/enforcement-notes.md)
*   **全量整改追踪计划**：[全量审计整改计划](../plans/full-audit-remediation-plan.md)
*   **代码质量与审计基线报告**：[代码质量审计报告](../reports/code-quality-audit-report.md)
