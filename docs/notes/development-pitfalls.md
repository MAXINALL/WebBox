# WebBox 事实层：开发避坑档案 (Development Pitfalls)

> 事实层（默认不读，按需查阅） · 最后核对：2026-08-22  
> 本文记录本项目开发过程中**真实踩过的坑、根因与修法**。新增命令的 ACL 权限三件套属于常规必做动作，见设计指南附录。

---

## 1. 媒体封面读不出（根因 + 修法）

- **现象**：曲名 / 歌手 / 进度都能读，唯独专辑封面（Thumbnail）读不到；换两个不同播放器报同一错。
- **根因**：最初媒体信息走 `WebBox.system.powershell` 在 PC 上跑 PowerShell 5.1 的 WinRT 投影。它对 `IRandomAccessStreamReference` 这种**"接口类型属性"**返回 `null`（字符串属性、方法调用都正常，只有流引用过不来）。这不是 Windows 版本问题（该 API 自 Win10 1809 就有）、不是播放器问题、也不是方法名拼错。
- **修法**：媒体底层统一换成 Rust `windows` crate 直接调 GSMTC（见 `system_utils.rs` 的 `media_impl::thumbnail_base64`）：`props.Thumbnail()` → `OpenReadAsync().get()` → `GetInputStreamAt(0)` → `DataReader` 读字节 → base64。

---

## 2. windows crate 特性名（Cargo.toml 写法）—— 曾直接导致 `tauri build` 失败

- **坑**：windows 0.58 的**特性名用下划线、不带 `Windows.` 前缀**，与代码里的命名空间（`windows::Media::Control`）写法不同。写错会在**依赖解析阶段**直接失败，报错形如：
  ```
  error: failed to select a version for `windows`.
  package `local-web-manager` depends on `windows` with feature `Windows.Foundation`
  but `windows` does not have that feature.
  ```
- **正确写法**（`src-tauri/Cargo.toml`）：
  ```toml
  windows = { version = "0.58", features = [
      "Media_Control",
      "Storage_Streams",
      "Foundation",
      "Win32_UI_Input_KeyboardAndMouse",
  ] }
  ```

---

## 3. windows-rs 阻塞式 WinRT 调用写法（0.58 实测，曾引发 30 个编译错误）

- **异步工厂方法返回的是 `Result<IAsyncOperation<T>, Error>`，不是 `IAsyncOperation`**。例如 `GlobalSystemMediaTransportControlsSessionManager::RequestAsync()`、`props.Thumbnail().OpenReadAsync()`、`session.TryPlayAsync()` 等，都返回 `Result<…, Error>`。必须**先 `?` 解开 Result，再 `.get()` 阻塞取结果**：
  ```rust
  let mgr = Manager::RequestAsync()?.get()?;        // ✓ 正确
  ```
- `IAsyncOperation<T>` 阻塞取结果用 `.get()`，返回 `Result<T>`。
- **`DataReader::LoadAsync` 返回的是 `DataReaderLoadOperation`，它实现 `IAsyncOperation<uint32_t>`（不是 `IAsyncOperationWithProgress`）**，所以**也是 `.get()`，不是 `.join()`**。
- **外层函数若是 `Option`-返回（如 `thumbnail_base64`），不能对 `Result` 用 `?`**，要改成 `.ok()?`：`reference.OpenReadAsync().ok()?.get().ok()?;`。
- **外层函数错误类型是 `String`（如 `Result<T, String>`）时，windows API 的 `Result<_, windows::core::Error>` 也不能裸 `?`**。要么 `.map_err(|e| e.to_string())?`，要么可选值场景直接走 `.ok()` 链缺省。
- `DataReader::ReadBytes(&mut [u8])` 是**同步**的，用 `let _ = reader.ReadBytes(&mut bytes);` 即可。

---

## 4. 异步命令防卡死（真实事故）

- **事故**：`run_command` / `run_powershell` / `control_media` 最初在 `async fn` 里直接调阻塞式 `std::process::Command::output()`（启 `powershell.exe` 约 300–800ms，GSMTC 脚本更慢）。快速连点媒体控制时，多个阻塞任务饿死 Tauri 的 async 运行时工作线程，所有经 IPC 的命令 `await` 永远不返回 → **整个软件假死**。
- **修法**：凡在异步命令里启子进程或调阻塞式 WinRT，一律 `tokio::task::spawn_blocking` 包裹；前端页面加"在途锁"（in-flight guard）防轮询 / 控制并发堆积。

---

## 5. 核显被空烧 50%：无限 CSS 动画 + WebView2 隐藏窗口不停帧（真实事故）

- **现象**：只要有应用在运行（哪怕只剩后台服务器、所有页面都关了），核显 GPU 占用恒定 ~50%。
- **根因**：
  1. 主面板 `.status-dot.running` 的 `pulse-ring` 动画对 **`box-shadow`（paint 属性）** 做无限 keyframes → 每帧强制重绘。
  2. 主窗口"关闭"只是 `hide()` 到托盘，而 **WebView2 不会因窗口隐藏自动挂起渲染**，隐藏后照样 60fps 空烧。
- **修法**：
  1. 呼吸环改成 `::after` 伪元素，只动画 `transform` + `opacity`（合成器直通，零重绘）。**铁律：永远不要对 box-shadow / width / filter 等 paint/layout 属性做 infinite 动画**。
  2. `styles.css` 提供 `body.webbox-anims-paused * { animation-play-state: paused !important }`；前端 `visibilitychange` 切换 + Rust 在主窗口 hide/show 四处 `win.eval()` 同步 class。

---

## 6. 全站样式集体失效：CSS 变量用了却从没定义

- **现象**：状态指示灯透明不可见、全站阴影全部消失。
- **根因**：`styles.css` 里被使用却**从未定义**的 CSS 变量共 6 个：`--shadow-sm/md/lg`、`--status-running/running-bg/stopped/error`、`--status-error-bg`、`--accent-subtle`、`--bg-main`。变量缺失导致静默回退初始值 `none` 或 `transparent`。
- **修法**：在 `:root` 补齐全部令牌，并使用脚本 `scripts/code_doctor.cjs` 做自动化检测。

---

## 7. 关于页私造孤立组件导致视觉割裂与 Doctor 检查盲区（真实事故）

- **现象**：新开发的“关于盒子”页面使用了异形 Hero 容器与私有类，导致边框、间距、标题层级与所有其他设置 Tab 严重割裂。
- **根因**：
  1. 未复用全站现成的 `.codex-settings-row` 与 `.codex-card-group` 基座，私自造了一套仅供单一页面使用的 `.about-hero-*` 类；
  2. 遗漏了所有设置页标配的顶层 `<h2 class="settings-page-title">` 标题；
  3. `code_doctor.cjs` 仅做语法与色彩 Token 检查（因私有类全走 Token 因而体检全绿），无法感知视觉层级与语义基座复用违和。
- **修法**：
  1. 彻底删除全部私有类，100% 改造为标准 `<h2 class="settings-page-title">` + `.codex-card-group` + `.codex-settings-row`；
  2. 在 `AGENTS.md` 和 `enforcement-notes.md` 明确设置页三段式结构铁律，并明令 AI 必须在思考链中执行人工视觉结构核对，严禁盲信 Doctor 静态检查。
