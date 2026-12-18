use std::collections::HashMap;
use std::path::Path;
use std::sync::OnceLock;
use axum::{
    body::Body,
    extract::State as AxumState,
    http::{header, HeaderValue, Request, StatusCode},
    middleware::Next,
    response::Response,
};
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio::task::JoinHandle;

pub struct RunningApp {
    pub id: String,
    pub port: u16,
    pub url: String,                                       // "http://127.0.0.1:{port}"
    pub handle: JoinHandle<()>,                            // Tokio 任务句柄，用于等待与回收
    pub shutdown_tx: Option<tokio::sync::oneshot::Sender<()>>, // 优雅停机通知通道，确保 TcpListener 释放
    pub lan_shared: bool,                                  // 局域网共享开启时绑定 0.0.0.0 并保持后台常驻
}

pub async fn stop_running_app(mut app: RunningApp) {
    if let Some(tx) = app.shutdown_tx.take() {
        let _ = tx.send(());
    }
    if tokio::time::timeout(std::time::Duration::from_millis(500), &mut app.handle)
        .await
        .is_err()
    {
        app.handle.abort();
        let _ = (&mut app.handle).await;
    }
}

#[derive(Clone)]
struct ServerState {
    app_handle: tauri::AppHandle,
    lan_shared: bool,
}

/// 全局运行状态，用 Mutex 包装后注入 Tauri State
pub struct ServerManager {
    pub running: tokio::sync::Mutex<HashMap<String, RunningApp>>,
    pub window_epochs: tokio::sync::Mutex<HashMap<String, u64>>,
}

impl ServerManager {
    pub fn new() -> Self {
        Self {
            running: tokio::sync::Mutex::new(HashMap::new()),
            window_epochs: tokio::sync::Mutex::new(HashMap::new()),
        }
    }
}

pub async fn spawn_server(
    path: &str,
    entry: &str,
    requested_port: u16,
    lan_shared: bool,
    app_handle: tauri::AppHandle,
) -> Result<(u16, JoinHandle<()>, tokio::sync::oneshot::Sender<()>), String> {
    use std::net::SocketAddr;

    let host = if lan_shared { "0.0.0.0" } else { "127.0.0.1" };
    let bind_addr: SocketAddr = format!("{}:{}", host, requested_port)
        .parse()
        .map_err(|e| format!("解析绑定地址失败: {}", e))?;

    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .map_err(|e| format!("绑定套接字失败 {}: {}", bind_addr, e))?;

    let port = listener
        .local_addr()
        .map_err(|e| format!("无法获取端口: {}", e))?
        .port();

    crate::logger::log_message(
        "info",
        "APP_SERVER",
        &format!("TCP 监听建立: {:?} (lan_shared={})", listener.local_addr(), lan_shared),
    );

    let serve_dir = tower_http::services::ServeDir::new(path)
        .fallback(tower_http::services::ServeFile::new(Path::new(path).join(entry)));

    let state = ServerState {
        app_handle,
        lan_shared,
    };

    let router = axum::Router::new()
        .route("/api/invoke", axum::routing::post(handle_http_invoke))
        .with_state(state)
        .fallback_service(serve_dir)
        .layer(axum::middleware::from_fn(inject_bridge))
        .layer(axum::middleware::from_fn(print_request_log));

    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    let handle = tokio::spawn(async move {
        let server = axum::serve(listener, router).with_graceful_shutdown(async move {
            let _ = shutdown_rx.await;
        });
        if let Err(e) = server.await {
            crate::logger::log_message("error", "APP_SERVER", &format!("Axum 服务异常退出: {:?}", e));
        }
    });

    Ok((port, handle, shutdown_tx))
}

pub fn get_local_ip() -> Option<String> {
    // UDP connect 仅查系统路由表不发包；补充私有网段目标以兼容无外网的纯内网环境
    for probe in ["8.8.8.8:80", "192.168.1.1:80", "10.0.0.1:80", "172.16.0.1:80"] {
        if let Ok(socket) = std::net::UdpSocket::bind("0.0.0.0:0") {
            if socket.connect(probe).is_ok() {
                if let Ok(addr) = socket.local_addr() {
                    let ip = addr.ip();
                    if !ip.is_loopback() && !ip.is_unspecified() {
                        return Some(ip.to_string());
                    }
                }
            }
        }
    }
    None
}

static LAN_BRIDGE_JS: OnceLock<String> = OnceLock::new();

fn get_lan_bridge_js() -> &'static str {
    LAN_BRIDGE_JS.get_or_init(|| {
        let icons_js = include_str!("./icons.js");
        include_str!("./lan_bridge.js").replace("{ICONS_JS}", icons_js)
    })
}

const MAX_INJECT_HTML_BYTES: usize = 5 * 1024 * 1024;

fn is_non_html_asset_path(req_path: &str) -> bool {
    let lower = req_path.to_ascii_lowercase();
    let last_seg = lower.rsplit('/').next().unwrap_or("");
    if let Some((_, ext)) = last_seg.rsplit_once('.') {
        !matches!(ext, "html" | "htm")
    } else {
        false
    }
}

/// 将真实 HTML 响应注入局域网桥接脚本（Tauri WebView 内含 __TAURI_INTERNALS__ 时脚本会自动跳过）。
async fn inject_bridge(req: Request<Body>, next: Next) -> Response<Body> {
    let req_path = req.uri().path().to_string();
    let response = next.run(req).await;

    let content_type = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if !content_type.contains("text/html") {
        return response;
    }

    // 缺失的静态资源（.ico/.js/.css/.png 等）被 ServeDir fallback 返回了入口 HTML 时，还原为 404
    if is_non_html_asset_path(&req_path) {
        let mut not_found = Response::new(Body::empty());
        *not_found.status_mut() = StatusCode::NOT_FOUND;
        return not_found;
    }

    let (parts, body) = response.into_parts();
    if let Some(len) = parts
        .headers
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<usize>().ok())
    {
        if len > MAX_INJECT_HTML_BYTES {
            return Response::from_parts(parts, body);
        }
    }

    let collected = match body.collect().await {
        Ok(c) => c.to_bytes(),
        Err(_) => return Response::from_parts(parts, Body::empty()),
    };
    if collected.len() > MAX_INJECT_HTML_BYTES {
        return Response::from_parts(parts, Body::from(collected));
    }

    let html = String::from_utf8_lossy(&collected);
    let injected_html = inject_bridge_tag(&html);
    let body_bytes = injected_html.into_bytes();
    let body_len = body_bytes.len();
    let mut new_resp = Response::new(Body::from(body_bytes));
    *new_resp.status_mut() = parts.status;
    *new_resp.headers_mut() = parts.headers;
    if let Ok(len) = HeaderValue::from_str(&body_len.to_string()) {
        new_resp.headers_mut().insert(header::CONTENT_LENGTH, len);
    }
    new_resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-cache, must-revalidate"),
    );
    new_resp.headers_mut().remove(header::ETAG);
    new_resp.headers_mut().remove(header::LAST_MODIFIED);
    new_resp
}

fn find_ascii_case_insensitive(haystack: &str, needle: &str) -> Option<usize> {
    let h = haystack.as_bytes();
    let n = needle.as_bytes();
    if n.is_empty() || h.len() < n.len() {
        return None;
    }
    h.windows(n.len()).position(|w| w.eq_ignore_ascii_case(n))
}

fn inject_bridge_tag(html: &str) -> String {
    let tag = format!(
        "<script>/* __webbox_lan_bridge_inline__ */\n{}\n</script>",
        get_lan_bridge_js()
    );
    if let Some(pos) = find_ascii_case_insensitive(html, "</head>") {
        let mut s = String::with_capacity(html.len() + tag.len());
        s.push_str(&html[..pos]);
        s.push_str(&tag);
        s.push_str(&html[pos..]);
        s
    } else if let Some(pos) = find_ascii_case_insensitive(html, "<body") {
        let mut s = String::with_capacity(html.len() + tag.len());
        s.push_str(&html[..pos]);
        s.push_str(&tag);
        s.push_str(&html[pos..]);
        s
    } else {
        format!("{}{}", tag, html)
    }
}

#[derive(Deserialize)]
struct InvokeRequest {
    cmd: String,
    args: serde_json::Value,
}

#[derive(Serialize)]
struct InvokeResponse {
    success: bool,
    data: Option<serde_json::Value>,
    error: Option<String>,
}

/// 局域网（HTTP API）允许调用的后端指令白名单。
const LAN_ALLOWED_COMMANDS: &[&str] = &[
    "list_plugins",
    "get_plugin_script",
    "write_shared_data",
    "read_shared_data",
    "list_shared_data",
    "remove_shared_data",
    "shared_data_exists",
    "send_notification",
    "control_media",
    "get_media_info",
    "get_media_sessions",
    "set_active_media_session",
    "invoke_plugin_command",
];

async fn handle_http_invoke(
    AxumState(state): AxumState<ServerState>,
    axum::Json(payload): axum::Json<InvokeRequest>,
) -> axum::Json<InvokeResponse> {
    if !state.lan_shared {
        return axum::Json(InvokeResponse {
            success: false,
            data: None,
            error: Some("当前应用未开启局域网分享".to_string()),
        });
    }

    if !LAN_ALLOWED_COMMANDS.contains(&payload.cmd.as_str()) {
        return axum::Json(InvokeResponse {
            success: false,
            data: None,
            error: Some(format!("不支持的局域网调用指令: {}", payload.cmd)),
        });
    }

    let result: Result<serde_json::Value, String> = match payload.cmd.as_str() {
        "list_plugins" => {
            let disabled = tokio::task::spawn_blocking(crate::commands::read_disabled_plugins_sync)
                .await
                .unwrap_or_default();
            crate::commands::list_plugins().await.map(|list| {
                let sanitized = list
                    .into_iter()
                    .filter(|item| {
                        let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        !disabled.iter().any(|d| d == name)
                    })
                    .map(|mut item| {
                        if let Some(obj) = item.as_object_mut() {
                            obj.remove("_dir");
                        }
                        item
                    })
                    .collect();
                serde_json::Value::Array(sanitized)
            })
        }
        "get_plugin_script" => {
            #[derive(Deserialize)]
            struct Args {
                name: String,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => {
                    if let Err(err) = crate::commands::validate_plugin_name(&args.name) {
                        Err(err)
                    } else {
                        let disabled = tokio::task::spawn_blocking(crate::commands::read_disabled_plugins_sync)
                            .await
                            .unwrap_or_default();
                        if disabled.iter().any(|d| d == &args.name) {
                            Err("该插件已禁用".to_string())
                        } else {
                            crate::commands::get_plugin_script(args.name)
                                .await
                                .map(serde_json::Value::String)
                        }
                    }
                }
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "write_shared_data" => {
            #[derive(Deserialize)]
            struct Args {
                filename: String,
                content: String,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::write_shared_data_lan(args.filename, args.content)
                    .await
                    .map(|_| {
                        let _ = state.app_handle.emit("webbox://dashboard-updated", ());
                        serde_json::Value::Null
                    }),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "read_shared_data" => {
            #[derive(Deserialize)]
            struct Args {
                filename: String,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::read_shared_data_lan(args.filename)
                    .await
                    .map(|opt| serde_json::to_value(&opt).unwrap_or(serde_json::Value::Null)),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "list_shared_data" => {
            #[derive(Deserialize)]
            struct Args {
                subdir: Option<String>,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::list_shared_data_lan(args.subdir)
                    .await
                    .map(|list| serde_json::to_value(&list).unwrap_or(serde_json::Value::Null)),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "remove_shared_data" => {
            #[derive(Deserialize)]
            struct Args {
                filename: String,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::remove_shared_data_lan(args.filename)
                    .await
                    .map(|_| {
                        let _ = state.app_handle.emit("webbox://dashboard-updated", ());
                        serde_json::Value::Null
                    }),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "shared_data_exists" => {
            #[derive(Deserialize)]
            struct Args {
                filename: String,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::shared_data_exists_lan(args.filename)
                    .await
                    .map(serde_json::Value::Bool),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "send_notification" => {
            #[derive(Deserialize)]
            struct Args {
                title: String,
                body: String,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::send_notification(args.title, args.body)
                    .await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "control_media" => {
            #[derive(Deserialize)]
            struct Args {
                action: String,
                #[serde(default)]
                value: Option<f64>,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::control_media(args.action, args.value)
                    .await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "get_media_info" => crate::commands::get_media_info()
            .await
            .map(|info| serde_json::to_value(&info).unwrap_or(serde_json::Value::Null)),
        "invoke_plugin_command" => {
            #[derive(Deserialize)]
            struct Args {
                plugin: String,
                command: String,
                #[serde(default)]
                params: serde_json::Value,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(a) => crate::commands::invoke_plugin_command(a.plugin, a.command, a.params).await,
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "get_media_sessions" => crate::commands::get_media_sessions()
            .await
            .map(|list| serde_json::to_value(&list).unwrap_or(serde_json::Value::Null)),
        "set_active_media_session" => {
            #[derive(Deserialize)]
            struct Args {
                #[serde(rename = "appId")]
                app_id: Option<String>,
            }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::set_active_media_session(args.app_id)
                    .await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        _ => Err(format!("不支持的局域网调用指令: {}", payload.cmd)),
    };

    match result {
        Ok(data) => axum::Json(InvokeResponse {
            success: true,
            data: Some(data),
            error: None,
        }),
        Err(err) => axum::Json(InvokeResponse {
            success: false,
            data: None,
            error: Some(err),
        }),
    }
}

async fn print_request_log(req: Request<Body>, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let response = next.run(req).await;
    crate::logger::log_message(
        "debug",
        "HTTP",
        &format!("{} {} -> {}", method, path, response.status()),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_local_ip() {
        let ip = get_local_ip();
        println!("Detected Local IP: {:?}", ip);
    }

    #[test]
    fn inject_bridge_tag_handles_case_and_doctype() {
        let html = "<!DOCTYPE html><HTML><HEAD><title>A</title></HEAD><body>hi</body></HTML>";
        let out = inject_bridge_tag(html);
        assert!(out.starts_with("<!DOCTYPE html>"));
        assert!(out.contains("__webbox_lan_bridge_inline__"));
        let head_end = out.find("</HEAD>").unwrap();
        let script_pos = out.find("__webbox_lan_bridge_inline__").unwrap();
        assert!(script_pos < head_end);
    }

    #[test]
    fn non_html_asset_detection() {
        assert!(!is_non_html_asset_path("/"));
        assert!(!is_non_html_asset_path("/about"));
        assert!(!is_non_html_asset_path("/index.html"));
        assert!(!is_non_html_asset_path("/page.HTM"));
        assert!(is_non_html_asset_path("/favicon.ico"));
        assert!(is_non_html_asset_path("/assets/missing.js"));
    }
}
