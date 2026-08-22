# WebBox 全栈代码质量重构与规范化治理实施计划

> 状态：已实现 · 最后核对：2026-08-22
> 关联报告：[docs/reports/code-quality-audit-report.md](file:///d:/Temp/Demo/WebAppBox/docs/reports/code-quality-audit-report.md)  
> 治理原则：**渐进式重构、零外部重依赖引入、功能 100% 保持、每步均可单独验证**  
> 实施周期建议：分为 4 个独立阶段（Phase 1 ~ Phase 4）

---

## 目录
1. [重构总体架构与目标目录规划](#1-重构总体架构与目标目录规划)
2. [Phase 1: 零破坏性快速治理（死代码、ACL 对齐与注释清洗）](#phase-1-零破坏性快速治理)
3. [Phase 2: 样式系统收敛与去内联化（Token 清理与内联 Style 消除）](#phase-2-样式系统收敛与去内联化)
4. [Phase 3: 前端巨石解耦与领域模块化拆分](#phase-3-前端巨石解耦与领域模块化拆分)
5. [Phase 4: 安全边界加固与自动化门禁验证](#phase-4-安全边界加固与自动化门禁验证)
6. [质量验证与验收标准清单](#6-质量验证与验收标准清单)

---

## 1. 重构总体架构与目标目录规划

### 1.1 前端目标工程结构
```text
src/
├── index.html                           # 页面主体结构（精简干净）
├── main.js                              # 应用总入口与生命周期装配（<150行）
├── ipc.js                               # Tauri IPC API 强类型封装
├── utils/
│   ├── event-bus.js                     # 轻量发布订阅事件总线（彻底淘汰 window 挂载）
│   ├── dom.js                           # DOM 操作与安全转义辅助函数
│   └── icons.js                         # SVG 图标加载与 Feather 解析
├── components/                          # 通用原子 UI 控件
│   ├── custom-select.js                 # 自定义下拉选择组件
│   └── modal.js                         # 紧凑型弹窗驱动引擎
├── features/                            # 独立业务领域模块
│   ├── cards/
│   │   ├── card-render.js               # 应用卡片 DOM 拼装与莫兰迪渐变
│   │   ├── card-menu.js                 # 三点菜单与“显示为”级联
│   │   └── drag-sort.js                 # 卡片拖拽手势与持久化排序
│   ├── media/
│   │   └── media-widget.js              # GSMTC 媒体控制小组件与进度条
│   ├── plugins/
│   │   ├── plugin-manager.js            # 插件启用/禁用/安装
│   │   └── dynamic-form.js              # 插件设置动态表单生成器
│   └── settings/
│       ├── global-settings.js           # 全局配置面板逻辑
│       └── storage-manager.js           # 存储统计、备份与版本恢复
└── styles/                              # 模块化分层样式系统
    ├── index.css                        # 样式汇总入口
    ├── tokens.css                       # Design Tokens 变量定义
    ├── base.css                         # 重置、字体栈、窗口标题栏
    ├── components/                      # 原子控件样式（select, modal, button）
    └── features/                        # 业务模块专属样式（cards, media, plugins, settings）
```

---

## 2. Phase 1: 零破坏性快速治理

### 目标
解决不需要改动核心业务流程的明显缺陷，包括权限配置遗漏、死 Token 与口水注释。

### 详细实施步骤

#### 步骤 1.1：Tauri ACL 权限列表补齐
- **修改文件**：[src-tauri/permissions/default.toml](file:///d:/Temp/Demo/WebAppBox/src-tauri/permissions/default.toml)
- **改动说明**：在 `commands.allow` 数组末尾追加 `"notify_dashboard_updated"`，确保桌面 WebView 调用该命令时 100% 通过 ACL 校验。
- **校验方式**：运行 `node scripts/code_doctor.cjs`，确认 `generate_handler 与 default.toml 权限配置 100% 同步`。

#### 步骤 1.2：清除未引用的 7 个死 CSS Token
- **修改文件**：[src/styles.css](file:///d:/Temp/Demo/WebAppBox/src/styles.css)
- **改动说明**：从 `:root` 中移除未被引用的 7 个变量：
  - `--bg-active`
  - `--bg-overlay`
  - `--text-inverse`
  - `--font-size-sm`
  - `--font-size-lg`
  - `--font-size-xl`
  - `--duration-slow`
- **校验方式**：`code_doctor.cjs` 扫描显示“未被任何地方使用的死 Token: 0 个”。

#### 步骤 1.3：清洗生产代码中的情绪化/事故复盘口水注释
- **涉及文件**：`src/styles.css` (第 32, 39, 43, 2738 行), `src/main.js` (第 17 行)
- **改动说明**：将“曾因缺失导致...”、“彻底消除 84px 叠加死白天坑”、“隐蔽找补逻辑”等复盘日志型注释，替换为标准的 JSDoc 规范技术注释。
- **校验方式**：`code_doctor.cjs` 扫描“口水词注释: 0 处”。

---

## 3. Phase 2: 样式系统收敛与去内联化

### 目标
彻底根治硬编码颜色与 JS 内联 `style="..."` 拼接，建立严格由 Design Tokens 驱动的样式规范。

### 详细实施步骤

#### 步骤 2.1：颜色硬编码统一收敛至 Tokens
- **修改文件**：`src/styles.css`
- **改动说明**：
  - 将分散在样式表中的 21 处 Hex 颜色与 68 处 RGBA 颜色提取为语义化变量：
    - `rgba(255, 255, 255, 0.45)` → `--bg-glass-subtle`
    - `rgba(0, 0, 0, 0.05)` → `--border-ultra-light`
    - `#10B981` 统一收敛至 `--status-running`
- **校验方式**：CSS 内除 `:root` 变量定义区外，无任何裸写 Hex/RGBA 颜色。

#### 步骤 2.2：清除 JS 模板字符串中的 15 处内联 `style="..."`
- **涉及文件**：`src/main.js`, `src/apps.js`
- **改动说明**：
  - 例如将 `src/apps.js` 中的小组件模板内联：
    ```javascript
    // 改造前 (违规内联)
    html: `<div style="width: 100%; height: 100%; display: flex; align-items: center; padding: 12px; background: rgba(255,255,255,0.45); ...">`
    
    // 改造后 (语义化 CSS Class)
    html: `<div class="card-widget-preview-box">`
    ```
  - 在 CSS 中声明 `.card-widget-preview-box` 专用样式类。
- **校验方式**：`code_doctor.cjs` 扫描显示“模板字符串中内联 style 违规数: 0”。

#### 步骤 2.3：将 DOM 直接设置 `element.style.*` 改为 Class 状态驱动
- **涉及文件**：`src/main.js`, `src/apps.js`
- **改动说明**：
  - 将 `el.style.display = 'none'` 改为 `el.classList.add('is-hidden')` 或 `el.classList.toggle('active')`；
  - 动态计算的尺寸/坐标（如下拉菜单定位）保留在通用 helper 中，其余视觉呈现全部移至 CSS。

---

## 4. Phase 3: 前端巨石解耦与领域模块化拆分

### 目标
拆解 `main.js` (1790 行) 和 `apps.js` (1051 行)，消灭所有 `window.*` 全局穿透污染，建立清晰的 ES 模块依赖图。

### 详细实施步骤

```mermaid
flowchart TD
    MAIN[src/main.js - 启动装配]
    BUS[src/utils/event-bus.js - 事件总线]
    
    CARDS[features/cards - 卡片管理]
    SETTINGS[features/settings - 全局配置]
    PLUGINS[features/plugins - 插件系统]
    MEDIA[features/media - 媒体小组件]
    
    MAIN --> CARDS
    MAIN --> SETTINGS
    MAIN --> PLUGINS
    MAIN --> MEDIA
    
    CARDS -.->|触发应用状态变更| BUS
    SETTINGS -.->|触发配置保存| BUS
    PLUGINS -.->|插槽注册事件| BUS
    BUS -.->|通知刷新 UI| CARDS
```

#### 步骤 3.1：建立轻量事件总线 (`src/utils/event-bus.js`)
- 编写仅 20 行的原生事件分发器，用于解耦组件通信：
  ```javascript
  class EventBus {
    constructor() { this.events = {}; }
    on(event, cb) { (this.events[event] = this.events[event] || []).push(cb); }
    emit(event, data) { (this.events[event] || []).forEach(cb => cb(data)); }
    off(event, cb) { if (this.events[event]) this.events[event] = this.events[event].filter(fn => fn !== cb); }
  }
  export const bus = new EventBus();
  ```

#### 步骤 3.2：抽离通用 UI 控件
- **`src/components/custom-select.js`**：封装 `CustomSelect` 控件，提供独立的 `render` 与销毁逻辑。
- **`src/components/modal.js`**：封装 Modal 基础行为（ESC 键监听、遮罩点击关闭、防漏事件绑定）。

#### 步骤 3.3：业务领域模块剥离
- **`src/features/cards/`**：
  - `card-render.js`：卡片 HTML 渲染、图标哈希映射、莫兰迪渐变背景计算；
  - `drag-sort.js`：卡片长按/拖拽手势算法、位置交换动画、持久化排序。
- **`src/features/settings/`**：
  - `global-settings.js`：全局配置 Tab 切换、表单数据双向绑定；
  - `storage-manager.js`：磁盘占用统计看板、版本备份与一键恢复。
- **`src/features/plugins/`**：
  - `plugin-manager.js`：插件列表加载、ZIP 上传解压、启用状态管理；
  - `dynamic-form.js`：根据 manifest settings schema 自动渲染配置表单。
- **`src/features/media/`**：
  - `media-widget.js`：GSMTC 状态轮询、防抖控制、播放/暂停/切歌传输指令。

#### 步骤 3.4：重构 `src/main.js` 为纯组装入口
- `main.js` 仅负责导入各模块的初始化函数（`initCards()`, `initSettings()`, `initPlugins()`, `initMedia()`），并监听窗口事件（如 `visibilitychange` 与托盘唤起），代码量压缩至 **120 行以内**。
- **彻底注销全局污染**：移除所有 `window.refreshGroupBar`、`window.globalConfig` 等挂载。

---

## 5. Phase 4: 安全边界加固与自动化门禁验证

### 目标
在保持现有易用性的同时，加固局域网与配置存储边界，并将体检脚本纳入自动化构建流程。

### 详细实施步骤

#### 步骤 4.1：系统关键配置文件保护 (Storage Poisoning 防御)
- **修改文件**：[src-tauri/src/commands/shared_fs.rs](file:///d:/Temp/Demo/WebAppBox/src-tauri/src/commands/shared_fs.rs)
- **改动说明**：在 `write_shared_data` 与 `remove_shared_data` 中，加入针对下划线开头系统保留文件（如 `_schedules.json`, `_disabled_plugins.json`）的来源门禁校验，防止局域网直接篡改定时任务或恶意启用插件。

#### 步骤 4.2：体检脚本进入 `npm test` 流程
- **修改文件**：`package.json`
- **改动说明**：将 `node scripts/code_doctor.cjs` 注册为 `npm run check:doctor`，并在构建前自动执行，确保任何内联 Style 违规或 ACL 遗漏在提交前被即时拦截。

---

## 6. 质量验证与验收标准清单

| 验收项 | 验收前现状 | 预期验收标准 | 验证工具/方法 |
| :--- | :--- | :--- | :--- |
| **单文件行数** | `main.js`: 1790 行, `apps.js`: 1051 行 | 所有 JS 单文件行数 **< 350 行** | `node scripts/code_doctor.cjs` |
| **window 全局污染** | 14 个全局挂载函数 | `window.*` 业务挂载 **0 个** | 静态扫描与控制台审查 |
| **内联 Style 违规** | 15 处内联拼接 | 内联 `style="..."` **0 处** | `code_doctor.cjs` |
| **死 Token 与硬编码** | 7 个死 Token，89 处硬编码颜色 | 死 Token **0 个**，颜色 100% 走 Token | `code_doctor.cjs` |
| **注释质量** | 7 处事故日记式口水注释 | 口水词 **0 处**，符合 JSDoc 规范 | `code_doctor.cjs` |
| **Tauri ACL 同步** | 遗漏 `notify_dashboard_updated` | IPC 与 `default.toml` **100% 一致** | `cargo check` + doctor |
| **功能回归测试** | - | 卡片启动/拖拽、媒体控制、插件管理、设置备份 100% 正常运行 | 手动完整交互回归测试 |
