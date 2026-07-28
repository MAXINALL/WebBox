# WebBox 开发避坑文档

> 本文记录本项目开发过程中**真实踩过的坑、根因与修法**——属于"战争故事"，不进《开发指南》（开发指南只保留对外 API 与中性架构说明）。
> 新增命令的 ACL 权限三件套（lib.rs `generate_handler!` + `permissions/default.toml` + `server.rs`）属于常规必做动作，见开发指南附录 B，本文不重复。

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
- **对照表**：
  | 代码命名空间 | Cargo 特性名 |
  | --- | --- |
  | `windows::Media::Control` | `Media_Control` |
  | `windows::Storage::Streams` | `Storage_Streams` |
  | `windows::Foundation` | `Foundation` |
  | `windows::Win32::UI::Input::KeyboardAndMouse` | `Win32_UI_Input_KeyboardAndMouse` |

---

## 3. windows-rs 阻塞式 WinRT 调用写法（0.58 实测，曾引发 30 个编译错误）

- **异步工厂方法返回的是 `Result<IAsyncOperation<T>, Error>`，不是 `IAsyncOperation`**。例如 `GlobalSystemMediaTransportControlsSessionManager::RequestAsync()`、`props.Thumbnail().OpenReadAsync()`、`session.TryPlayAsync()` 等，都返回 `Result<…, Error>`。必须**先 `?` 解开 Result，再 `.get()` 阻塞取结果**：
  ```rust
  let mgr = Manager::RequestAsync()?.get()?;        // ✓ 正确
  // let mgr = Manager::RequestAsync().get()?;      // ✗ 错：在 Result 上直接 .get()
  ```
- `IAsyncOperation<T>` 阻塞取结果用 `.get()`，返回 `Result<T>`。
- **`DataReader::LoadAsync` 返回的是 `DataReaderLoadOperation`，它实现 `IAsyncOperation<uint32_t>`（不是 `IAsyncOperationWithProgress`）**，所以**也是 `.get()`，不是 `.join()`**——`.join()` 在该类型上不存在，会报 `no method named join found for struct DataReaderLoadOperation`：
  ```rust
  reader.LoadAsync(size as u32).ok()?.get().ok()?;   // ✓ DataReaderLoadOperation 用 .get()
  ```
- **外层函数若是 `Option`-返回（如 `thumbnail_base64`），不能对 `Result` 用 `?`**（报错 `the ? operator can only be used on Options`），要改成 `.ok()?`**：`reference.OpenReadAsync().ok()?.get().ok()?;`。
- **外层函数错误类型是 `String`（如 `Result<T, String>`）时，windows API 的 `Result<_, windows::core::Error>` 也不能裸 `?`**（E0277：`String` 没实现 `From<windows Error>`）。要么 `.map_err(|e| e.to_string())?`，要么可选值场景直接走 `.ok()` 链缺省。
- `DataReader::ReadBytes(&mut [u8])` 是**同步**的（C# 投影为 `void`），**不要**写 `.ok()?`，用 `let _ = reader.ReadBytes(&mut bytes);` 即可。
- **`IReference<T>` 属性在 windows-rs 里统一返回 `Result<IReference<T>, Error>`**（`PlaybackRate()`、`AutoRepeatMode()`、`IsShuffleActive()` 全都是）——别被 C#/UWP 文档的裸 `IReference` 投影误导，Rust 绑定一律多包一层 `Result`。内部值再用 `.Value()` 取（返回 `Result<T, Error>`，不是 `Option`）。推荐"可选值缺省"写法统一走 `.ok().and_then(...)` 链：
  ```rust
  let shuffle = pb.IsShuffleActive().ok().and_then(|r| r.Value().ok()).unwrap_or(false);
  let rate = pb.PlaybackRate().ok().and_then(|r| r.Value().ok()).unwrap_or(1.0);
  let repeat = match pb.AutoRepeatMode() {
      Ok(m) => match m.Value() {
          Ok(MediaPlaybackAutoRepeatMode::List) => 2,
          Ok(MediaPlaybackAutoRepeatMode::Track) => 1,
          _ => 0,
      },
      Err(_) => 0,
  };
  ```
- `HSTRING` 转 Rust `String` 用 `.to_string()`（HSTRING 实现了 `Display`）。
- `use windows::core::*;` 会把 `Result` 重定义为 **1 参别名**（固定 `Error`）。本模块若要用 2 参 `Result<T, String>`，需 `use std::result::Result;` 显式遮蔽，否则 `Result<MediaInfo, String>` 会被当成 1 参别名而编译失败。

---

## 7. windows-rs 0.58 命名 / 签名坑（编译报错对照）

- **`GlobalSystemMediaTransportControlsSessionPlaybackStatus`（带 `Session`）** 才是会话播放状态类型；漏写 `Session` 会变成另一个不存在的类型，报错 `cannot find type GlobalSystemMediaTransportControlsPlaybackStatus`。`playing` 判定与 `status` 回退都用 `…SessionPlaybackStatus::Playing/Closed`。
- **`MediaPlaybackAutoRepeatMode` 在 `windows::Media`（顶层），不在 `windows::Media::Control`**。只 `use windows::Media::Control::*;` 不会带出它，必须显式 `use windows::Media::MediaPlaybackAutoRepeatMode;`，否则 `cannot find type MediaPlaybackAutoRepeatMode`。其变体：`None=0 / Track=1 / List=2`（注意 List=2）。
- **属性方法名带 `Is` 前缀**：播放信息里的 `ShuffleActive()` 实际是 `IsShuffleActive()`。
- **`keybd_event` 最后一参 `dwextrainfo: usize`**，不是 `*mut c_void`。传 `0`，**不要** `std::ptr::null_mut()`，否则 `expected usize, found *mut _`。
- **`base64` 0.22 的 `encode` 由 `Engine` trait 提供**，需 `use base64::Engine;` 才能 `STANDARD.encode(&bytes)`，否则 `no method named encode found for struct GeneralPurpose`。
- **Tauri 命令的 `Option<T>` 参数本身即可选**，无需 `#[serde(default)]`。若写 `#[serde(default)]` 且 `serde` crate 以模块名进入作用域，会报 `cannot find attribute serde in this scope`（serde 被当成 crate 而非属性）。直接删掉该属性即可。

---

## 4. 异步命令防卡死（真实事故）

- **事故**：`run_command` / `run_powershell` / `control_media` 最初在 `async fn` 里直接调阻塞式 `std::process::Command::output()`（启 `powershell.exe` 约 300–800ms，GSMTC 脚本更慢）。快速连点媒体控制时，多个阻塞任务饿死 Tauri 的 async 运行时工作线程，所有经 IPC 的命令 `await` 永远不返回 → **整个软件假死**。
- **修法**：凡在异步命令里启子进程或调阻塞式 WinRT，一律 `tokio::task::spawn_blocking` 包裹；前端页面加"在途锁"（in-flight guard）防轮询 / 控制并发堆积。

---

## 5. 媒体为何走系统 GSMTC 而非各播放器私有接口（选型取舍）

- **选型**：GSMTC 是系统级聚合，任何接入系统媒体控制的播放器（SPlayer / 网易云 / QQ 音乐 / Spotify / 浏览器网页播放）都能被同一套接口读取与控制。
- **反例**：SPlayer 自带 WebSocket（`ws://127.0.0.1:25885`）是私有协议，只认它自己、还得手动开开关，通用性差。
- **手机侧**：GSMTC 走"PC 后端代跑"管道——手机经局域网 `POST /api/invoke` → 后端 `get_media_info` / `control_media` 代为执行，拿到的是 PC 端 GSMTC 的完整数据（含封面 base64），无需对接每个播放器。

---

## 6. 局域网桥联调排查

- 改了 `server.rs` / `lan_bridge.js` 后，**必须完全退出软件重编**，仅热重载前端不生效（桥是编译进后端二进制的）。
- Service Worker 缓存会架空 HTML 注入（旧页被缓存），必要时清 CacheStorage。
- 确认桥已加载：浏览器控制台应有 `[WebBox LAN]` 相关日志；没有则说明 `inject_bridge` 中间件未覆盖该响应——检查 axum `.layer()` 与 `.fallback_service()` 顺序（`.layer()` 只作用于它**之前**注册的路由 / fallback）。

---

## 7. 核显被空烧 50%：无限 CSS 动画 + WebView2 隐藏窗口不停帧（真实事故）

- **现象**：只要有应用在运行（哪怕只剩后台服务器、所有页面都关了），核显 GPU 占用恒定 ~50%。
- **根因（两层叠加）**：
  1. 主面板 `.status-dot.running` 的 `pulse-ring` 动画对 **`box-shadow`（paint 属性）** 做无限 keyframes → 每帧强制重绘；主窗口又是 `transparent(true)` + Mica + 侧栏 `backdrop-filter: blur(20px)`，每帧重绘都拖着昂贵的模糊合成。
  2. 主窗口"关闭"只是 `hide()` 到托盘，而 **WebView2 不会因窗口隐藏自动挂起渲染**（微软文档要求宿主显式 `CoreWebView2Controller.IsVisible=false`），隐藏后照样 60fps 空烧。
- **修法**：
  1. 呼吸环改成 `::after` 伪元素，只动画 `transform` + `opacity`（合成器直通，零重绘）。**铁律：永远不要对 box-shadow / width / filter 等 paint/layout 属性做 infinite 动画**。
  2. `styles.css` 提供 `body.webbox-anims-paused * { animation-play-state: paused !important }`；前端 `visibilitychange` 切换 + Rust 在主窗口 hide/show 四处（关闭钮、托盘菜单、托盘单击、single-instance 唤起）`win.eval()` 同步 class，双保险（WebView2 的 `document.hidden` 未必随 `hide()` 翻转，不能只信前端）。
- **排查技巧**：任务管理器把 GPU 占用归到 `msedgewebview2.exe`；若页面全关仍烧 GPU，先怀疑"隐藏但未销毁"的 WebView（本项目主窗口常驻托盘）里的 infinite 动画 / rAF 循环。

---

## 8. 全站样式集体失效：CSS 变量用了却从没定义（连带 GPU 误判）

- **现象**：用户反馈"界面怪怪的但说不上来"，且一直没注意到运行卡片上有状态灯；打开任务管理器才发现核显长期 50%。排查后发现不止 GPU——**大量样式根本没显示出来**。
- **根因（与第 7 节相互独立）**：`styles.css` 里被使用却**从未定义**的 CSS 变量共 6 个：`--shadow-sm/md/lg`（被引用 16 次）、`--status-running/running-bg/stopped/error`（状态点/成功文字/局域网标签）、`--status-error-bg`、`--accent-subtle`、`--bg-main`。
  - `box-shadow: var(--shadow-sm)` 在变量缺失时回退成初始值 `none` → **全站卡片/弹窗/悬浮态阴影全不显示**（不是"看不见"，是直接没有）。
  - 状态类变量缺失 → `background` 回退 `transparent` → 状态点、成功提示、局域网链接标签**透明不可见**。
  - 这层"看不见的样式"也解释了为何 GPU bug 长期没被发现：状态点动画在跑，但点本身是透明的，肉眼几乎觉察不到。
- **修法**：在 `:root` 补齐全部令牌（状态色用 emerald `#10b981`，阴影用 iOS 风低透明度多层柔和阴影 `0 1px 2px / 0 2px 6px / 0 10px 30px`，`--accent-subtle`/`--bg-main` 用浅填充）。修完用脚本 `outputs/scan_css_vars.cjs` 复扫，0 缺失。
- **铁律**：新增 `var(--x)` 引用时，必须同步在 `:root` 定义；可用 `outputs/scan_css_vars.cjs`（Node 脚本，收集所有 `var(--x)` 引用 vs `--x:` 定义，输出引用但未定义者）做 CI 之前的静态自检。
- **排查技巧**：`box-shadow`/`background`/`color` 用未定义变量时静默回退初始值（不是报错），所以"样式没生效"往往不抛错、只在视觉上缺一块——这类问题靠肉眼/截图比对才能发现，静态扫变量最快。

---

## 9. GPU 每 2s 周期性飙 50%：opacity:0 的全屏 backdrop-filter 仍在参与合成（真实事故，第 7 节修复后的残留）

- **现象**：第 7 节修完后（呼吸环已改 transform/opacity），主页 GPU 仍每 1-2 秒飙到 50%+ 再回落 ~20%；同一窗口同样前台大小，有时 30%、有时 50%+，且感觉"越放越高"。
- **根因（三个独立杀手叠加）**：
  1. **隐形全屏模糊层（节拍元凶）**：`.drop-overlay`（拖拽覆盖层）是 `position:fixed; inset:0; backdrop-filter:blur(8px)`，平时仅 `opacity:0; pointer-events:none`。**opacity:0 不会把元素摘出渲染树，backdrop-filter 照常参与合成**。它 z-index 1000 罩在呼吸环上方，呼吸环每动一帧（2s 周期中前 1.4s）合成器就要全视口重新模糊一遍——与"每 2s 飙升→回落"节拍完全一致。
  2. **零视觉收益的常驻 blur（基线元凶）**：侧边栏与设置侧边栏 `blur(20px)`——身后是透明 body，Mica 是 DWM 画的，backdrop-filter 模糊不到任何网页内容，纯烧；卡片毛玻璃图标 `blur(12px)` 垫在平滑渐变上视觉无差；"显示为"子菜单 blur 被不透明纯白背景完全遮挡。
  3. **广播风暴（波动/渐涨元凶）**：任何运行中应用每次 `fs.write` 都广播 `webbox://dashboard-updated` → `renderDashboardSlots()` 全量重渲染（侧栏 innerHTML 重建 + 遍历卡片重建小组件），无防抖、无并发保护、窗口隐藏也照跑；运行应用越多重渲染越密，又砸在 blur 层上放大。
- **修法**：
  1. `.drop-overlay` 加 `visibility:hidden`（配 `transition: visibility 0s linear 250ms` 保留淡出）——visibility:hidden 才真正跳过渲染；`.active` 时恢复 visible。
  2. 摘除上述所有零收益 backdrop-filter（各处已留"严禁加回"注释）；`modal-overlay` 的 blur 保留（默认 display:none，零闲置成本且打开时效果可见）。
  3. 广播入口加 300ms 防抖 + `document.hidden` 时挂起（恢复可见补一次）+ `renderDashboardSlots` 渲染中重入只置标记、结束后补跑。
- **铁律**：
  - **全屏/大面积 backdrop-filter 元素，隐藏必须用 `visibility:hidden` 或 `display:none`，仅 `opacity:0` 等于没藏**。
  - **加 backdrop-filter 前先问：它身后到底有什么可模糊的？** 透明 body / 纯色 / 平滑渐变 / 不透明背景之上的 blur 全是零收益纯烧。
  - 高频事件驱动的全量 DOM 重渲染必须防抖 + 可见性门控。
- **排查技巧**：GPU 占用有稳定周期（如 2s）时，先找同周期的 infinite 动画，再沿 z 轴向上找罩在它上方的 backdrop-filter/filter 层——动画本身便宜，贵的是它逼着上层模糊每帧重算。
