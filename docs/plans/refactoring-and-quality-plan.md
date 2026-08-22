# WebBox 代码质量重构与规范化治理规划 (Refactoring Plan)

> 状态：规划中 · 建立日期：2026-08-22  
> 目标：在不改变现有功能的前提下，根治前端巨石单文件、强耦合、Token 硬编码与内联样式违规问题。

---

## 1. 重构目标与非目标

### 目标 (Goals)
1. **解耦前端代码**：将 `src/main.js` (1790 行) 与 `src/apps.js` (1051 行) 拆分为高内聚、低耦合的领域模块，单文件行数控制在 300 行以内。
2. **消灭全局 window 穿透**：通过标准 ES 模块导入导出或轻量事件总线传递数据，彻底清理 `window.refreshGroupBar` 等 14 处全局挂载。
3. **样式系统规范化**：
   - 彻底清除 JS 模板字符串中的 15 处内联 `style="..."`；
   - 清除 7 个未使用的死 Token；
   - 将 89 处硬编码颜色收敛到 `:root` 变量系统；
   - 将 2800 行的 `styles.css` 按模块拆分为组件级样式文件。
4. **清理口水日记式注释**：剔除代码中的情绪化宣泄词与踩坑复盘日记，统一为纯技术 JSDoc 规范。
5. **后端 ACL 对齐**：将 `notify_dashboard_updated` 补全到 `permissions/default.toml` 中。

### 非目标 (Non-Goals)
- 引入重量级前端框架（如 React / Vue / Svelte），保持原生的 Vanilla JS / CSS 极简零编译依赖架构。
- 改变任何既有功能的用户交互与视觉呈现。

---

## 2. 模块化拆分方案设计

### 前端目录结构规划
```text
src/
├── components/          # 通用可复用 UI 控件
│   ├── custom-select.js # 下拉选择器控件
│   └── modal.js         # 弹窗模态框通用驱动
├── features/            # 领域业务功能模块
│   ├── cards/           # 卡片渲染、图标哈希、渐变背景
│   ├── drag-sort/       # 卡片拖拽手势与排序
│   ├── media/           # 媒体播放器小组件逻辑与 GSMTC 轮询
│   ├── plugins/         # 插件管理列表、动态表单渲染
│   └── settings/        # 全局设置面板、存储数据、备份恢复
├── styles/              # 模块化样式分包
│   ├── tokens.css       # Design Tokens 全局变量
│   ├── base.css         # 重置与基础布局
│   ├── components.css   # 通用控件样式
│   └── features/        # 各业务模块独立样式
├── ipc.js               # Tauri IPC API 包装
├── main.js              # 入口装配与生命周期总线 (只保留 <150 行胶水代码)
└── index.html           # 页面结构
```

---

## 3. 实施步骤与阶段

| 阶段 | 任务内容 | 验证指标 |
| :--- | :--- | :--- |
| **阶段 1：死代码与配置对齐** | 1. 补齐 `default.toml` 权限<br>2. 清理 CSS 中的 7 个死 Token<br>3. 清理 7 处口水日记注释 | 运行 `node scripts/code_doctor.cjs`，死 Token 与口水注释归零 |
| **阶段 2：样式 Token 化与去内联** | 1. 提取所有硬编码颜色至 `tokens.css`<br>2. 替换 JS 模板中的 15 处内联 `style="..."` 为语义化 class | `scripts/code_doctor.cjs` 扫描内联 style 违规数为 0 |
| **阶段 3：前端领域模块拆分** | 1. 抽离 `custom-select.js`, `cards.js`, `media.js`, `plugins.js`, `settings.js`<br>2. 移除 `window.*` 全局挂载，使用 ES Module 导出 | 单文件行数均降至 300 行以内，全功能自测通过 |
