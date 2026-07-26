use std::path::PathBuf;
use crate::config;

#[cfg(target_os = "windows")]
#[allow(dead_code)]
fn raw_to_bmp(width: u32, height: u32, pixels: &[u8]) -> Vec<u8> {
    // 裁剪比例：四周切去 5%，以消除窗口外阴影黑边和标题栏
    let crop_w = (width as f32 * 0.05) as u32;
    let crop_h = (height as f32 * 0.05) as u32;

    let new_width = width - crop_w * 2;
    let new_height = height - crop_h * 2;

    let pixel_data_size = (new_width * new_height * 4) as usize;
    let file_size = 54 + pixel_data_size;
    let mut bmp = Vec::with_capacity(file_size);

    // --- BMP File Header (14 bytes) ---
    bmp.extend_from_slice(b"BM"); // Signature
    bmp.extend_from_slice(&(file_size as u32).to_le_bytes()); // File size
    bmp.extend_from_slice(&0u32.to_le_bytes()); // Reserved
    bmp.extend_from_slice(&54u32.to_le_bytes()); // Pixel data offset

    // --- BMP Info Header (40 bytes) ---
    bmp.extend_from_slice(&40u32.to_le_bytes()); // Header size
    bmp.extend_from_slice(&(new_width as i32).to_le_bytes()); // Width
    // Height is negative to specify top-down DIB (origin at top-left)
    bmp.extend_from_slice(&(-(new_height as i32)).to_le_bytes()); // Height
    bmp.extend_from_slice(&1u16.to_le_bytes()); // Planes
    bmp.extend_from_slice(&32u16.to_le_bytes()); // Bits per pixel (32-bit RGBA)
    bmp.extend_from_slice(&0u32.to_le_bytes()); // Compression (0 = BI_RGB)
    bmp.extend_from_slice(&(pixel_data_size as u32).to_le_bytes()); // Image size
    bmp.extend_from_slice(&2835u32.to_le_bytes()); // X pixels/meter (~72 DPI)
    bmp.extend_from_slice(&2835u32.to_le_bytes()); // Y pixels/meter
    bmp.extend_from_slice(&0u32.to_le_bytes()); // Colors
    bmp.extend_from_slice(&0u32.to_le_bytes()); // Important colors

    // --- Pixel Data ---
    // Extract cropped subgrid and swap channels (RGBA -> BGRA)
    for y in crop_h..(height - crop_h) {
        let row_start = (y * width + crop_w) as usize * 4;
        let row_end = (y * width + width - crop_w) as usize * 4;
        let row_pixels = &pixels[row_start..row_end];
        for chunk in row_pixels.chunks_exact(4) {
            let r = chunk[0];
            let g = chunk[1];
            let b = chunk[2];
            let a = chunk[3];
            bmp.push(b);
            bmp.push(g);
            bmp.push(r);
            bmp.push(a);
        }
    }
    bmp
}

#[cfg(target_os = "windows")]
#[allow(dead_code)]
pub fn capture_tauri_window(window: &tauri::WebviewWindow, path: PathBuf) -> Result<(), String> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    if let Ok(handle) = window.window_handle() {
        if let RawWindowHandle::Win32(win32_handle) = handle.as_raw() {
            let hwnd = win32_handle.hwnd.get() as isize;
            use win_screenshot::prelude::*;
            
            // capture the window using win-screenshot (defaults to WGC which is GPU-aware and robust)
            let buf = capture_window(hwnd)
                .map_err(|e| format!("截图捕获失败: {:?}", e))?;
            
            let bmp_bytes = raw_to_bmp(buf.width, buf.height, &buf.pixels);
            
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).ok();
            }
            
            std::fs::write(path, bmp_bytes)
                .map_err(|e| format!("保存截图失败: {}", e))?;
            return Ok(());
        }
    }
    Err("无法获取 Windows 窗口句柄".to_string())
}

#[cfg(not(target_os = "windows"))]
pub fn capture_tauri_window(_window: &tauri::WebviewWindow, _path: PathBuf) -> Result<(), String> {
    Err("当前平台不支持截图功能".to_string())
}

/// 获取缩略图的文件系统路径
pub fn thumbnail_path(id: &str) -> PathBuf {
    config::thumbnails_dir().join(format!("{}.png", id))
}
