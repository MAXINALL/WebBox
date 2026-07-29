use std::collections::HashMap;
use std::sync::OnceLock;
use tokio::task::JoinHandle;
use std::path::Path;
use serde::{Deserialize, Serialize};
use axum::{body::Body, http::Request, http::{header, HeaderValue}, middleware::Next, response::Response};
use http_body_util::BodyExt;


pub struct RunningApp {
    pub id: String,
    pub port: u16,
    pub url: String,            // "http://127.0.0.1:{port}"
    pub handle: JoinHandle<()>, // Tokio 任务句柄，用于精确销毁
}

/// 全局运行状态，用 Mutex 包装后注入 Tauri State
pub struct ServerManager {
    pub running: tokio::sync::Mutex<HashMap<String, RunningApp>>,
}

impl ServerManager {
    pub fn new() -> Self {
        Self {
            running: tokio::sync::Mutex::new(HashMap::new()),
        }
    }
}

pub async fn spawn_server(
    path: &str,
    entry: &str,
    requested_port: u16,
) -> Result<(u16, JoinHandle<()>), String> {
    use std::net::SocketAddr;

    let bind_addr: SocketAddr = format!("0.0.0.0:{}", requested_port)
        .parse()
        .map_err(|e| format!("解析绑定地址失败: {}", e))?;

    let listener = tokio::net::TcpListener::bind(&bind_addr).await
        .map_err(|e| format!("绑定套接字失败 {}: {}", bind_addr, e))?;

    let port = listener.local_addr()
        .map_err(|e| format!("无法获取端口: {}", e))?
        .port();

    println!("[WebBox Server Info] TCP 监听已成功在本地网卡建立，真实监听地址: {:?}", listener.local_addr());

    let serve_dir = tower_http::services::ServeDir::new(path)
        .fallback(tower_http::services::ServeFile::new(
            Path::new(path).join(entry),
        ));

    // ⚠️ axum 关键规则：`.layer()` 只作用于「在它之前已注册」的路由。
    // fallback_service（提供全部导入应用的静态 HTML）必须放在 .layer() 之前，
    // 否则 inject_bridge 不会作用到 HTML 上——这正是此前“脚本从未注入”的根因。
    let router = axum::Router::new()
        .route("/api/invoke", axum::routing::post(handle_http_invoke))
        .route("/_webbox_lan_bridge.js", axum::routing::get(serve_lan_bridge))
        .fallback_service(serve_dir)
        .layer(axum::middleware::from_fn(inject_bridge))
        .layer(axum::middleware::from_fn(print_request_log));

    println!("[WebBox Server Info] 正在向 Tokio 提交 Axum 异步服务托管任务...");
    let handle = tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            eprintln!("[WebBox Server Error] Axum 运行失败: {:?}", e);
        } else {
            println!("[WebBox Server Info] Axum 服务已正常退出");
        }
    });

    Ok((port, handle))
}

pub fn get_local_ip() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    socket.local_addr().ok().map(|addr| addr.ip().to_string())
}

// ── 局域网（浏览器直接访问）WebBox 桥接 ──
// 导入的应用被局域网/浏览器直接访问时，页面处于纯浏览器环境，没有 Tauri 运行时，
// 因此没有 window.__TAURI_INTERNALS__，也就没有 window.WebBox 与插件注入。
// 下列脚本在纯浏览器环境下构建一个用 fetch('/api/invoke') 作为后端的 window.WebBox
// 桥，并自动加载已启用插件，使“局域网分享访问时也能调用插件”真正可用。
static LAN_BRIDGE_JS: OnceLock<String> = OnceLock::new();

fn get_lan_bridge_js() -> &'static str {
    LAN_BRIDGE_JS.get_or_init(|| {
        let icons_js = include_str!("./icons.js");
        include_str!("./lan_bridge.js").replace("{ICONS_JS}", icons_js)
    })
}

async fn serve_lan_bridge() -> Response<Body> {
    let js = get_lan_bridge_js();
    let mut resp = Response::new(Body::from(js.as_bytes().to_vec()));
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/javascript; charset=utf-8"),
    );
    // 桥接脚本必须始终取最新，禁止任何缓存，避免旧版本被浏览器/SW 复用
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-cache, must-revalidate"),
    );
    resp
}

/// 将所有 HTML 响应的 <head> 注入桥接脚本（仅局域网/浏览器场景真正需要；
/// Tauri WebView 内因 window.__TAURI_INTERNALS__ 存在，桥接脚本会自动跳过）。
async fn inject_bridge(req: Request<Body>, next: Next) -> Response<Body> {
    let response = next.run(req).await;
    let content_type = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    if !content_type.contains("text/html") {
        return response;
    }

    let (parts, body) = response.into_parts();
    let collected = match body.collect().await {
        Ok(c) => c.to_bytes(),
        Err(_) => return Response::from_parts(parts, Body::empty()),
    };
    let html = String::from_utf8_lossy(&collected);
    let injected_html = inject_bridge_tag(&html);
    debug_assert!(injected_html.contains("__webbox_lan_bridge_inline__"));
    let body_bytes = injected_html.into_bytes();
    let mut new_resp = Response::new(Body::from(body_bytes.clone()));
    *new_resp.status_mut() = parts.status;
    *new_resp.headers_mut() = parts.headers;
    if let Ok(len) = HeaderValue::from_str(&body_bytes.len().to_string()) {
        new_resp.headers_mut().insert(header::CONTENT_LENGTH, len);
    }
    // 注入了桥接脚本的 HTML 禁止缓存：否则一旦被浏览器/SW 缓存，
    // 后续访问不再经过服务器，会丢失注入或回放旧页面（正是“服务器关了还能打开旧页”的根源）。
    new_resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-cache, must-revalidate"),
    );
    // 移除可能触发条件缓存的校验头
    new_resp.headers_mut().remove(header::ETAG);
    new_resp.headers_mut().remove(header::LAST_MODIFIED);
    new_resp
}

fn inject_bridge_tag(html: &str) -> String {
    // 内联注入完整桥接脚本（而非外链 /_webbox_lan_bridge.js）：
    // 外链会产生一次子资源请求，若页面注册了带 fetch handler 的 Service Worker，
    // 该请求可能被 SW 拦截/回放旧内容，导致桥接脚本加载失败。内联可彻底规避这一风险。
    // 标记注释 __webbox_lan_bridge_inline__ 便于在页面源码中确认注入是否生效。
    let tag = format!(
        "<script>/* __webbox_lan_bridge_inline__ */\n{}\n</script>",
        get_lan_bridge_js()
    );
    if let Some(pos) = html.find("</head>") {
        let mut s = String::with_capacity(html.len() + tag.len());
        s.push_str(&html[..pos]);
        s.push_str(&tag);
        s.push_str(&html[pos..]);
        s
    } else if let Some(pos) = html.find("<head>") {
        let at = pos + "<head>".len();
        let mut s = String::with_capacity(html.len() + tag.len());
        s.push_str(&html[..at]);
        s.push_str(&tag);
        s.push_str(&html[at..]);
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
/// 本清单须与 `lib.rs` 中的 Tauri IPC 命令白名单（generate_handler! 内注册的命令）保持安全逻辑一致。
/// 注意：并非所有本地命令都允许局域网直接触达。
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
    "get_shared_data_base_path",
];

async fn handle_http_invoke(
    axum::Json(payload): axum::Json<InvokeRequest>,
) -> axum::Json<InvokeResponse> {
    // 局域网白名单单源查表拦截，防止安全旁路
    if !LAN_ALLOWED_COMMANDS.contains(&payload.cmd.as_str()) {
        return axum::Json(InvokeResponse {
            success: false,
            data: None,
            error: Some(format!("不支持的局域网调用指令: {}", payload.cmd)),
        });
    }

    let result: Result<serde_json::Value, String> = match payload.cmd.as_str() {
        "list_plugins" => {
            crate::commands::list_plugins()
                .map(|list| serde_json::Value::Array(list))
        }
        "get_plugin_script" => {
            #[derive(Deserialize)]
            struct Args { name: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::get_plugin_script(args.name).map(serde_json::Value::String),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "write_shared_data" => {
            #[derive(Deserialize)]
            struct Args { filename: String, content: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::write_shared_data(args.filename, args.content).await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "read_shared_data" => {
            #[derive(Deserialize)]
            struct Args { filename: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::read_shared_data(args.filename).await
                    .map(|opt| serde_json::to_value(&opt).unwrap_or(serde_json::Value::Null)),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "list_shared_data" => {
            #[derive(Deserialize)]
            struct Args { subdir: Option<String> }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::list_shared_data(args.subdir).await
                    .map(|list| serde_json::to_value(&list).unwrap_or(serde_json::Value::Null)),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "remove_shared_data" => {
            #[derive(Deserialize)]
            struct Args { filename: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::remove_shared_data(args.filename).await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "shared_data_exists" => {
            #[derive(Deserialize)]
            struct Args { filename: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::shared_data_exists(args.filename).await
                    .map(serde_json::Value::Bool),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "send_notification" => {
            #[derive(Deserialize)]
            struct Args { title: String, body: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::send_notification(args.title, args.body)
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "control_media" => {
            #[derive(Deserialize)]
            struct Args { action: String, #[serde(default)] value: Option<f64> }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::control_media(args.action, args.value).await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "get_media_info" => {
            crate::commands::get_media_info().await
                .map(|info| serde_json::to_value(&info).unwrap_or(serde_json::Value::Null))
        }
        "invoke_plugin_command" => {
            #[derive(Deserialize)]
            struct Args { plugin: String, command: String, #[serde(default)] params: serde_json::Value }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(a) => crate::commands::run_plugin_host_command(a.plugin, a.command, a.params).await,
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "get_media_sessions" => {
            crate::commands::get_media_sessions().await
                .map(|list| serde_json::to_value(&list).unwrap_or(serde_json::Value::Null))
        }
        "set_active_media_session" => {
            #[derive(Deserialize)]
            struct Args { #[serde(rename = "appId")] app_id: Option<String> }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::set_active_media_session(args.app_id).await
                    .map(|_| serde_json::Value::Null),
                Err(e) => Err(format!("参数解析失败: {}", e)),
            }
        }
        "get_shared_data_base_path" => {
            crate::commands::get_shared_data_base_path().await
                .map(|p| serde_json::Value::String(p))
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
    let headers = req.headers().clone();
    
    println!("[WebBox HTTP Debug Log] 收到请求: {} {}", method, path);
    if let Some(auth) = headers.get("Authorization") {
        println!("  - [Debug] Authorization Header: {:?}", auth);
    }
    
    let response = next.run(req).await;
    println!("[WebBox HTTP Debug Log] 响应完成: {} {} -> 状态码: {}", method, path, response.status());
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_local_ip() {
        let ip = get_local_ip();
        assert!(ip.is_some(), "Should be able to get a local IP");
        let ip_str = ip.unwrap();
        assert!(!ip_str.is_empty(), "Local IP should not be empty");
    }
}
