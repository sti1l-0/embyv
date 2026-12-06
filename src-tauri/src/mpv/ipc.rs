use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};

use serde_json::{json, Value};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    sync::{mpsc, oneshot, Mutex},
};

use crate::error::{AppError, AppResult};

/// Parsed inbound message from mpv's line-delimited JSON IPC protocol.
#[derive(Debug, Clone)]
pub enum MpvInboundMessage {
    CommandReply {
        request_id: u64,
        error: String,
        data: Value,
    },
    PropertyChange {
        observe_id: u64,
        name: String,
        data: Value,
    },
    Event {
        name: String,
        raw: Value,
    },
}

/// Parses a single newline-delimited JSON line emitted by `mpv --input-ipc-server`.
pub fn parse_ipc_line(line: &str) -> Result<Option<MpvInboundMessage>, serde_json::Error> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    let raw: Value = serde_json::from_str(trimmed)?;
    let Some(obj) = raw.as_object() else {
        return Ok(None);
    };

    if let Some(req_id) = obj.get("request_id").and_then(Value::as_u64) {
        // Ignore unsolicited lines where request_id is 0 unless it's an explicit reply without event
        if req_id > 0 || obj.get("event").is_none() {
            let error = obj
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("success")
                .to_string();
            let data = obj.get("data").cloned().unwrap_or(Value::Null);
            return Ok(Some(MpvInboundMessage::CommandReply {
                request_id: req_id,
                error,
                data,
            }));
        }
    }

    if let Some(event_name) = obj.get("event").and_then(Value::as_str) {
        if event_name == "property-change" {
            let observe_id = obj.get("id").and_then(Value::as_u64).unwrap_or(0);
            let prop_name = obj
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let data = obj.get("data").cloned().unwrap_or(Value::Null);
            return Ok(Some(MpvInboundMessage::PropertyChange {
                observe_id,
                name: prop_name,
                data,
            }));
        }

        return Ok(Some(MpvInboundMessage::Event {
            name: event_name.to_string(),
            raw,
        }));
    }

    Ok(None)
}

/// Formats an outbound JSON IPC command line (ending in `\n`).
pub fn encode_ipc_command(args: &[Value], request_id: u64) -> String {
    let payload = json!({
        "command": args,
        "request_id": request_id,
    });
    let mut line = payload.to_string();
    line.push('\n');
    line
}

type PendingMap = HashMap<u64, oneshot::Sender<AppResult<Value>>>;

/// Async client connected to `mpv.exe` via Windows Named Pipe (`\\.\pipe\emby_mpv_<id>`).
#[derive(Clone)]
pub struct MpvIpcClient {
    tx: mpsc::UnboundedSender<String>,
    next_request_id: Arc<AtomicU64>,
    pending: Arc<Mutex<PendingMap>>,
}

impl MpvIpcClient {
    /// Connects to `pipe_name` on Windows with retry backoff while `mpv.exe` initializes,
    /// spawning background reader and writer tasks and returning `(client, event_rx)`.
    #[cfg(target_os = "windows")]
    pub async fn connect(
        pipe_name: &str,
        connect_timeout: Duration,
    ) -> AppResult<(Self, mpsc::UnboundedReceiver<MpvInboundMessage>)> {
        use tokio::net::windows::named_pipe::ClientOptions;

        let deadline = tokio::time::Instant::now() + connect_timeout;
        let pipe = loop {
            match ClientOptions::new().open(pipe_name) {
                Ok(client) => break client,
                Err(err) => {
                    if tokio::time::Instant::now() >= deadline {
                        return Err(AppError::MpvIpc(format!(
                            "连接 mpv IPC 命名管道超时 ({pipe_name}): {err}"
                        )));
                    }
                    tokio::time::sleep(Duration::from_millis(40)).await;
                }
            }
        };

        let (read_half, mut write_half) = tokio::io::split(pipe);
        let (write_tx, mut write_rx) = mpsc::unbounded_channel::<String>();
        let (event_tx, event_rx) = mpsc::unbounded_channel::<MpvInboundMessage>();
        let pending: Arc<Mutex<PendingMap>> = Arc::new(Mutex::new(HashMap::new()));
        let pending_for_reader = pending.clone();

        // Background writer task
        tokio::spawn(async move {
            while let Some(line) = write_rx.recv().await {
                if write_half.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
                let _ = write_half.flush().await;
            }
        });

        // Background reader & request-id dispatcher task
        tokio::spawn(async move {
            let mut lines = BufReader::new(read_half).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let parsed = match parse_ipc_line(&line) {
                    Ok(Some(msg)) => msg,
                    _ => continue,
                };

                match parsed {
                    MpvInboundMessage::CommandReply {
                        request_id,
                        error,
                        data,
                    } => {
                        let sender = pending_for_reader.lock().await.remove(&request_id);
                        if let Some(tx) = sender {
                            if error == "success" {
                                let _ = tx.send(Ok(data));
                            } else {
                                let _ = tx.send(Err(AppError::MpvIpc(format!(
                                    "mpv IPC 指令返回错误: {error}"
                                ))));
                            }
                        }
                    }
                    other => {
                        if event_tx.send(other).is_err() {
                            break;
                        }
                    }
                }
            }

            // Fail any in-flight pending requests immediately on pipe EOF/disconnect
            let mut map = pending_for_reader.lock().await;
            for (_, tx) in map.drain() {
                let _ = tx.send(Err(AppError::MpvIpc(
                    "mpv IPC 管道已断开".to_string(),
                )));
            }
        });

        Ok((
            Self {
                tx: write_tx,
                next_request_id: Arc::new(AtomicU64::new(1)),
                pending,
            },
            event_rx,
        ))
    }

    #[cfg(not(target_os = "windows"))]
    pub async fn connect(
        pipe_name: &str,
        _connect_timeout: Duration,
    ) -> AppResult<(Self, mpsc::UnboundedReceiver<MpvInboundMessage>)> {
        Err(AppError::MpvIpc(format!(
            "Windows Named Pipe IPC 仅在 Windows 平台启用 ({pipe_name})"
        )))
    }

    /// Sends a JSON IPC command and awaits mpv's correlated `request_id` reply.
    pub async fn command(&self, args: Vec<Value>) -> AppResult<Value> {
        let req_id = self.next_request_id.fetch_add(1, Ordering::Relaxed);
        let line = encode_ipc_command(&args, req_id);
        let (reply_tx, reply_rx) = oneshot::channel();

        self.pending.lock().await.insert(req_id, reply_tx);

        if self.tx.send(line).is_err() {
            self.pending.lock().await.remove(&req_id);
            return Err(AppError::MpvIpc("mpv 进程已退出或 IPC 通道已关闭".to_string()));
        }

        match tokio::time::timeout(Duration::from_secs(3), reply_rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err(AppError::MpvIpc("mpv IPC 响应通道已关闭".to_string())),
            Err(_) => {
                self.pending.lock().await.remove(&req_id);
                Err(AppError::MpvIpc("等待 mpv IPC 指令响应超时".to_string()))
            }
        }
    }

    /// Sends a fire-and-forget JSON IPC command without blocking on response.
    pub fn send_nowait(&self, args: Vec<Value>) -> AppResult<()> {
        let req_id = self.next_request_id.fetch_add(1, Ordering::Relaxed);
        let line = encode_ipc_command(&args, req_id);
        self.tx
            .send(line)
            .map_err(|_| AppError::MpvIpc("mpv IPC 写入通道已关闭".to_string()))
    }

    pub async fn get_property(&self, name: &str) -> AppResult<Value> {
        self.command(vec![json!("get_property"), json!(name)]).await
    }

    pub async fn set_property(&self, name: &str, value: Value) -> AppResult<()> {
        let _ = self
            .command(vec![json!("set_property"), json!(name), value])
            .await?;
        Ok(())
    }

    pub fn observe_property(&self, observe_id: u64, name: &str) -> AppResult<()> {
        self.send_nowait(vec![
            json!("observe_property"),
            json!(observe_id),
            json!(name),
        ])
    }

    /// Subscribes to the full set of playback, track, cache, and diagnostics properties.
    pub fn register_standard_observers(&self) -> AppResult<()> {
        const PROPERTIES: &[(u64, &str)] = &[
            (1, "time-pos"),
            (2, "duration"),
            (3, "pause"),
            (4, "paused-for-cache"),
            (5, "eof-reached"),
            (6, "volume"),
            (7, "mute"),
            (8, "speed"),
            (9, "aid"),
            (10, "sid"),
            (11, "secondary-sid"),
            (12, "track-list"),
            (13, "chapter-list"),
            (14, "fullscreen"),
            (15, "video-params"),
            (16, "video-bitrate"),
            (17, "audio-bitrate"),
            (18, "demuxer-cache-duration"),
            (19, "demuxer-cache-state"),
            (20, "dropped-frame-count"),
            (21, "decoder-frame-drop-count"),
            (22, "hwdec-current"),
            (23, "glsl-shaders"),
            (24, "playlist-pos"),
            (25, "playlist-count"),
        ];

        for &(id, prop) in PROPERTIES {
            self.observe_property(id, prop)?;
        }
        Ok(())
    }
}
