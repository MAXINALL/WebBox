use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

static CONFIG_FILE_LOCK: Mutex<()> = Mutex::new(());
static CONFIG_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Deserialize, Clone)]
pub struct AppConfig {
    pub version: u32,
    pub apps: Vec<AppMeta>,
    #[serde(default)]
    pub custom_categories: Vec<String>,
    #[serde(default = "default_startup_category")]
    pub default_category: String,
    #[serde(default)]
    pub global_backup_dir: Option<String>,
    #[serde(default)]
    pub global_backup_enabled: Option<bool>,
    #[serde(default)]
    pub theme: Option<String>,
}

fn default_startup_category() -> String {
    "全部".to_string()
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            version: 1,
            apps: Vec::new(),
            custom_categories: Vec::new(),
            default_category: "全部".to_string(),
            global_backup_dir: None,
            global_backup_enabled: Some(false),
            theme: Some("light".to_string()),
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct AppMeta {
    pub id: String,              // nanoid 8位
    pub name: String,
    pub path: String,            // 绝对路径
    pub entry: String,           // 入口文件名，默认 "index.html"
    pub created_at: DateTime<Utc>,
    pub tags: Vec<String>,
    pub thumbnail: Option<String>,  // 缩略图文件名，存在 thumbnails/ 下
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub backup_enabled: Option<bool>,
    #[serde(default)]
    pub backup_dir: Option<String>,
    #[serde(default)]
    pub backup_freq: Option<String>,
    #[serde(default)]
    pub window_width: Option<f64>,
    #[serde(default)]
    pub window_height: Option<f64>,
    #[serde(default)]
    pub window_x: Option<i32>,
    #[serde(default)]
    pub window_y: Option<i32>,
    #[serde(default)]
    pub window_maximized: Option<bool>,
    #[serde(default)]
    pub pinned: Option<bool>,
}

pub fn validate_app_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!("非法应用 ID: {}", id));
    }
    Ok(())
}

pub fn config_dir() -> PathBuf {
    let mut path = dirs::config_dir()
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(std::env::temp_dir);
    path.push("local-web-manager");
    if !path.exists() {
        std::fs::create_dir_all(&path).ok();
    }
    path
}

pub fn config_path() -> PathBuf {
    config_dir().join("apps.json")
}

pub fn thumbnails_dir() -> PathBuf {
    let path = config_dir().join("thumbnails");
    if !path.exists() {
        std::fs::create_dir_all(&path).ok();
    }
    path
}

pub fn load_config() -> Result<AppConfig, String> {
    let _lock = CONFIG_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = config_path();
    let bak_path = path.with_extension("json.bak");

    if !path.exists() {
        if bak_path.exists() {
            if let Ok(content) = std::fs::read_to_string(&bak_path) {
                if let Ok(config) = serde_json::from_str::<AppConfig>(&content) {
                    let _ = std::fs::write(&path, &content);
                    return Ok(config);
                }
            }
        }
        let mut default_config = AppConfig::default();
        default_config.version = 1;
        return Ok(default_config);
    }

    match std::fs::read_to_string(&path) {
        Ok(content) => match serde_json::from_str::<AppConfig>(&content) {
            Ok(config) => Ok(config),
            Err(e) => {
                if bak_path.exists() {
                    if let Ok(bak_content) = std::fs::read_to_string(&bak_path) {
                        if let Ok(config) = serde_json::from_str::<AppConfig>(&bak_content) {
                            let corrupted_path = path.with_extension("json.corrupted");
                            let _ = std::fs::rename(&path, &corrupted_path);
                            let _ = std::fs::write(&path, &bak_content);
                            return Ok(config);
                        }
                    }
                }
                Err(format!("主配置文件和备份文件均解析失败，已保留原文件以防数据丢失: {}", e))
            }
        },
        Err(e) => Err(format!("无法读取配置文件: {}", e)),
    }
}

pub fn save_config(config: &AppConfig) -> Result<(), String> {
    let _lock = CONFIG_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = config_path();
    let bak_path = path.with_extension("json.bak");
    let seq = CONFIG_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = path
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join(format!("apps.json.{}.{}.tmp", std::process::id(), seq));

    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("序列化配置失败: {}", e))?;

    std::fs::write(&tmp_path, &json)
        .map_err(|e| format!("写入临时配置失败: {}", e))?;

    if path.exists() {
        if let Ok(old_content) = std::fs::read_to_string(&path) {
            if serde_json::from_str::<AppConfig>(&old_content).is_ok() {
                let _ = std::fs::write(&bak_path, old_content);
            }
        }
    }

    if let Err(e) = std::fs::rename(&tmp_path, &path) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!("原子更新配置失败: {}", e));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_id_validation() {
        assert!(validate_app_id("fullscreen-clock").is_ok());
        assert!(validate_app_id("studyloop_desk").is_ok());
        assert!(validate_app_id("").is_err());
        assert!(validate_app_id(".").is_err());
        assert!(validate_app_id("..").is_err());
        assert!(validate_app_id("../evil").is_err());
        assert!(validate_app_id("a/b").is_err());
        assert!(validate_app_id("a\\b").is_err());
    }
}
