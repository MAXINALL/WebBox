# tauri-skills（Qoder 插件）

Tauri v2 跨平台桌面/移动应用开发技能集，共 **52 个技能**，覆盖：概念（tauri-concept）、
脚手架与规划（tauri-scaffold / tauri-app-planning / tauri-app-creator）、配置
（tauri-config）、窗口（tauri-window / tauri-app-window-state / tauri-app-window-menu）、
IPC（tauri-ipc）、安全（tauri-security / tauri-framework-security /
tauri-app-plugin-permissions）、构建发布（tauri-build / tauri-app-updater）、移动端
（tauri-mobile）以及各官方插件集成（tauri-app-*）。

## 来源与出处

- **来源仓库**：https://github.com/full-stack-skills/tauri-skills （`git clone --depth 1`，2026-07-29）
- **上游作者**：PartMe.AI（见 LICENSE，随包保留）
- 上游是一个 Claude 插件（`.claude-plugin/plugin.json`，声明 53 条 skill 路径，实际 52 个
  技能目录 + 根级 `tauri` 索引技能）。本包转换为 Qoder 原生插件：以
  `.qoder-plugin/plugin.json` 为唯一清单，`skills` 指向 `./skills/` 目录整体发现。

## 包含内容

- `skills/`：52 个技能目录，原样复制（`SKILL.md` + `templates/` + `examples/` + `api/`
  等支撑文件，相对引用未改动）。
- `LICENSE`：上游许可证。

## 省略内容

- 上游 `.claude-plugin/plugin.json`（其他运行时清单，按 Qoder 插件规范不作为激活清单打包）。
- 上游仓库根部的 `README.md` / `README.zh-CN.md` / `tauri-skills.md` / `.gitignore`
  （仓库级说明文件，与技能运行无关；如需查阅请访问来源仓库）。

## 使用说明

- 项目内路径：`plugins/tauri-skills/`。
- 各技能通过 `skills/<skill-name>/SKILL.md` 的 frontmatter `name`/`description` 触发；
  `tauri` 为总索引技能，可按任务路由到具体子技能。
- 本项目 `.gemini/skills/` 下已有同源技能副本（供 Gemini 使用），本插件是 Qoder 侧的
  正式安装形态，两者内容同源、互不引用。

## 校验记录

- 离线校验：`validate_qoder_plugin.py plugins/tauri-skills`（结果见提交说明/会话记录）。
