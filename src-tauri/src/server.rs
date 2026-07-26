use std::collections::HashMap;
use tokio::task::JoinHandle;
use std::path::Path;
use serde::{Deserialize, Serialize};
use axum::{body::Body, http::Request, middleware::Next, response::Response};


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

    let router = axum::Router::new()
        .route("/api/invoke", axum::routing::post(handle_http_invoke))
        .layer(axum::middleware::from_fn(print_request_log))
        .fallback_service(serve_dir);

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

async fn handle_http_invoke(
    axum::Json(payload): axum::Json<InvokeRequest>,
) -> axum::Json<InvokeResponse> {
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
            struct Args { action: String }
            match serde_json::from_value::<Args>(payload.args) {
                Ok(args) => crate::commands::control_media(args.action)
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
