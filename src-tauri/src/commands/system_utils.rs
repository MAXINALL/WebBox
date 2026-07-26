use tauri::State;
use tokio::sync::Mutex;
use crate::config::AppConfig;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

pub fn run_powershell_script(script: &str) -> std::io::Result<std::process::Output> {
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(&["-NoProfile", "-Command", script]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    cmd.output()
}

#[tauri::command]
pub fn send_notification(title: String, body: String) -> Result<(), String> {
    let script = format!(
        "[void] [System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms'); \
         $icon = New-Object System.Windows.Forms.NotifyIcon; \
         $icon.Icon = [System.Drawing.SystemIcons]::Information; \
         $icon.BalloonTipTitle = '{}'; \
         $icon.BalloonTipText = '{}'; \
         $icon.Visible = $true; \
         $icon.ShowBalloonTip(10000);",
        title.replace("'", "''"),
        body.replace("'", "''")
    );
    let _ = run_powershell_script(&script)
        .map_err(|e| format!("启动 powershell 发送通知失败: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn create_desktop_shortcut(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    let cfg = config.lock().await;
    let app = cfg.apps.iter().find(|a| a.id == id)
        .ok_or_else(|| format!("找不到应用: {}", id))?;

    let exe_path = std::env::current_exe()
        .map_err(|e| format!("无法获取当前可执行文件路径: {}", e))?;
    let desktop_dir = dirs::desktop_dir()
        .ok_or_else(|| "无法获取桌面目录路径".to_string())?;

    let shortcut_path = desktop_dir.join(format!("{}.lnk", app.name));
    let target_path = exe_path.to_string_lossy().to_string();
    let arguments = format!("--open-app {}", id);

    let script = format!(
        "$WshShell = New-Object -ComObject WScript.Shell; \
         $Shortcut = $WshShell.CreateShortcut('{}'); \
         $Shortcut.TargetPath = '{}'; \
         $Shortcut.Arguments = '{}'; \
         $Shortcut.Save()",
        shortcut_path.to_string_lossy(),
        target_path,
        arguments
    );

    let output = run_powershell_script(&script)
        .map_err(|e| format!("无法启动 powershell 创建快捷方式: {}", e))?;

    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!("创建快捷方式失败: {}", err_msg));
    }

    Ok(())
}

#[tauri::command]
pub fn set_always_on_top(window: tauri::Window, value: bool) -> Result<(), String> {
    window.set_always_on_top(value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_window_size(window: tauri::Window, width: f64, height: f64) -> Result<(), String> {
    window.set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height))).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_window_position(window: tauri::Window, x: f64, y: f64) -> Result<(), String> {
    window.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x, y))).map_err(|e| e.to_string())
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
      remove: async (filename) => invoke('remove_shared_data', { filename }),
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
          const decoded = atob(rawParams);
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
      playPause: async () => invoke('control_media', { action: 'play_pause' }),
      prev: async () => invoke('control_media', { action: 'prev' }),
      next: async () => invoke('control_media', { action: 'next' }),
      volumeUp: async () => invoke('control_media', { action: 'volume_up' }),
      volumeDown: async () => invoke('control_media', { action: 'volume_down' }),
      control: async (action) => invoke('control_media', { action })
    },
    system: {
      run: async (program, args) => invoke('run_command', { program, args: args || [] }),
      powershell: async (script) => invoke('run_powershell', { script })
    },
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
                                main: Option<String>,
                                name: String,
                            }
                            if let Ok(manifest) = serde_json::from_str::<Manifest>(&manifest_content) {
                                if disabled_plugins.contains(&manifest.name) {
                                    continue;
                                }
                                let main_filename = manifest.main.unwrap_or_else(|| "index.js".to_string());
                                let main_path = path.join(main_filename);
                                if main_path.exists() {
                                    if let Ok(js_content) = std::fs::read_to_string(&main_path) {
                                        script.push_str(&format!(
                                            "\ntry {{\n  (function(WebBox, exports) {{\n{}\n  }})(window.createPluginSandbox(window.WebBox, '{}'), window.WebBoxPlugins['{}'] = {{}});\n}} catch (e) {{\n  console.error('[WebBox] 加载/执行插件 {} 失败:', e);\n}}\n",
                                            js_content,
                                            manifest.name,
                                            manifest.name,
                                            manifest.name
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

#[tauri::command]
pub fn control_media(action: String) -> Result<(), String> {
    let key = match action.as_str() {
        "play_pause" => "[char]179",
        "prev" => "[char]177",
        "next" => "[char]176",
        "volume_up" => "[char]175",
        "volume_down" => "[char]174",
        _ => return Err("未知的媒体控制指令".to_string()),
    };
    let script = format!(
        "$wsh = New-Object -ComObject WScript.Shell; $wsh.SendKeys({})",
        key
    );
    let output = run_powershell_script(&script)
        .map_err(|e| format!("执行 PowerShell 失败: {}", e))?;
    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!("媒体控制失败: {}", err_msg));
    }
    Ok(())
}

/// 通用命令执行原语：运行任意可执行程序并返回其输出。
/// program 为可执行文件名/路径，args 为参数列表。
/// 返回 stdout（若进程失败则返回包含退出码与 stderr 的错误）。
#[tauri::command]
pub fn run_command(program: String, args: Vec<String>) -> Result<String, String> {
    let mut cmd = std::process::Command::new(&program);
    cmd.args(&args);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let output = cmd
        .output()
        .map_err(|e| format!("启动进程 '{}' 失败: {}", program, e))?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.success() {
        Ok(stdout)
    } else {
        let code = output.status.code().map(|c| c.to_string()).unwrap_or_else(|| "未知".to_string());
        Err(format!("进程退出码 {}: {}{}", code, stdout, stderr))
    }
}

/// 通用 PowerShell 执行原语：执行一段 PowerShell 脚本并返回标准输出。
/// 已强制 UTF-8 输出编码，便于读取含中文的数据（如歌曲名/歌手名）。
#[tauri::command]
pub fn run_powershell(script: String) -> Result<String, String> {
    // 强制 UTF-8，避免中文输出乱码
    let full = format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; {}",
        script
    );
    let output = run_powershell_script(&full)
        .map_err(|e| format!("执行 PowerShell 失败: {}", e))?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if output.status.success() {
        Ok(stdout)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        Err(format!("PowerShell 执行失败: {}{}", stdout, stderr))
    }
}
