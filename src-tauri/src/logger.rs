use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LogConfig {
    pub enabled: bool,
    pub level: String, // "debug", "info", "warn", "error"
}

impl Default for LogConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            level: "info".to_string(),
        }
    }
}

static CURRENT_LOG_CONFIG: Mutex<Option<LogConfig>> = Mutex::new(None);
static LOG_WRITE_LOCK: Mutex<()> = Mutex::new(());

fn get_log_dir() -> PathBuf {
    let dir = crate::config::config_dir().join("logs");
    if !dir.exists() {
        let _ = fs::create_dir_all(&dir);
    }
    dir
}

fn get_log_file_path() -> PathBuf {
    get_log_dir().join("webbox.log")
}

fn get_log_config_path() -> PathBuf {
    crate::config::config_dir().join("log_config.json")
}

fn level_to_weight(level: &str) -> u8 {
    match level.to_lowercase().as_str() {
        "debug" => 1,
        "info" => 2,
        "warn" | "warning" => 3,
        "error" => 4,
        _ => 2,
    }
}

pub fn get_active_config() -> LogConfig {
    let mut lock = CURRENT_LOG_CONFIG.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(ref cfg) = *lock {
        return cfg.clone();
    }

    let config_path = get_log_config_path();
    let cfg = if config_path.exists() {
        match fs::read_to_string(&config_path) {
            Ok(content) => serde_json::from_str(&content).unwrap_or_default(),
            Err(_) => LogConfig::default(),
        }
    } else {
        let default_cfg = LogConfig::default();
        if let Ok(content) = serde_json::to_string_pretty(&default_cfg) {
            let _ = fs::write(&config_path, content);
        }
        default_cfg
    };

    *lock = Some(cfg.clone());
    cfg
}

pub fn log_message(level: &str, target: &str, message: &str) {
    let cfg = get_active_config();
    if !cfg.enabled {
        return;
    }

    let current_weight = level_to_weight(level);
    let configured_weight = level_to_weight(&cfg.level);

    if current_weight < configured_weight {
        return;
    }

    let now = Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
    let log_line = format!("[{}] [{}] [{}] {}\n", now, level.to_uppercase(), target, message);

    let _guard = LOG_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let log_path = get_log_file_path();

    // 控制日志文件大小上限为 5MB，超出时自动重命名备份
    if let Ok(meta) = fs::metadata(&log_path) {
        if meta.len() > 5 * 1024 * 1024 {
            let backup_path = get_log_dir().join("webbox.prev.log");
            let _ = fs::rename(&log_path, backup_path);
        }
    }

    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(log_path) {
        let _ = file.write_all(log_line.as_bytes());
    }
}

#[tauri::command]
pub async fn get_log_settings() -> Result<LogConfig, String> {
    tokio::task::spawn_blocking(get_active_config)
        .await
        .map_err(|e| format!("读取日志配置任务失败: {}", e))
}

#[tauri::command]
pub async fn update_log_settings(enabled: bool, level: String) -> Result<LogConfig, String> {
    tokio::task::spawn_blocking(move || {
        let new_cfg = LogConfig { enabled, level };
        let config_path = get_log_config_path();

        if let Ok(content) = serde_json::to_string_pretty(&new_cfg) {
            fs::write(&config_path, content).map_err(|e| format!("保存日志配置失败: {}", e))?;
        }

        let mut lock = CURRENT_LOG_CONFIG.lock().unwrap_or_else(|e| e.into_inner());
        *lock = Some(new_cfg.clone());
        drop(lock);

        log_message("info", "LOG_SYSTEM", &format!("日志配置已更新: 启用={}, 级别={}", enabled, new_cfg.level));
        Ok(new_cfg)
    })
    .await
    .map_err(|e| format!("更新日志配置任务失败: {}", e))?
}

#[tauri::command]
pub async fn get_logs(lines: Option<usize>) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        let _guard = LOG_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let log_path = get_log_file_path();
        if !log_path.exists() {
            return Ok(Vec::new());
        }

        let limit = lines.unwrap_or(150);
        let file = File::open(log_path).map_err(|e| format!("打开日志文件失败: {}", e))?;
        let reader = BufReader::new(file);

        let all_lines: Vec<String> = reader.lines().filter_map(Result::ok).collect();
        let total = all_lines.len();

        if total <= limit {
            Ok(all_lines)
        } else {
            Ok(all_lines[total - limit..].to_vec())
        }
    })
    .await
    .map_err(|e| format!("读取日志任务失败: {}", e))?
}

#[tauri::command]
pub async fn clear_logs() -> Result<(), String> {
    tokio::task::spawn_blocking(|| {
        let _guard = LOG_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let log_path = get_log_file_path();
        if log_path.exists() {
            fs::write(log_path, "").map_err(|e| format!("清空日志失败: {}", e))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("清空日志任务失败: {}", e))?
}

#[tauri::command]
pub async fn open_logs_folder(app_handle: tauri::AppHandle) -> Result<(), String> {
    let log_dir = tokio::task::spawn_blocking(get_log_dir)
        .await
        .map_err(|e| format!("准备日志目录任务失败: {}", e))?;
    if let Some(path_str) = log_dir.to_str() {
        app_handle
            .opener()
            .open_path(path_str, None::<&str>)
            .map_err(|e| format!("打开日志目录失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn log_client_message(level: String, message: String, stack: Option<String>) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let full_msg = if let Some(s) = stack {
            format!("{}\nStack trace: {}", message, s)
        } else {
            message
        };
        log_message(&level, "FRONTEND", &full_msg);
    })
    .await
    .map_err(|e| format!("写入前端日志任务失败: {}", e))?;
    Ok(())
}
