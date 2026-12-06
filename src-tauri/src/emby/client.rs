//! Production Emby / Jellyfin HTTP transport, URL normalization, and PlaybackInfo negotiation.

use std::{
    collections::HashMap,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use reqwest::{header::HeaderMap, Client, Method, StatusCode};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use url::Url;
use uuid::Uuid;

use crate::{
    config::models::{NetworkProxyMode, NetworkSettings},
    emby::{
        models::{
            EmbyMediaSource, EmbyServerAccount, ExternalSubtitleTrack, PlaybackInfoRequest,
            PublicServerInfo, ResolvedPlaybackSource,
        },
        wire::{RawMediaSource, RawPlaybackInfoResponse, RawPublicServerInfo},
    },
    error::{AppError, AppResult},
};

pub const APP_CLIENT_NAME: &str = "Embyv";
pub const APP_CLIENT_VERSION: &str = "0.2.1";
pub const APP_DEVICE_NAME: &str = "Embyv Desktop";
pub const DEFAULT_MAX_STREAMING_BITRATE: u64 = 200_000_000;

pub const STANDARD_ITEM_FIELDS: &str = "PrimaryImageAspectRatio,BasicSyncInfo,ProductionYear,PremiereDate,EndDate,CommunityRating,CriticRating,OfficialRating,Overview,Taglines,Genres,Tags,TagItems,Studios,MediaSources,MediaStreams,Chapters,Trickplay,People,ChildCount,RecursiveItemCount,ParentId,ProviderIds,ExternalUrls,UserData,SeriesInfo";

pub const RESUME_ITEM_FIELDS: &str = "PrimaryImageAspectRatio,BasicSyncInfo,ProductionYear,CommunityRating,OfficialRating,Overview,MediaSources,Chapters,ParentId,SeriesInfo,UserData";

pub const LATEST_ITEM_FIELDS: &str = "PrimaryImageAspectRatio,ProductionYear,CommunityRating,OfficialRating,ChildCount,RecursiveItemCount,UserData,Overview";

/// Pure-std UTC ISO-8601 timestamp formatter (`YYYY-MM-DDTHH:MM:SSZ`) using Howard Hinnant's civil calendar algorithm.
pub fn format_now_iso8601() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format_epoch_iso8601(secs)
}

pub fn format_epoch_iso8601(epoch_secs: u64) -> String {
    let days = (epoch_secs / 86_400) as i64;
    let rem = epoch_secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

pub fn detect_device_name() -> String {
    APP_DEVICE_NAME.to_string()
}

fn escape_header_token(input: &str) -> String {
    input
        .chars()
        .filter(|c| *c != '"' && *c != '\r' && *c != '\n')
        .collect()
}

/// Formats `X-Emby-Authorization` per `PROTOCOL_AND_MPV_SPEC.md` §A.2.
pub fn format_emby_auth_header(
    user_id: Option<&str>,
    device_name: &str,
    device_id: &str,
) -> String {
    let uid = escape_header_token(user_id.unwrap_or(""));
    let cleaned_dev = escape_header_token(device_name);
    let dev = if cleaned_dev.trim().is_empty() {
        APP_DEVICE_NAME
    } else {
        cleaned_dev.trim()
    };
    let did = escape_header_token(device_id);
    format!(
        "Emby UserId=\"{uid}\", Client=\"{APP_CLIENT_NAME}\", Device=\"{dev}\", DeviceId=\"{did}\", Version=\"{APP_CLIENT_VERSION}\""
    )
}

pub fn build_auth_headers(
    user_id: Option<&str>,
    access_token: Option<&str>,
    device_name: &str,
    device_id: &str,
) -> AppResult<HeaderMap> {
    let mut headers = HeaderMap::new();
    headers.insert(
        reqwest::header::ACCEPT,
        "application/json".parse().unwrap(),
    );
    let auth_value = format_emby_auth_header(user_id, device_name, device_id);
    let parsed_auth = auth_value
        .parse()
        .map_err(|e| AppError::InvalidInput(format!("构造认证请求头失败: {e}")))?;
    headers.insert("X-Emby-Authorization", parsed_auth);

    if let Some(token) = access_token {
        if !token.trim().is_empty() {
            let parsed_token = token
                .trim()
                .parse()
                .map_err(|e| AppError::InvalidInput(format!("无效的 AccessToken: {e}")))?;
            headers.insert("X-Emby-Token", parsed_token);
        }
    }

    Ok(headers)
}

pub fn build_http_client_with_network(network: &NetworkSettings) -> AppResult<Client> {
    let mut builder = Client::builder()
        .danger_accept_invalid_certs(network.ignore_ssl)
        .gzip(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20));

    match network.proxy_mode {
        NetworkProxyMode::Direct => {
            builder = builder.no_proxy();
        }
        NetworkProxyMode::Manual => {
            let addr = network.proxy_address.trim();
            if addr.is_empty() || addr.eq_ignore_ascii_case("DIRECT") {
                builder = builder.no_proxy();
            } else {
                let proxy_str = if addr.contains("://") {
                    addr.to_string()
                } else {
                    format!("http://{addr}")
                };
                let proxy = reqwest::Proxy::all(&proxy_str)
                    .map_err(|e| AppError::Config(format!("手动代理地址无效 ({addr}): {e}")))?;
                builder = builder.proxy(proxy);
            }
        }
        NetworkProxyMode::System => {
            // Default reqwest system proxy detection
        }
    }

    Ok(builder.build()?)
}

/// Normalizes user-supplied host / port / basePath / HTTPS flag into a clean base URL without trailing slash.
pub fn normalize_candidate_base_url(
    host: &str,
    port: Option<u16>,
    base_path: Option<&str>,
    use_https: Option<bool>,
) -> AppResult<String> {
    let trimmed = host.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("请输入服务器地址".to_string()));
    }

    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        let https = use_https.unwrap_or_else(|| port == Some(8920));
        let scheme = if https { "https" } else { "http" };
        format!("{scheme}://{trimmed}")
    };

    let mut parsed = Url::parse(&with_scheme)
        .map_err(|e| AppError::InvalidInput(format!("服务器地址格式无效 ({trimmed}): {e}")))?;

    if parsed.host_str().is_none() {
        return Err(AppError::InvalidInput(format!(
            "服务器地址缺少主机名: {trimmed}"
        )));
    }

    if parsed.port().is_none() {
        if let Some(p) = port {
            if p > 0 {
                parsed
                    .set_port(Some(p))
                    .map_err(|_| AppError::InvalidInput(format!("端口号无效: {p}")))?;
            }
        }
    }

    if let Some(bp) = base_path {
        let clean_bp = bp.trim().trim_matches('/');
        if !clean_bp.is_empty() {
            let existing = parsed.path().trim_matches('/').to_string();
            let combined = if existing.is_empty() {
                format!("/{clean_bp}")
            } else if existing.eq_ignore_ascii_case(clean_bp)
                || existing
                    .to_lowercase()
                    .ends_with(&format!("/{}", clean_bp.to_lowercase()))
            {
                format!("/{existing}")
            } else {
                format!("/{existing}/{clean_bp}")
            };
            parsed.set_path(&combined);
        }
    }

    parsed.set_query(None);
    parsed.set_fragment(None);

    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

/// Generates candidate server root URLs to probe `/System/Info/Public`, preferring `/emby` per §A.1.
pub fn candidate_server_urls(normalized_base: &str) -> Vec<String> {
    let clean = normalized_base.trim_end_matches('/');
    let lower = clean.to_lowercase();
    if lower.ends_with("/emby") {
        let without = clean[..clean.len() - 5].trim_end_matches('/').to_string();
        if without.contains("://") && without.split("://").nth(1).is_some_and(|s| !s.is_empty()) {
            vec![clean.to_string(), without]
        } else {
            vec![clean.to_string()]
        }
    } else {
        vec![format!("{clean}/emby"), clean.to_string()]
    }
}

pub fn map_reqwest_error(err: reqwest::Error) -> AppError {
    let msg = err.to_string();
    let lower = msg.to_lowercase();
    if lower.contains("certificate")
        || lower.contains("tls")
        || lower.contains("ssl")
        || lower.contains("unknownissuer")
    {
        AppError::EmbyApi("SSL 证书校验失败，可在「设置 -> 网络」开启忽略 SSL".to_string())
    } else if err.is_timeout() {
        AppError::EmbyApi("连接服务器超时，请检查服务器地址、端口或网络代理设置".to_string())
    } else if err.is_connect() {
        AppError::EmbyApi("无法连接到媒体服务器，请检查地址与端口是否正确".to_string())
    } else {
        AppError::Network(err)
    }
}

pub fn map_http_status_error(status: StatusCode, body_snippet: &str) -> AppError {
    match status {
        StatusCode::UNAUTHORIZED => AppError::EmbyApi("用户名或密码错误，或登录令牌已失效 (401)".to_string()),
        StatusCode::FORBIDDEN => AppError::EmbyApi("当前账号无权访问该资源 (403)".to_string()),
        StatusCode::NOT_FOUND => {
            AppError::EmbyApi("请求的资源不存在，或服务器路径前缀不正确 (404)".to_string())
        }
        _ => {
            let trimmed = body_snippet.trim();
            if trimmed.is_empty() {
                AppError::EmbyApi(format!("Emby 服务端返回错误状态码: {}", status.as_u16()))
            } else {
                let preview: String = trimmed.chars().take(180).collect();
                AppError::EmbyApi(format!(
                    "Emby 服务端错误 ({}): {}",
                    status.as_u16(),
                    preview
                ))
            }
        }
    }
}

/// Probes `/emby/System/Info/Public` then `/System/Info/Public` and returns `(locked_server_url, PublicServerInfo)`.
pub async fn probe_and_resolve_server_url(
    client: &Client,
    normalized_base: &str,
    device_name: &str,
    device_id: &str,
) -> AppResult<(String, PublicServerInfo)> {
    let headers = build_auth_headers(None, None, device_name, device_id)?;
    let candidates = candidate_server_urls(normalized_base);
    let mut last_err: Option<AppError> = None;

    for cand in candidates {
        let probe_url = format!("{cand}/System/Info/Public");
        match client.get(&probe_url).headers(headers.clone()).send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    if let Ok(raw_info) = resp.json::<RawPublicServerInfo>().await {
                        if !raw_info.id.is_empty() || !raw_info.server_name.is_empty() {
                            return Ok((cand, raw_info.into()));
                        }
                    }
                } else {
                    let body = resp.text().await.unwrap_or_default();
                    last_err = Some(map_http_status_error(status, &body));
                }
            }
            Err(err) => {
                let mapped = map_reqwest_error(err);
                // Short-circuit immediately on TLS cert failure so user gets clear SSL feedback
                if mapped.to_string().contains("SSL") {
                    return Err(mapped);
                }
                last_err = Some(mapped);
            }
        }
    }

    Err(last_err.unwrap_or_else(|| {
        AppError::EmbyApi("无法识别 Emby 服务器，请确认地址、端口与路径前缀".to_string())
    }))
}

/// Executes an authenticated Emby JSON request and deserializes the response into `T`.
pub async fn send_emby_json<T: DeserializeOwned>(
    client: &Client,
    server: &EmbyServerAccount,
    device_name: &str,
    method: Method,
    relative_path: &str,
    query: &[(&str, String)],
    json_body: Option<&Value>,
) -> AppResult<T> {
    let headers = build_auth_headers(
        Some(&server.user_id),
        Some(&server.access_token),
        device_name,
        &server.device_id,
    )?;

    let base = server.server_url.trim_end_matches('/');
    let rel = relative_path.trim_start_matches('/');
    let endpoint = format!("{base}/{rel}");

    let mut req = client.request(method, &endpoint).headers(headers);
    if !query.is_empty() {
        req = req.query(query);
    }
    if let Some(body) = json_body {
        req = req.json(body);
    }

    let resp = req.send().await.map_err(map_reqwest_error)?;
    let status = resp.status();
    let bytes = resp.bytes().await.map_err(map_reqwest_error)?;

    if !status.is_success() {
        let snippet = String::from_utf8_lossy(&bytes);
        return Err(map_http_status_error(status, &snippet));
    }

    serde_json::from_slice::<T>(&bytes).map_err(|e| {
        AppError::EmbyApi(format!("解析 Emby 响应数据失败 ({rel}): {e}"))
    })
}

/// Executes an authenticated Emby request where `200`/`204` empty body is expected (`Sessions/Playing/*`).
pub async fn send_emby_empty(
    client: &Client,
    server: &EmbyServerAccount,
    device_name: &str,
    method: Method,
    relative_path: &str,
    query: &[(&str, String)],
    json_body: Option<&Value>,
) -> AppResult<()> {
    let headers = build_auth_headers(
        Some(&server.user_id),
        Some(&server.access_token),
        device_name,
        &server.device_id,
    )?;

    let base = server.server_url.trim_end_matches('/');
    let rel = relative_path.trim_start_matches('/');
    let endpoint = format!("{base}/{rel}");

    let mut req = client.request(method, &endpoint).headers(headers);
    if !query.is_empty() {
        req = req.query(query);
    }
    if let Some(body) = json_body {
        req = req.json(body);
    }

    let resp = req.send().await.map_err(map_reqwest_error)?;
    let status = resp.status();
    if !status.is_success() {
        let snippet = resp.text().await.unwrap_or_default();
        return Err(map_http_status_error(status, &snippet));
    }
    Ok(())
}

/// Maps `EmbyItemsQuery.sort_by` into Emby's `SortBy` string with `,SortName` deterministic tie-breaker.
pub fn format_emby_sort_by(sort_by: Option<&str>) -> String {
    let primary = sort_by.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("DateCreated");
    if primary.eq_ignore_ascii_case("Random") || primary.eq_ignore_ascii_case("SortName") || primary.contains(',') {
        primary.to_string()
    } else {
        format!("{primary},SortName")
    }
}

/// Builds the desktop `mpv` DirectPlay + HLS fallback `DeviceProfile` (`PROTOCOL_AND_MPV_SPEC.md` §A.4.1).
pub fn build_mpv_device_profile_body(max_bitrate: u64) -> Value {
    json!({
        "DeviceProfile": {
            "Name": "Embyv mpv DirectPlay Profile",
            "MaxStreamingBitrate": max_bitrate,
            "MaxStaticBitrate": max_bitrate,
            "DirectPlayProfiles": [
                {
                    "Type": "Video",
                    "Container": "mkv,mp4,m4v,webm,avi,mov,ts,m2ts,flv,wmv,mpg,mpeg,ogv",
                    "VideoCodec": "hevc,h264,av1,vp9,vp8,mpeg4,mpeg2video,vc1,msmpeg4v3",
                    "AudioCodec": "flac,alac,aac,eac3,ac3,truehd,dts,dca,mp3,opus,vorbis,pcm_s16le,pcm_s24le"
                }
            ],
            "TranscodingProfiles": [
                {
                    "Type": "Video",
                    "Container": "ts",
                    "Protocol": "hls",
                    "VideoCodec": "h264,hevc",
                    "AudioCodec": "aac,eac3,ac3",
                    "Context": "Streaming",
                    "MaxAudioChannels": "6",
                    "MinSegments": 1,
                    "BreakOnNonKeyFrames": true
                }
            ],
            "SubtitleProfiles": [
                { "Format": "srt", "Method": "Embed" },
                { "Format": "srt", "Method": "External" },
                { "Format": "subrip", "Method": "Embed" },
                { "Format": "subrip", "Method": "External" },
                { "Format": "ass", "Method": "Embed" },
                { "Format": "ass", "Method": "External" },
                { "Format": "ssa", "Method": "Embed" },
                { "Format": "ssa", "Method": "External" },
                { "Format": "vtt", "Method": "Embed" },
                { "Format": "vtt", "Method": "External" },
                { "Format": "pgssub", "Method": "Embed" },
                { "Format": "dvdsub", "Method": "Embed" }
            ]
        }
    })
}

/// Resolves relative Emby media/transcode/subtitle URLs without duplicating `/emby` or losing reverse-proxy prefixes,
/// and guarantees `api_key=<access_token>` is present in query parameters.
pub fn resolve_emby_relative_media_url(
    server_url: &str,
    relative_or_abs: &str,
    access_token: &str,
) -> AppResult<String> {
    let trimmed = relative_or_abs.trim();
    let mut resolved = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        Url::parse(trimmed)
            .map_err(|e| AppError::EmbyApi(format!("无效的流媒体 URL ({trimmed}): {e}")))?
    } else {
        let base_clean = server_url.trim_end_matches('/');
        let base_url = Url::parse(base_clean)
            .map_err(|e| AppError::EmbyApi(format!("无效的服务器 URL ({base_clean}): {e}")))?;
        let base_path = base_url.path().trim_end_matches('/');

        if !base_path.is_empty()
            && base_path != "/"
            && (trimmed == base_path
                || trimmed
                    .to_lowercase()
                    .starts_with(&format!("{}/", base_path.to_lowercase()))
                || trimmed
                    .to_lowercase()
                    .starts_with(&format!("{}?", base_path.to_lowercase())))
        {
            // `trimmed` already carries the `/emby` (or subpath) prefix -> join against origin
            base_url
                .join(trimmed)
                .map_err(|e| AppError::EmbyApi(format!("拼接流媒体路径失败 ({trimmed}): {e}")))?
        } else {
            let rel_no_leading = trimmed.trim_start_matches('/');
            let base_with_slash = format!("{base_clean}/");
            Url::parse(&base_with_slash)
                .and_then(|u| u.join(rel_no_leading))
                .map_err(|e| AppError::EmbyApi(format!("拼接流媒体路径失败 ({trimmed}): {e}")))?
        }
    };

    if !access_token.trim().is_empty() {
        let has_api_key = resolved
            .query_pairs()
            .any(|(k, _)| k.eq_ignore_ascii_case("api_key"));
        if !has_api_key {
            resolved
                .query_pairs_mut()
                .append_pair("api_key", access_token.trim());
        }
    }

    Ok(resolved.to_string())
}

pub fn normalize_container_ext(container: Option<&str>) -> &str {
    let raw = container.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("mkv");
    if raw.contains(',') {
        // Common FFmpeg multi-container label `"mov,mp4,m4a,3gp,3g2,mj2"` -> prefer `"mp4"`
        for part in raw.split(',').map(str::trim) {
            if part.eq_ignore_ascii_case("mp4") || part.eq_ignore_ascii_case("mkv") {
                return part;
            }
        }
        raw.split(',').next().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("mkv")
    } else {
        raw.trim_start_matches('.')
    }
}

pub fn subtitle_codec_ext(codec: Option<&str>) -> &str {
    match codec.unwrap_or("").to_lowercase().as_str() {
        "ass" => "ass",
        "ssa" => "ssa",
        "vtt" | "webvtt" => "vtt",
        "subrip" | "srt" => "srt",
        "pgssub" | "sup" => "sup",
        _ => "srt",
    }
}

/// Pure resolver converting `RawPlaybackInfoResponse` + `PlaybackInfoRequest` into `ResolvedPlaybackSource`.
pub fn build_resolved_playback_source(
    server: &EmbyServerAccount,
    device_name: &str,
    request: &PlaybackInfoRequest,
    raw_resp: RawPlaybackInfoResponse,
) -> AppResult<ResolvedPlaybackSource> {
    if let Some(err_code) = &raw_resp.error_code {
        if !err_code.trim().is_empty() && !err_code.eq_ignore_ascii_case("NoError") {
            return Err(AppError::EmbyApi(format!(
                "服务端无法创建播放会话: {err_code}"
            )));
        }
    }

    let play_session_id = raw_resp
        .play_session_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());

    let selected_raw: RawMediaSource = if let Some(wanted_id) = &request.media_source_id {
        let mut iter = raw_resp.media_sources.into_iter().peekable();
        let first_fallback = iter.peek().cloned();
        iter.find(|ms| &ms.id == wanted_id)
            .or(first_fallback)
            .ok_or_else(|| AppError::EmbyApi("该条目没有可用的媒体源 (MediaSources 为空)".to_string()))?
    } else {
        raw_resp
            .media_sources
            .into_iter()
            .next()
            .ok_or_else(|| AppError::EmbyApi("该条目没有可用的媒体源 (MediaSources 为空)".to_string()))?
    };

    let media_source: EmbyMediaSource = selected_raw.into();
    let force_direct = request.force_direct_play.unwrap_or(false);
    let base = server.server_url.trim_end_matches('/');

    let (delivery_method, stream_url) = if media_source.supports_direct_play || force_direct {
        let ext = normalize_container_ext(media_source.container.as_deref());
        let mut direct_url = Url::parse(&format!(
            "{base}/Videos/{}/original.{ext}",
            urlencoding_segment(&request.item_id)
        ))
        .map_err(|e| AppError::EmbyApi(format!("构造 DirectPlay 地址失败: {e}")))?;
        direct_url
            .query_pairs_mut()
            .append_pair("DeviceId", &server.device_id)
            .append_pair("MediaSourceId", &media_source.id)
            .append_pair("PlaySessionId", &play_session_id)
            .append_pair("api_key", &server.access_token);
        ("DirectPlay".to_string(), direct_url.to_string())
    } else if let Some(transcode_rel) = media_source
        .transcoding_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
    {
        let method = if media_source.supports_direct_stream {
            "DirectStream"
        } else {
            "Transcode"
        };
        let url = resolve_emby_relative_media_url(base, transcode_rel, &server.access_token)?;
        (method.to_string(), url)
    } else if let Some(direct_stream_rel) = media_source
        .direct_stream_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
    {
        let url = resolve_emby_relative_media_url(base, direct_stream_rel, &server.access_token)?;
        ("DirectStream".to_string(), url)
    } else {
        // Last-resort DirectPlay URL attempt
        let ext = normalize_container_ext(media_source.container.as_deref());
        let mut fallback = Url::parse(&format!(
            "{base}/Videos/{}/original.{ext}",
            urlencoding_segment(&request.item_id)
        ))
        .map_err(|e| AppError::EmbyApi(format!("构造回退播放地址失败: {e}")))?;
        fallback
            .query_pairs_mut()
            .append_pair("DeviceId", &server.device_id)
            .append_pair("MediaSourceId", &media_source.id)
            .append_pair("PlaySessionId", &play_session_id)
            .append_pair("api_key", &server.access_token);
        ("DirectPlay".to_string(), fallback.to_string())
    };

    // Extract ExternalSubtitleTrack list
    let mut external_subtitles = Vec::new();
    for stream in &media_source.media_streams {
        if stream.stream_type.eq_ignore_ascii_case("Subtitle") && stream.is_external {
            let sub_url = if let Some(deliv) =
                stream.delivery_url.as_deref().filter(|s| !s.trim().is_empty())
            {
                resolve_emby_relative_media_url(base, deliv, &server.access_token)?
            } else {
                let ext = subtitle_codec_ext(stream.codec.as_deref());
                let mut u = Url::parse(&format!(
                    "{base}/Videos/{}/{}/Subtitles/{}/Stream.{ext}",
                    urlencoding_segment(&request.item_id),
                    urlencoding_segment(&media_source.id),
                    stream.index
                ))
                .map_err(|e| AppError::EmbyApi(format!("构造外挂字幕地址失败: {e}")))?;
                u.query_pairs_mut()
                    .append_pair("api_key", &server.access_token);
                u.to_string()
            };

            let title = stream
                .display_title
                .clone()
                .or_else(|| stream.title.clone())
                .or_else(|| stream.display_language.clone())
                .or_else(|| stream.language.clone())
                .unwrap_or_else(|| format!("外挂字幕 #{}", stream.index));

            external_subtitles.push(ExternalSubtitleTrack {
                stream_index: stream.index,
                title,
                language: stream.language.clone(),
                codec: stream.codec.clone(),
                url: sub_url,
                is_forced: stream.is_forced,
            });
        }
    }

    let mut request_headers = HashMap::new();
    request_headers.insert("X-Emby-Token".to_string(), server.access_token.clone());
    request_headers.insert(
        "X-Emby-Authorization".to_string(),
        format_emby_auth_header(Some(&server.user_id), device_name, &server.device_id),
    );

    Ok(ResolvedPlaybackSource {
        item_id: request.item_id.clone(),
        play_session_id,
        media_source,
        stream_url,
        delivery_method,
        request_headers,
        external_subtitles,
    })
}

fn urlencoding_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{b:02X}"));
            }
        }
    }
    out
}
