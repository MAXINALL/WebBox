# WebBox 系统概览与技术全景 (Overview & Doc Map)

> 状态：已实现 · 最后核对：2026-12-18

网页盒子 (WebBox) 是一款基于 **Tauri v2 + Rust + React 19** 构建的本地网页应用（Web App）管理与插件扩展桌面平台。它不仅能让 HTML 单页面或本地 Web 目录以独立桌面窗口的方式高效运行，还通过双通道 API Bridge 与 Shadow DOM 插件插槽，让应用主壳与可扩展桌面小组件完全解耦。

---

## 1. 核心工作原理与技术架构

```mermaid
flowchart TD
    subgraph ClientLayer [客户端展现层]
        SHELL[Tauri 主壳: React 19 + Shadow DOM 插件宿主]
        WV[Tauri 子应用 WebView 窗口 app_win_*]
        LAN[局域网移动端 / 浏览器]
    end

    subgraph BridgeLayer [API Bridge 适配层]
        TAURI_IPC[进程内 IPC 通信: __TAURI_INTERNALS__.invoke]
        HTTP_BRIDGE[HTTP API 降级: fetch /api/invoke]
    end

    subgraph BackendCore [Rust 后端微服务核心]
        AXUM[Axum 静态微服务托管 默认 127.0.0.1 / 共享时 0.0.0.0]
        PLUGIN_HOST[插件宿主执行器 plugin_host.rs]
        SHARED_FS[沙箱共享存储 shared_fs.rs]
        CRON[后台定时调度器 cron.rs]
        MEDIA[Windows GSMTC 媒体控制器]
    end

    SHELL --> TAURI_IPC
    WV --> TAURI_IPC
    LAN --> HTTP_BRIDGE
    TAURI_IPC --> BackendCore
    HTTP_BRIDGE --> AXUM
    AXUM --> BackendCore
```

### A. 纯壳主程序与 Shadow DOM 插件插槽
*   **纯壳桌面网格**：主程序（`src/App.tsx` + `src/hooks/useAppLibrary.ts` + `src/components/AppGrid.tsx`）仅管理通用应用元信息、窗口与服务生命周期、拖拽排序和通用容器。
*   **Shadow DOM 隔离挂载**：`PluginWidgetHost.tsx` 通过 Shadow DOM 为插件的 `card-preview` 槽位提供独立样式与 DOM 作用域，注入宿主主题变量、应用元数据及 `isPaused()` 省电回调，使所有小组件的界面与交互 100% 归属数据目录插件自身。

### B. 窗口 Capability 分级与最小权限
*   **主窗口（`main`）**：通过 `src-tauri/capabilities/default.json` 授予完整 `allow-all-commands` 权限集，负责应用增删改、目录选取、插件安装与全局配置。
*   **子应用窗口（`app_win_*`）**：通过 `src-tauri/capabilities/app-window.json` 仅授予 `allow-app-window-commands` 运行时最小安全子集（共享文件非系统区读写、通知、媒体控制、自身窗口控制与声明式宿主命令）。

### C. 双通道 WebView 注入与本地微服务隔离
*   **本地隔离绑定**：每个应用启动时在独立回环端口托管静态文件，默认绑定 `127.0.0.1`；仅在显式启用局域网共享（`lan_shared == true`）时切换绑定 `0.0.0.0` 并开启白名单 `LAN_ALLOWED_COMMANDS`。
*   **双通道同构注入**：桌面子窗口通过 `initialization_script` 走进程内 IPC；局域网 HTML 响应在 `</head>` 前自动注入内联 Bridge 降级为 `fetch('/api/invoke')`。

### D. 沙箱存储、原子落盘与异步 Cron
*   **路径沙箱与系统文件保护**：`shared_fs.rs` 校检路径分量、拒绝符号链接逃逸，限制单文件 10MB 并采用唯一临时文件原子替换；`_` 前缀系统配置（如 `_disabled_plugins.json`、`_schedules.json`）仅允许主窗口写入，局域网端一律禁止读写与列举。
*   **原子配置与备份回滚**：`apps.json` 与备份还原使用进程内锁及唯一临时目录/文件原子替换，避免半写入损坏。
*   **后台 Cron 与 GPU 护栏**：`cron.rs` 定时解析 `_schedules.json` 并发起系统通知；主窗口隐藏进托盘时向 WebView 注入 `body.webbox-anims-paused` 挂起 CSS/JS 动画与轮询。

---

## 2. 细分技术文档全景地图 (Documentation Map)

```text
docs/
├── overview.md                              # 【本文件】系统架构总览与文档全景地图
├── design/                                  # 设计体系与接口规范
│   ├── system-architecture.md               # 底层架构、网络隔离与双通道注入深度解析
│   ├── frontend-design-spec.md              # 前端设计规范、控件层次与 Shadow DOM 插件宿主规范
│   └── plugin-developer-guide.md            # 插件开发手册、API 参考与受控宿主命令
├── notes/                                   # 规则与事实层档案
│   ├── enforcement-notes.md                 # 【强化层】每次会话唯一必读的行为规则
│   └── development-pitfalls.md              # 【事实层】历史真实踩坑案例与事故排查档案
├── plans/                                   # 规划与治理方案
│   ├── code-quality-refactoring-plan.md     # 早期前端重构治理归档计划
│   └── full-audit-remediation-plan.md       # 全量白盒审计与三阶段系统性整改计划
└── reports/                                 # 质量与安全审计报告
    └── code-quality-audit-report.md         # 初始全栈代码质量与安全审计基线报告
```

### 文档快速跳转指引
*   **开发新插件或调用系统 API**：阅读 [插件与 API 开发指南](design/plugin-developer-guide.md) 与 [webbox.d.ts](../webbox.d.ts)。
*   **修改前端界面或组件**：阅读 [前端设计规范](design/frontend-design-spec.md)。
*   **开发/调试前置门禁**：阅读 [强化层行为规则](notes/enforcement-notes.md)。
*   **排查疑难杂症与历史坑点**：查阅 [开发避坑档案](notes/development-pitfalls.md)。
*   **查看三阶段审计整改追踪**：查阅 [全量审计整改计划](plans/full-audit-remediation-plan.md)。
