use std::{
    env, fs,
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, Instant},
};

use futures_util::StreamExt;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::{
    config::{
        models::{
            MpvDetectionResult, MpvDownloadProgressPayload, MpvDownloadStage, NetworkProxyMode,
            NetworkSettings, CONFIG_EVENT_MPV_DOWNLOAD_PROGRESS,
        },
        ConfigState,
    },
    error::{AppError, AppResult},
};

const GITHUB_RELEASES_URLS: &[&str] = &[
    "https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest",
    "https://api.github.com/repos/zhongfly/mpv-winbuild/releases/latest",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReleaseAssetInfo {
    pub name: String,
    pub download_url: String,
    pub size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseDto {
    #[serde(default)]
    assets: Vec<GithubAssetDto>,
}

#[derive(Debug, Deserialize)]
struct GithubAssetDto {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
}

/// Picks the most compatible Windows x86_64 standalone `mpv` archive from GitHub release assets.
/// Prefers baseline `mpv-x86_64-20*` (without `-v3-`) over AVX2 `-v3-` builds for universal CPU support,
/// and excludes `-dev-`, `-debug-`, and `libmpv` developer SDK archives.
pub fn select_best_mpv_asset(assets: &[ReleaseAssetInfo]) -> Option<ReleaseAssetInfo> {
    let valid_archives: Vec<&ReleaseAssetInfo> = assets
        .iter()
        .filter(|a| {
            let lower = a.name.to_ascii_lowercase();
            let is_archive =
                lower.ends_with(".7z") || lower.ends_with(".zip") || lower.ends_with(".tar.xz");
            let is_x64 = lower.contains("x86_64") || lower.contains("x64") || lower.contains("win64");
            let is_mpv = lower.starts_with("mpv-") || lower.starts_with("mpv_");
            let is_excluded = lower.contains("dev")
                || lower.contains("debug")
                || lower.contains("libmpv")
                || lower.contains("aarch64")
                || lower.contains("arm64");
            is_archive && is_x64 && is_mpv && !is_excluded && !a.download_url.trim().is_empty()
        })
        .collect();

    // Priority 1: baseline x86_64 (no `-v3`) `.7z` or `.zip`
    if let Some(found) = valid_archives
        .iter()
        .find(|a| !a.name.to_ascii_lowercase().contains("-v3"))
    {
        return Some((*found).clone());
    }

    // Priority 2: `-v3` x86_64 build
    valid_archives.first().map(|a| (*a).clone())
}

pub async fn download_and_install_mpv(
    config: &ConfigState,
    app: &AppHandle,
    mirror_url: Option<String>,
) -> AppResult<MpvDetectionResult> {
    match download_and_install_inner(config, app, mirror_url).await {
        Ok(res) => Ok(res),
        Err(err) => {
            emit_progress(
                app,
                MpvDownloadStage::Error,
                0,
                None,
                None,
                format!("自动下载 mpv 失败: {err}"),
                None,
            );
            Err(err)
        }
    }
}

async fn download_and_install_inner(
    config: &ConfigState,
    app: &AppHandle,
    mirror_url: Option<String>,
) -> AppResult<MpvDetectionResult> {
    let settings = config.get_settings().await;
    let client = build_download_http_client(&settings.network)?;

    emit_progress(
        app,
        MpvDownloadStage::FetchingRelease,
        0,
        None,
        Some(2.0),
        "正在查询最新 Windows x86_64 mpv 发行版信息...".to_string(),
        None,
    );

    let trimmed_mirror = mirror_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let asset = if let Some(direct) = trimmed_mirror.filter(|u| is_direct_archive_url(u)) {
        let filename = direct
            .rsplit('/')
            .next()
            .and_then(|s| s.split('?').next())
            .filter(|s| !s.is_empty())
            .unwrap_or("mpv-x86_64.7z")
            .to_string();
        ReleaseAssetInfo {
            name: filename,
            download_url: direct.to_string(),
            size: None,
        }
    } else {
        let mut chosen: Option<ReleaseAssetInfo> = None;
        let mut last_err = String::new();
        for &api_url in GITHUB_RELEASES_URLS {
            match client
                .get(api_url)
                .header("Accept", "application/vnd.github+json")
                .send()
                .await
            {
                Ok(resp) if resp.status().is_success() => {
                    if let Ok(dto) = resp.json::<GithubReleaseDto>().await {
                        let mapped: Vec<ReleaseAssetInfo> = dto
                            .assets
                            .into_iter()
                            .map(|a| ReleaseAssetInfo {
                                name: a.name,
                                download_url: a.browser_download_url,
                                size: a.size,
                            })
                            .collect();
                        if let Some(mut best) = select_best_mpv_asset(&mapped) {
                            if let Some(prefix) = trimmed_mirror {
                                let clean_prefix = prefix.trim_end_matches('/');
                                best.download_url =
                                    format!("{clean_prefix}/{}", best.download_url);
                            }
                            chosen = Some(best);
                            break;
                        }
                    }
                }
                Ok(resp) => {
                    last_err = format!("GitHub API 返回 HTTP {}", resp.status());
                }
                Err(e) => {
                    last_err = e.to_string();
                }
            }
        }
        chosen.ok_or_else(|| {
            AppError::Config(format!(
                "未能获取可用的 mpv Windows 发行包 ({last_err})，请检查网络代理或手动选择 mpv.exe"
            ))
        })?
    };

    let work_dir = config.cache_dir.join("mpv_download");
    if work_dir.exists() {
        let _ = fs::remove_dir_all(&work_dir);
    }
    fs::create_dir_all(&work_dir)?;

    let archive_path = work_dir.join(&asset.name);
    emit_progress(
        app,
        MpvDownloadStage::Downloading,
        0,
        asset.size,
        Some(4.0),
        format!("开始下载 {} ...", asset.name),
        None,
    );

    let resp = client
        .get(&asset.download_url)
        .send()
        .await
        .map_err(|e| AppError::Config(format!("下载 mpv 压缩包连接失败: {e}")))?;

    if !resp.status().is_success() {
        return Err(AppError::Config(format!(
            "下载 mpv 压缩包失败: HTTP {}",
            resp.status()
        )));
    }

    let total_bytes = resp.content_length().or(asset.size);
    let mut downloaded_bytes: u64 = 0;
    let mut hasher = Sha256::new();
    let mut file = fs::File::create(&archive_path)?;
    let mut stream = resp.bytes_stream();
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    while let Some(chunk_res) = stream.next().await {
        let chunk =
            chunk_res.map_err(|e| AppError::Config(format!("下载流读取中断: {e}")))?;
        file.write_all(&chunk)?;
        hasher.update(&chunk);
        downloaded_bytes += chunk.len() as u64;

        let now = Instant::now();
        if now.duration_since(last_emit) >= Duration::from_millis(120) {
            last_emit = now;
            let pct = total_bytes.map(|tot| {
                if tot > 0 {
                    (4.0 + (downloaded_bytes as f64 / tot as f64) * 88.0).clamp(4.0, 92.0)
                } else {
                    50.0
                }
            });
            let dl_mb = downloaded_bytes as f64 / (1024.0 * 1024.0);
            let msg = match total_bytes {
                Some(tot) if tot > 0 => {
                    let tot_mb = tot as f64 / (1024.0 * 1024.0);
                    format!("正在下载 {} ({dl_mb:.1} MB / {tot_mb:.1} MB)", asset.name)
                }
                _ => format!("正在下载 {} ({dl_mb:.1} MB)", asset.name),
            };
            emit_progress(
                app,
                MpvDownloadStage::Downloading,
                downloaded_bytes,
                total_bytes,
                pct,
                msg,
                None,
            );
        }
    }
    file.flush()?;
    drop(file);
    let digest = hasher.finalize();
    let sha256_hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();

    emit_progress(
        app,
        MpvDownloadStage::Extracting,
        downloaded_bytes,
        total_bytes,
        Some(95.0),
        format!(
            "下载完成 (SHA256 前缀 {})，正在解压安装 mpv...",
            &sha256_hex[..8]
        ),
        None,
    );

    let extract_tmp = work_dir.join("extract_tmp");
    fs::create_dir_all(&extract_tmp)?;

    let target_mpv_dir = resolve_target_mpv_install_dir(config);
    let archive_clone = archive_path.clone();
    let extract_clone = extract_tmp.clone();
    let target_clone = target_mpv_dir.clone();

    let installed_exe = tokio::task::spawn_blocking(move || -> AppResult<PathBuf> {
        extract_archive_with_system_tar(&archive_clone, &extract_clone)?;
        let found_exe = find_file_recursive(&extract_clone, "mpv.exe").ok_or_else(|| {
            AppError::Config("解压后的归档中未找到 mpv.exe".to_string())
        })?;
        let source_root = found_exe.parent().unwrap_or(&extract_clone);
        fs::create_dir_all(&target_clone)?;
        copy_dir_contents_recursive(source_root, &target_clone)?;
        let final_exe = target_clone.join("mpv.exe");
        if !final_exe.is_file() {
            return Err(AppError::Config(
                "复制 mpv 组件到目标目录后未找到 mpv.exe".to_string(),
            ));
        }
        Ok(final_exe)
    })
    .await
    .map_err(|e| AppError::Internal(format!("解压任务异常终止: {e}")))??;

    let _ = fs::remove_dir_all(&work_dir);

    let installed_str = installed_exe.to_string_lossy().to_string();
    let mut updated_settings = config.get_settings().await;
    updated_settings.player.mpv_path = installed_str.clone();
    let _ = config.save_settings(updated_settings).await;

    let detection = config.detect_mpv(Some(installed_str.clone())).await;
    emit_progress(
        app,
        MpvDownloadStage::Done,
        downloaded_bytes,
        total_bytes,
        Some(100.0),
        format!(
            "mpv 内核已就绪 ({})",
            detection.version.as_deref().unwrap_or("已验证")
        ),
        Some(installed_str),
    );

    Ok(detection)
}

fn build_download_http_client(network: &NetworkSettings) -> AppResult<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .user_agent("EmbyMpvDesktopClient/0.2.0")
        .danger_accept_invalid_certs(network.ignore_ssl)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(600));

    match network.proxy_mode {
        NetworkProxyMode::Direct => {
            builder = builder.no_proxy();
        }
        NetworkProxyMode::Manual => {
            let addr = network.proxy_address.trim();
            if !addr.is_empty() && !addr.eq_ignore_ascii_case("DIRECT") {
                let proxy = reqwest::Proxy::all(addr)
                    .map_err(|e| AppError::Config(format!("无效的代理地址 ({addr}): {e}")))?;
                builder = builder.proxy(proxy);
            }
        }
        NetworkProxyMode::System => {}
    }

    Ok(builder.build()?)
}

fn resolve_target_mpv_install_dir(config: &ConfigState) -> PathBuf {
    if config.is_portable_mode {
        return config.app_exe_dir.join("mpv");
    }

    // In workspace dev (`target\debug`), prefer `<workspace_root>/mpv` if writable
    let exe_str = config.app_exe_dir.to_string_lossy();
    if exe_str.contains(r"\target\") || exe_str.contains("/target/") {
        if let Ok(cwd) = env::current_dir() {
            let root = if cwd.file_name().and_then(|s| s.to_str()) == Some("src-tauri") {
                cwd.parent().map(Path::to_path_buf).unwrap_or(cwd)
            } else {
                cwd
            };
            let cand = root.join("mpv");
            if fs::create_dir_all(&cand).is_ok() {
                return cand;
            }
        }
    } else if config.get_portable_status().can_write_exe_dir {
        let cand = config.app_exe_dir.join("mpv");
        if fs::create_dir_all(&cand).is_ok() {
            return cand;
        }
    }

    config.app_data_dir.join("mpv")
}

fn extract_archive_with_system_tar(archive: &Path, dest: &Path) -> AppResult<()> {
    let sys_tar = PathBuf::from(r"C:\Windows\System32\tar.exe");
    let tar_bin = if sys_tar.is_file() {
        sys_tar
    } else {
        PathBuf::from("tar.exe")
    };

    let mut cmd = Command::new(tar_bin);
    cmd.arg("-xf").arg(archive).arg("-C").arg(dest);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let output = cmd
        .output()
        .map_err(|e| AppError::Config(format!("调用系统 tar.exe 解压失败: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Config(format!(
            "解压 mpv 归档失败: {}",
            stderr.trim()
        )));
    }
    Ok(())
}

fn find_file_recursive(dir: &Path, target_lower: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.eq_ignore_ascii_case(target_lower) {
                    return Some(path);
                }
            }
        } else if path.is_dir() {
            subdirs.push(path);
        }
    }
    for sub in subdirs {
        if let Some(found) = find_file_recursive(&sub, target_lower) {
            return Some(found);
        }
    }
    None
}

fn copy_dir_contents_recursive(src: &Path, dst: &Path) -> AppResult<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if src_path.is_dir() {
            copy_dir_contents_recursive(&src_path, &dst_path)?;
        } else {
            fs::copy(&src_path, &dst_path)?;
        }
    }
    Ok(())
}

fn is_direct_archive_url(url: &str) -> bool {
    let path_part = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    path_part.ends_with(".7z") || path_part.ends_with(".zip") || path_part.ends_with(".tar.xz")
}

fn emit_progress(
    app: &AppHandle,
    stage: MpvDownloadStage,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: Option<f64>,
    message: String,
    resolved_path: Option<String>,
) {
    let payload = MpvDownloadProgressPayload {
        stage,
        downloaded_bytes,
        total_bytes,
        percent,
        message,
        resolved_path,
    };
    let _ = app.emit(CONFIG_EVENT_MPV_DOWNLOAD_PROGRESS, &payload);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_select_best_mpv_asset_prefers_baseline_x86_64() {
        let assets = vec![
            ReleaseAssetInfo {
                name: "mpv-dev-x86_64-20261201-git-abc.7z".to_string(),
                download_url: "https://example.com/dev.7z".to_string(),
                size: Some(100),
            },
            ReleaseAssetInfo {
                name: "mpv-x86_64-v3-20261201-git-abc.7z".to_string(),
                download_url: "https://example.com/v3.7z".to_string(),
                size: Some(200),
            },
            ReleaseAssetInfo {
                name: "mpv-x86_64-20261201-git-abc.7z".to_string(),
                download_url: "https://example.com/baseline.7z".to_string(),
                size: Some(210),
            },
            ReleaseAssetInfo {
                name: "mpv-aarch64-20261201-git-abc.7z".to_string(),
                download_url: "https://example.com/arm64.7z".to_string(),
                size: Some(190),
            },
        ];

        let chosen = select_best_mpv_asset(&assets).expect("should select baseline x86_64");
        assert_eq!(chosen.name, "mpv-x86_64-20261201-git-abc.7z");
    }

    #[test]
    fn test_select_best_mpv_asset_falls_back_to_v3() {
        let assets = vec![ReleaseAssetInfo {
            name: "mpv-x86_64-v3-20261201-git-abc.7z".to_string(),
            download_url: "https://example.com/v3.7z".to_string(),
            size: Some(200),
        }];
        let chosen = select_best_mpv_asset(&assets).expect("should fallback to v3");
        assert_eq!(chosen.name, "mpv-x86_64-v3-20261201-git-abc.7z");
    }
}
