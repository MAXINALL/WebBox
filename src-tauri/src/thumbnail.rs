use std::path::PathBuf;
use crate::config;

/// 获取缩略图的文件系统路径
pub fn thumbnail_path(id: &str) -> PathBuf {
    config::thumbnails_dir().join(format!("{}.png", id))
}
