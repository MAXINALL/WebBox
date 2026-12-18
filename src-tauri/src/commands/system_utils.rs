use tauri::State;
use tokio::sync::Mutex;
use crate::config::AppConfig;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

/// 清洗文件名中的 Windows 非法字符及控制字符，空结果回退为 `"app"`
pub fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        "app".to_string()
    } else {
        trimmed.to_string()
    }
}

/// 转义 PowerShell 单引号字符串字面量中的单引号
pub fn escape_ps_single_quoted(s: &str) -> String {
    s.replace('\'', "''")
}

pub fn run_powershell_script(script: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    cmd.output()
}

#[tauri::command]
pub async fn send_notification(title: String, body: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let script = format!(
            "[void] [System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms'); \
             $icon = New-Object System.Windows.Forms.NotifyIcon; \
             $icon.Icon = [System.Drawing.SystemIcons]::Information; \
             $icon.BalloonTipTitle = '{}'; \
             $icon.BalloonTipText = '{}'; \
             $icon.Visible = $true; \
             $icon.ShowBalloonTip(5000); \
             Start-Sleep -Milliseconds 1500; \
             $icon.Visible = $false; \
             $icon.Dispose();",
            escape_ps_single_quoted(&title),
            escape_ps_single_quoted(&body)
        );
        let _ = run_powershell_script(&script)
            .map_err(|e| format!("启动 powershell 发送通知失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("发送通知任务失败: {}", e))?
}

#[tauri::command]
pub async fn create_desktop_shortcut(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    crate::config::validate_app_id(&id)?;
    let app_name = {
        let cfg = config.lock().await;
        let app = cfg.apps.iter().find(|a| a.id == id)
            .ok_or_else(|| format!("找不到应用: {}", id))?;
        app.name.clone()
    };

    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("无法获取当前可执行文件路径: {}", e))?;
        let desktop_dir = dirs::desktop_dir()
            .ok_or_else(|| "无法获取桌面目录路径".to_string())?;

        let safe_name = sanitize_filename(&app_name);
        let shortcut_path = desktop_dir.join(format!("{}.lnk", safe_name));
        let target_path = exe_path.to_string_lossy().to_string();
        let arguments = format!("--open-app {}", id);

        let script = format!(
            "$WshShell = New-Object -ComObject WScript.Shell; \
             $Shortcut = $WshShell.CreateShortcut('{}'); \
             $Shortcut.TargetPath = '{}'; \
             $Shortcut.Arguments = '{}'; \
             $Shortcut.Save()",
            escape_ps_single_quoted(&shortcut_path.to_string_lossy()),
            escape_ps_single_quoted(&target_path),
            escape_ps_single_quoted(&arguments)
        );

        let output = run_powershell_script(&script)
            .map_err(|e| format!("无法启动 powershell 创建快捷方式: {}", e))?;

        if !output.status.success() {
            let err_msg = String::from_utf8_lossy(&output.stderr);
            return Err(format!("创建快捷方式失败: {}", err_msg));
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("创建快捷方式任务失败: {}", e))?
}

#[tauri::command]
pub fn set_always_on_top(window: tauri::Window, value: bool) -> Result<(), String> {
    window.set_always_on_top(value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_window_size(window: tauri::Window, width: f64, height: f64) -> Result<(), String> {
    if !width.is_finite()
        || !height.is_finite()
        || !(100.0..=10000.0).contains(&width)
        || !(100.0..=10000.0).contains(&height)
    {
        return Err("窗口尺寸超出有效范围".to_string());
    }
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_window_position(window: tauri::Window, x: f64, y: f64) -> Result<(), String> {
    if !x.is_finite()
        || !y.is_finite()
        || !(-16000.0..=16000.0).contains(&x)
        || !(-16000.0..=16000.0).contains(&y)
    {
        return Err("窗口坐标超出有效范围".to_string());
    }
    window
        .set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x, y)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_window_decorations(window: tauri::Window, value: bool) -> Result<(), String> {
    window.set_decorations(value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn minimize_window(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn close_window(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

pub fn get_initialization_script() -> String {
    let icons_js = include_str!("../icons.js");
    let script_template = r#"
(function() {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  {ICONS_JS}

  const WebBox = {
    getIcon: (name) => {
      if (typeof window.getWebBoxIcon === 'function') {
        return window.getWebBoxIcon(name);
      }
      return '';
    },
    getIconNames: () => {
      if (typeof window.getWebBoxIconNames === 'function') {
        return window.getWebBoxIconNames();
      }
      return [];
    },
    fs: {
      write: async (filename, content) => {
        const res = await invoke('write_shared_data', { filename, content });
        try {
          invoke('notify_dashboard_updated').catch(function() {});
        } catch (e) {}
        return res;
      },
      read: async (filename) => invoke('read_shared_data', { filename }),
      list: async (subdir) => invoke('list_shared_data', { subdir }),
      remove: async (filename) => {
        const res = await invoke('remove_shared_data', { filename });
        try {
          invoke('notify_dashboard_updated').catch(function() {});
        } catch (e) {}
        return res;
      },
      exists: async (filename) => invoke('shared_data_exists', { filename }),
      getBasePath: async () => invoke('get_shared_data_base_path')
    },
    app: {
      launch: async (appName, params) => invoke('launch_app_by_name', { appName, params }),
      getParams: () => {
        try {
          const urlParams = new URLSearchParams(window.location.search);
          const rawParams = urlParams.get('_webbox_params');
          if (!rawParams) return null;
          const decoded = atob(rawParams.replace(/ /g, '+'));
          const utf8Decoder = new TextDecoder('utf-8');
          const u8arr = new Uint8Array(decoded.split('').map(c => c.charCodeAt(0)));
          return JSON.parse(utf8Decoder.decode(u8arr));
        } catch (e) {
          console.error("解析 WebBox 参数失败:", e);
          return null;
        }
      }
    },
    notify: {
      send: async (title, body) => invoke('send_notification', { title, body })
    },
    media: {
      // 信息：直接读 GSMTC（标题/歌手/专辑/进度/状态/封面 base64/控制能力等）
      info: async () => invoke('get_media_info'),
      // 传输控制
      play: async () => invoke('control_media', { action: 'play' }),
      pause: async () => invoke('control_media', { action: 'pause' }),
      stop: async () => invoke('control_media', { action: 'stop' }),
      playPause: async () => invoke('control_media', { action: 'play_pause' }),
      prev: async () => invoke('control_media', { action: 'prev' }),
      next: async () => invoke('control_media', { action: 'next' }),
      ff: async () => invoke('control_media', { action: 'ff' }),
      rewind: async () => invoke('control_media', { action: 'rewind' }),
      // 带参控制
      seek: async (sec) => invoke('control_media', { action: 'seek', value: sec }),
      setRate: async (r) => invoke('control_media', { action: 'rate', value: r }),
      setShuffle: async (on) => invoke('control_media', { action: 'shuffle', value: on ? 1 : 0 }),
      setRepeat: async (mode) => invoke('control_media', { action: 'repeat', value: mode }),
      // 音量（系统音量键）
      volumeUp: async () => invoke('control_media', { action: 'volume_up' }),
      volumeDown: async () => invoke('control_media', { action: 'volume_down' }),
      control: async (action, value) => invoke('control_media', { action, value }),
      getSessions: async () => invoke('get_media_sessions'),
      setActiveSession: async (appId) => invoke('set_active_media_session', { appId })
    },
    plugin: (pluginName) => new Proxy({}, {
      get: (_t, command) => {
        if (typeof command !== 'string' || command === 'then') return undefined;
        return (params) => invoke('invoke_plugin_command', { plugin: pluginName, command, params: params || {} });
      }
    }),
    window: {
      setAlwaysOnTop: async (value) => invoke('set_always_on_top', { value }),
      setSize: async (width, height) => invoke('set_window_size', { width, height }),
      setPosition: async (x, y) => invoke('set_window_position', { x, y }),
      setDecorations: async (value) => invoke('set_window_decorations', { value }),
      minimize: async () => invoke('minimize_window'),
      close: async () => invoke('close_window')
    },
    dashboard: {
      slots: {},
      registerSlot: function(slotName, extensionObj) {
        this.slots[slotName] = this.slots[slotName] || [];
        if (extensionObj && extensionObj.pluginName) {
          this.slots[slotName] = this.slots[slotName].filter(s => s.pluginName !== extensionObj.pluginName);
        }
        this.slots[slotName].push(extensionObj);
      }
    }
  };
  window.WebBox = WebBox;
  window.WebBoxPlugins = {};

  function createPluginSandbox(baseWebBox, pluginName) {
    const sandbox = Object.create(baseWebBox);
    sandbox.dashboard = Object.create(baseWebBox.dashboard);
    sandbox.dashboard.registerSlot = function(slotName, extensionObj) {
      extensionObj.pluginName = pluginName;
      baseWebBox.dashboard.registerSlot(slotName, extensionObj);
    };
    return sandbox;
  }
  window.createPluginSandbox = createPluginSandbox;

})();
"#;

    let mut script = script_template.replace("{ICONS_JS}", icons_js);

    let disabled_plugins: Vec<String> = {
        let _lock = crate::commands::shared_fs::SHARED_DATA_LOCK.lock().ok();
        let disabled_file = crate::config::config_dir().join("shared_data").join("_disabled_plugins.json");
        if disabled_file.exists() {
            if let Ok(c) = std::fs::read_to_string(&disabled_file) {
                serde_json::from_str(&c).unwrap_or_default()
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        }
    };

    let plugins_dir = crate::config::config_dir().join("plugins");
    if plugins_dir.exists() {
        if let Ok(entries) = std::fs::read_dir(&plugins_dir) {
            for entry in entries.flatten() {
                if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    let path = entry.path();
                    let manifest_path = path.join("manifest.json");
                    if manifest_path.exists() {
                        if let Ok(manifest_content) = std::fs::read_to_string(&manifest_path) {
                            #[derive(serde::Deserialize)]
                            struct Manifest {
                                name: String,
                            }
                            if let Ok(manifest) = serde_json::from_str::<Manifest>(&manifest_content) {
                                if disabled_plugins.contains(&manifest.name) {
                                    continue;
                                }
                                if let Ok(js_path) = super::plugin::resolve_plugin_entry_in(&plugins_dir, &manifest.name) {
                                    if let Ok(js_content) = std::fs::read_to_string(&js_path) {
                                        let name_json = serde_json::to_string(&manifest.name)
                                            .unwrap_or_else(|_| "\"unknown\"".to_string());
                                        script.push_str(&format!(
                                            "\ntry {{\n  (function(WebBox, exports) {{\n{}\n  }})(window.createPluginSandbox(window.WebBox, {name_json}), window.WebBoxPlugins[{name_json}] = {{}});\n}} catch (e) {{\n  console.error('[WebBox] 加载/执行插件', {name_json}, '失败:', e);\n}}\n",
                                            js_content
                                        ));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    script
}

#[tauri::command]
pub fn notify_dashboard_updated(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::Emitter;
    let _ = app_handle.emit("webbox://dashboard-updated", ());
    Ok(())
}

// ============ 媒体能力（统一走 Windows GSMTC，经 windows crate 直接调用）============
// 设计原则：媒体域全部由 Rust + windows crate 直接读/控 GSMTC，不再经 PowerShell。
// 这样插件只需调用 WebBox.media.*，封面读取也因 windows crate 对 IRandomAccessStreamReference
// 的完整投影而可用（PowerShell 5.1 的 WinRT 投影对接口类型属性返回 null，故封面必须走这里）。
// 下列实现仅在 Windows 编译；非 Windows 提供报错桩，保证跨平台可编。

#[cfg(target_os = "windows")]
mod media_impl {
    use windows::{
        Media::Control::*,
        Media::MediaPlaybackAutoRepeatMode,
        Storage::Streams::*,
        Foundation::IAsyncOperation,
        Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYBD_EVENT_FLAGS},
    };
    // `windows::core::Result` 是 1 参别名（Error 固定），本模块需要 2 参 `Result<T, String>`，
    // 故显式引入 std 版本以遮蔽之。
    use std::result::Result;
    // base64 0.22 的 `encode` 由 `Engine` trait 提供，需显式引入 trait 才能调用。
    use base64::Engine;

    const VK_VOLUME_UP: u8 = 0xAF;
    const VK_VOLUME_DOWN: u8 = 0xAE;

    static TARGET_APP_ID: std::sync::RwLock<Option<String>> = std::sync::RwLock::new(None);

    fn current_session() -> windows::core::Result<GlobalSystemMediaTransportControlsSession> {
        let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.get()?;
        if let Some(target) = TARGET_APP_ID.read().ok().and_then(|guard| guard.clone()) {
            if let Ok(sessions) = mgr.GetSessions() {
                for i in 0..sessions.Size().unwrap_or(0) {
                    if let Ok(s) = sessions.GetAt(i) {
                        if let Ok(id) = s.SourceAppUserModelId() {
                            if id.to_string() == target {
                                return Ok(s);
                            }
                        }
                    }
                }
            }
        }
        mgr.GetCurrentSession()
    }

    fn thumbnail_base64(
        props: &GlobalSystemMediaTransportControlsSessionMediaProperties,
    ) -> Option<String> {
        let reference = props.Thumbnail().ok()?;
        let stream = reference.OpenReadAsync().ok()?.get().ok()?;
        let size = stream.Size().ok()?;
        if size == 0 || size > 4 * 1024 * 1024 {
            return None;
        }
        let input = stream.GetInputStreamAt(0).ok()?;
        let reader = DataReader::CreateDataReader(&input).ok()?;
        reader.LoadAsync(size as u32).ok()?.get().ok()?;
        let mut bytes: Vec<u8> = vec![0u8; size as usize];
        reader.ReadBytes(&mut bytes).ok()?;
        Some(base64::engine::general_purpose::STANDARD.encode(&bytes))
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct MediaControls {
        pub play: bool,
        pub pause: bool,
        pub next: bool,
        pub prev: bool,
        pub stop: bool,
        pub ff: bool,
        pub rewind: bool,
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct MediaInfo {
        pub ok: bool,
        pub title: String,
        pub artist: String,
        pub album: String,
        pub position: f64,
        pub duration: f64,
        pub playing: bool,
        pub status: String,
        pub thumbnail: Option<String>,
        pub app_name: String,
        pub shuffle: bool,
        pub repeat_mode: i32,
        pub playback_rate: f64,
        pub controls: MediaControls,
    }

    pub fn get_media_info_sync() -> Result<MediaInfo, String> {
        let session = match current_session() {
            Ok(s) => s,
            Err(_) => {
                // 无活动媒体会话：返回结构化“未播放”状态而非错误，
                // 前端据 data.ok 判定，避免把“没在放歌”误显示成红色故障。
                return Ok(MediaInfo {
                    ok: false,
                    title: String::new(),
                    artist: String::new(),
                    album: String::new(),
                    position: 0.0,
                    duration: 0.0,
                    playing: false,
                    status: "closed".to_string(),
                    thumbnail: None,
                    app_name: String::new(),
                    shuffle: false,
                    repeat_mode: 0,
                    playback_rate: 1.0,
                    controls: MediaControls {
                        play: false, pause: false, next: false, prev: false,
                        stop: false, ff: false, rewind: false,
                    },
                });
            }
        };
        let props = session
            .TryGetMediaPropertiesAsync()
            .map_err(|e| e.to_string())?
            .get()
            .map_err(|e| e.to_string())?;
        let tl = session.GetTimelineProperties().map_err(|e| e.to_string())?;
        let pb = session.GetPlaybackInfo().map_err(|e| e.to_string())?;

        let playing = matches!(
            pb.PlaybackStatus(),
            Ok(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
        );
        let pos = tl.Position().map(|t| t.Duration as f64 / 10_000_000.0).unwrap_or(0.0);
        let dur = tl.EndTime().map(|t| t.Duration as f64 / 10_000_000.0).unwrap_or(0.0);
        let cover = thumbnail_base64(&props);

        let controls = match pb.Controls() {
            Ok(c) => MediaControls {
                play: c.IsPlayEnabled().unwrap_or(false),
                pause: c.IsPauseEnabled().unwrap_or(false),
                next: c.IsNextEnabled().unwrap_or(false),
                prev: c.IsPreviousEnabled().unwrap_or(false),
                stop: c.IsStopEnabled().unwrap_or(false),
                ff: c.IsFastForwardEnabled().unwrap_or(false),
                rewind: c.IsRewindEnabled().unwrap_or(false),
            },
            Err(_) => MediaControls {
                play: false,
                pause: false,
                next: false,
                prev: false,
                stop: false,
                ff: false,
                rewind: false,
            },
        };

        let app_name = session
            .SourceAppUserModelId()
            .map(|h| clean_app_name(&h.to_string()))
            .unwrap_or_default();
        let shuffle = pb
            .IsShuffleActive()
            .ok()
            .and_then(|r| r.Value().ok())
            .unwrap_or(false);
        let repeat_mode = match pb.AutoRepeatMode() {
            Ok(ref_mode) => match ref_mode.Value() {
                Ok(m) => encode_repeat_mode(m),
                _ => 0,
            },
            Err(_) => 0,
        };
        let playback_rate = pb
            .PlaybackRate()
            .ok()
            .and_then(|r| r.Value().ok())
            .unwrap_or(1.0);
        let status = format!(
            "{:?}",
            pb.PlaybackStatus()
                .unwrap_or(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Closed)
        );

        Ok(MediaInfo {
            ok: true,
            title: props.Title().map(|h| h.to_string()).unwrap_or_default(),
            artist: props.Artist().map(|h| h.to_string()).unwrap_or_default(),
            album: props.AlbumTitle().map(|h| h.to_string()).unwrap_or_default(),
            position: pos,
            duration: dur,
            playing,
            status,
            thumbnail: cover,
            app_name,
            shuffle,
            repeat_mode,
            playback_rate,
            controls,
        })
    }

    fn encode_repeat_mode(mode: MediaPlaybackAutoRepeatMode) -> i32 {
        match mode {
            MediaPlaybackAutoRepeatMode::Track => 1,
            MediaPlaybackAutoRepeatMode::List => 2,
            _ => 0,
        }
    }

    fn decode_repeat_mode(val: i32) -> MediaPlaybackAutoRepeatMode {
        match val {
            1 => MediaPlaybackAutoRepeatMode::Track,
            2 => MediaPlaybackAutoRepeatMode::List,
            _ => MediaPlaybackAutoRepeatMode::None,
        }
    }

    // 运行一个“返回 bool 表示成功”的 GSMTC 异步操作，归一化为 Result<(), String>。
    // 入参是 `Try*Async()` 的原始返回值 `Result<IAsyncOperation<bool>, Error>`。
    fn run_op(op: windows::core::Result<IAsyncOperation<bool>>) -> Result<(), String> {
        let ok = op
            .map_err(|e| e.to_string())?
            .get()
            .map_err(|e| format!("媒体操作失败: {}", e))?;
        if ok {
            Ok(())
        } else {
            Err("播放器拒绝或暂不支持该媒体操作".to_string())
        }
    }

    pub fn control_media_sync(action: &str, value: Option<f64>) -> Result<(), String> {
        match action {
            "volume_up" => {
                unsafe {
                    keybd_event(VK_VOLUME_UP, 0, KEYBD_EVENT_FLAGS(0), 0);
                    keybd_event(VK_VOLUME_UP, 0, KEYBD_EVENT_FLAGS(2), 0);
                }
                return Ok(());
            }
            "volume_down" => {
                unsafe {
                    keybd_event(VK_VOLUME_DOWN, 0, KEYBD_EVENT_FLAGS(0), 0);
                    keybd_event(VK_VOLUME_DOWN, 0, KEYBD_EVENT_FLAGS(2), 0);
                }
                return Ok(());
            }
            _ => {}
        }

        let session = current_session().map_err(|e| format!("无媒体会话: {}", e))?;
        match action {
            "play" => run_op(session.TryPlayAsync()),
            "pause" => run_op(session.TryPauseAsync()),
            "stop" => run_op(session.TryStopAsync()),
            "play_pause" => run_op(session.TryTogglePlayPauseAsync()),
            "next" => run_op(session.TrySkipNextAsync()),
            "prev" => run_op(session.TrySkipPreviousAsync()),
            "ff" => run_op(session.TryFastForwardAsync()),
            "rewind" => run_op(session.TryRewindAsync()),
            "seek" => {
                let ticks = (value.unwrap_or(0.0) * 10_000_000.0) as i64;
                run_op(session.TryChangePlaybackPositionAsync(ticks))
            }
            "rate" => run_op(session.TryChangePlaybackRateAsync(value.unwrap_or(1.0))),
            "shuffle" => run_op(session.TryChangeShuffleActiveAsync(value.unwrap_or(0.0) != 0.0)),
            "repeat" => {
                let mode = decode_repeat_mode(value.unwrap_or(0.0) as i32);
                run_op(session.TryChangeAutoRepeatModeAsync(mode))
            }
            _ => Err("未知媒体操作".into()),
        }
    }

    pub fn clean_app_name(id: &str) -> String {
        // 1. 去掉 !App 等入口标识
        let mut name = id.split('!').next().unwrap_or(id);
        // 2. 去掉 UWP 的哈希后缀（如 _8wekyb3d8bbwe）
        if let Some(pos) = name.rfind('_') {
            let tail = &name[pos+1..];
            if tail.len() == 13 && tail.chars().all(|c| c.is_alphanumeric()) {
                name = &name[..pos];
            }
        }
        // 3. 去掉 .exe 结尾
        if name.to_lowercase().ends_with(".exe") {
            name = &name[..name.len() - 4];
        }
        // 4. 如果是 com. 开头，去掉 com.
        let mut name_str = name.to_string();
        if name_str.starts_with("com.") {
            name_str = name_str["com.".len()..].to_string();
        }
        // 5. 常见多媒体软件友好映射
        let lower = name_str.to_lowercase();
        if lower.contains("netease.cloudmusic") || lower.contains("cloudmusic") {
            "网易云音乐".to_string()
        } else if lower.contains("qqmusic") {
            "QQ音乐".to_string()
        } else if lower.contains("spotify") {
            "Spotify".to_string()
        } else if lower.contains("zunemusic") {
            "Windows 媒体播放器".to_string()
        } else if lower.contains("chrome") {
            "谷歌浏览器".to_string()
        } else if lower.contains("msedge") {
            "微软Edge浏览器".to_string()
        } else if lower.contains("firefox") {
            "火狐浏览器".to_string()
        } else {
            name_str
        }
    }

    pub fn get_media_sessions_sync() -> Result<Vec<(String, String)>, String> {
        let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .map_err(|e| e.to_string())?
            .get()
            .map_err(|e| e.to_string())?;
        let sessions = mgr.GetSessions().map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        for i in 0..sessions.Size().unwrap_or(0) {
            if let Ok(s) = sessions.GetAt(i) {
                if let Ok(id) = s.SourceAppUserModelId() {
                    let raw_id = id.to_string();
                    let clean = clean_app_name(&raw_id);
                    list.push((raw_id, clean));
                }
            }
        }
        Ok(list)
    }

    pub fn set_active_media_session_sync(app_id: Option<String>) -> Result<(), String> {
        if let Ok(mut guard) = TARGET_APP_ID.write() {
            *guard = app_id;
            Ok(())
        } else {
            Err("写入全局会话锁失败".to_string())
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn repeat_mode_roundtrip_is_symmetric() {
            for code in [0, 1, 2] {
                let decoded = decode_repeat_mode(code);
                assert_eq!(encode_repeat_mode(decoded), code);
            }
        }
    }
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn get_media_info() -> Result<media_impl::MediaInfo, String> {
    tokio::task::spawn_blocking(media_impl::get_media_info_sync)
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn get_media_info() -> Result<serde_json::Value, String> {
    Err("媒体控制仅支持 Windows".into())
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn control_media(
    action: String,
    value: Option<f64>,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || media_impl::control_media_sync(&action, value))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn control_media(
    action: String,
    value: Option<f64>,
) -> Result<(), String> {
    let _ = (action, value);
    Err("媒体控制仅支持 Windows".into())
}

// 说明：底层命令原语 run_command / run_powershell 已移除，
// 网页不再能直接执行任意命令；改由插件宿主命令（见 commands::plugin_host）声明式暴露。

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn get_media_sessions() -> Result<Vec<(String, String)>, String> {
    tokio::task::spawn_blocking(media_impl::get_media_sessions_sync)
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn get_media_sessions() -> Result<Vec<(String, String)>, String> {
    Err("仅支持 Windows".into())
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn set_active_media_session(app_id: Option<String>) -> Result<(), String> {
    tokio::task::spawn_blocking(move || media_impl::set_active_media_session_sync(app_id))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn set_active_media_session(app_id: Option<String>) -> Result<(), String> {
    let _ = app_id;
    Err("仅支持 Windows".into())
}

#[tauri::command]
pub async fn open_config_folder(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let config_dir = tokio::task::spawn_blocking(crate::config::config_dir)
        .await
        .map_err(|e| format!("获取配置目录任务失败: {}", e))?;
    if let Some(path_str) = config_dir.to_str() {
        app_handle
            .opener()
            .open_path(path_str, None::<&str>)
            .map_err(|e| format!("打开配置目录失败: {}", e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_filename_cleans_windows_illegal_chars() {
        assert_eq!(sanitize_filename("a<b>c:d\"e/f\\g|h?i*j"), "a_b_c_d_e_f_g_h_i_j");
        assert_eq!(sanitize_filename("  ...  "), "app");
        assert_eq!(sanitize_filename("期末题库'v1"), "期末题库'v1");
        assert_eq!(escape_ps_single_quoted("a'b'c"), "a''b''c");
    }
}
