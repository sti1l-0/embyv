pub mod commands;
pub mod downloader;
pub mod models;

use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
};

use tauri::AppHandle;
use tokio::sync::RwLock;

use crate::error::{AppError, AppResult};
use models::{AppPathsInfo, AppSettings, MpvDetectionResult, PortableStatus};

pub struct ConfigState {
    pub app_data_dir: PathBuf,
    pub app_exe_dir: PathBuf,
    pub portable_marker_file: PathBuf,
    pub is_portable_mode: bool,
    pub portable_config_dir: PathBuf,
    pub settings_file: PathBuf,
    pub servers_file: PathBuf,
    pub logs_dir: PathBuf,
    pub cache_dir: PathBuf,
    minimize_to_tray_cached: AtomicBool,
    settings: RwLock<AppSettings>,
}

impl ConfigState {
    pub fn init(fallback_app_data_dir: PathBuf) -> AppResult<Self> {
        let app_exe_dir = env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .or_else(|| env::current_dir().ok())
            .unwrap_or_else(|| fallback_app_data_dir.clone());

        let portable_marker_file = app_exe_dir.join("portable.mode");
        let is_portable_mode = portable_marker_file.is_file();

        let app_data_dir = if is_portable_mode {
            let portable_data = app_exe_dir.join("data");
            if fs::create_dir_all(&portable_data).is_ok() {
                portable_data
            } else {
                fallback_app_data_dir
            }
        } else {
            fallback_app_data_dir
        };

        fs::create_dir_all(&app_data_dir)?;
        let logs_dir = app_data_dir.join("logs");
        let cache_dir = app_data_dir.join("cache");
        fs::create_dir_all(&logs_dir)?;
        fs::create_dir_all(&cache_dir)?;

        let settings_file = app_data_dir.join("settings.json");
        let servers_file = app_data_dir.join("servers.json");
        let portable_config_dir = if is_portable_mode {
            app_exe_dir.join("portable_config")
        } else {
            resolve_portable_config_dir(&app_data_dir)
        };
        let _ = crate::mpv::portable::ensure_portable_config_seeded(&portable_config_dir);

        let initial_settings = if settings_file.exists() {
            match fs::read_to_string(&settings_file) {
                Ok(raw) => serde_json::from_str::<AppSettings>(&raw).unwrap_or_default(),
                Err(_) => AppSettings::default(),
            }
        } else {
            AppSettings::default()
        };

        let minimize_to_tray = initial_settings.general.minimize_to_tray;

        Ok(Self {
            app_data_dir,
            app_exe_dir,
            portable_marker_file,
            is_portable_mode,
            portable_config_dir,
            settings_file,
            servers_file,
            logs_dir,
            cache_dir,
            minimize_to_tray_cached: AtomicBool::new(minimize_to_tray),
            settings: RwLock::new(initial_settings),
        })
    }

    pub async fn get_settings(&self) -> AppSettings {
        self.settings.read().await.clone()
    }

    pub fn minimize_to_tray_enabled(&self) -> bool {
        self.minimize_to_tray_cached.load(Ordering::SeqCst)
    }

    pub async fn save_settings(&self, next: AppSettings) -> AppResult<AppSettings> {
        let serialized = serde_json::to_string_pretty(&next)?;
        fs::write(&self.settings_file, serialized)?;
        self.minimize_to_tray_cached
            .store(next.general.minimize_to_tray, Ordering::SeqCst);
        let mut guard = self.settings.write().await;
        *guard = next.clone();
        Ok(next)
    }

    pub async fn reset_settings(&self) -> AppResult<AppSettings> {
        self.save_settings(AppSettings::default()).await
    }

    pub fn paths_info(&self) -> AppPathsInfo {
        AppPathsInfo {
            app_data_dir: self.app_data_dir.to_string_lossy().to_string(),
            portable_config_dir: self.portable_config_dir.to_string_lossy().to_string(),
            logs_dir: self.logs_dir.to_string_lossy().to_string(),
            cache_dir: self.cache_dir.to_string_lossy().to_string(),
            settings_file: self.settings_file.to_string_lossy().to_string(),
            servers_file: self.servers_file.to_string_lossy().to_string(),
        }
    }

    pub fn get_portable_status(&self) -> PortableStatus {
        let probe_file = self.app_exe_dir.join(".write_probe_tmp");
        let can_write_exe_dir = if self.portable_marker_file.exists() {
            true
        } else if fs::write(&probe_file, b"").is_ok() {
            let _ = fs::remove_file(&probe_file);
            true
        } else {
            false
        };

        PortableStatus {
            is_portable_mode: self.portable_marker_file.is_file(),
            can_write_exe_dir,
            app_exe_dir: self.app_exe_dir.to_string_lossy().to_string(),
            data_root_dir: self.app_data_dir.to_string_lossy().to_string(),
            marker_file_path: self.portable_marker_file.to_string_lossy().to_string(),
        }
    }

    pub fn set_portable_mode(&self, enabled: bool) -> AppResult<PortableStatus> {
        if enabled {
            fs::write(
                &self.portable_marker_file,
                "portable=true\n# Remove this file to revert to %APPDATA% storage on next launch.\n",
            )
            .map_err(|e| {
                AppError::Config(format!(
                    "无法在程序目录创建 portable.mode（可能需要管理员权限或移至非受保护目录）: {e}"
                ))
            })?;
            let portable_data = self.app_exe_dir.join("data");
            let _ = fs::create_dir_all(&portable_data);
        } else if self.portable_marker_file.exists() {
            fs::remove_file(&self.portable_marker_file)
                .map_err(|e| AppError::Config(format!("移除 portable.mode 失败: {e}")))?;
        }
        Ok(self.get_portable_status())
    }

    /// Downloads the latest Windows x86_64 `mpv` release archive, extracts via `tar.exe`,
    /// saves `settings.player.mpv_path`, and emits live `config://mpv-download-progress` events.
    pub async fn download_mpv(
        &self,
        app: &AppHandle,
        mirror_url: Option<String>,
    ) -> AppResult<MpvDetectionResult> {
        downloader::download_and_install_mpv(self, app, mirror_url).await
    }

    /// Detects `mpv.exe` from an explicit path, `./mpv/mpv.exe`, `PATH`, Scoop, Winget, Chocolatey, or Program Files.
    pub async fn detect_mpv(&self, custom_path: Option<String>) -> MpvDetectionResult {
        let configured = match custom_path {
            Some(p) if !p.trim().is_empty() => Some(p.trim().to_string()),
            _ => {
                let s = self.settings.read().await;
                if s.player.mpv_path.trim().is_empty() {
                    None
                } else {
                    Some(s.player.mpv_path.trim().to_string())
                }
            }
        };

        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Some(cfg_path) = configured {
            candidates.push(PathBuf::from(cfg_path));
        }

        // Bundled/portable `./mpv/mpv.exe` sidecar next to executable, app_data_dir, or workspace root
        candidates.push(self.app_exe_dir.join("mpv").join("mpv.exe"));
        candidates.push(self.app_exe_dir.join("mpv.exe"));
        candidates.push(self.app_data_dir.join("mpv").join("mpv.exe"));

        if let Ok(cwd) = env::current_dir() {
            candidates.push(cwd.join("mpv").join("mpv.exe"));
            if let Some(parent) = cwd.parent() {
                candidates.push(parent.join("mpv").join("mpv.exe"));
            }
        }

        // Check `PATH`
        if let Some(path_var) = env::var_os("PATH") {
            for dir in env::split_paths(&path_var) {
                let exe = dir.join("mpv.exe");
                if exe.is_file() && !candidates.contains(&exe) {
                    candidates.push(exe);
                }
            }
        }

        // Common Windows installation roots (Scoop, LocalAppData/Winget, Chocolatey, Program Files)
        if let Some(user_profile) = env::var_os("USERPROFILE") {
            let home = PathBuf::from(user_profile);
            candidates.push(
                home.join("scoop")
                    .join("apps")
                    .join("mpv")
                    .join("current")
                    .join("mpv.exe"),
            );
            candidates.push(home.join("scoop").join("shims").join("mpv.exe"));
        }
        if let Some(local_app_data) = env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local_app_data);
            candidates.push(local.join("Programs").join("mpv").join("mpv.exe"));
            candidates.push(
                local
                    .join("Microsoft")
                    .join("WinGet")
                    .join("Links")
                    .join("mpv.exe"),
            );
        }
        candidates.push(PathBuf::from(r"C:\ProgramData\chocolatey\bin\mpv.exe"));
        candidates.push(PathBuf::from(r"C:\Program Files\mpv\mpv.exe"));
        candidates.push(PathBuf::from(r"C:\Program Files (x86)\mpv\mpv.exe"));

        let mut existing: Vec<PathBuf> = Vec::new();
        for cand in candidates {
            if cand.is_file() && !existing.contains(&cand) {
                existing.push(cand);
            }
        }
        let candidate_strings: Vec<String> = existing
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();

        if let Some(first) = existing.first() {
            let version = probe_mpv_version(first);
            MpvDetectionResult {
                found: true,
                resolved_path: Some(first.to_string_lossy().to_string()),
                version,
                candidates: candidate_strings,
            }
        } else {
            MpvDetectionResult {
                found: false,
                resolved_path: None,
                version: None,
                candidates: candidate_strings,
            }
        }
    }

    pub fn open_portable_config(&self) -> AppResult<String> {
        crate::mpv::portable::ensure_portable_config_seeded(&self.portable_config_dir)?;
        let dir_str = self.portable_config_dir.to_string_lossy().to_string();
        #[cfg(target_os = "windows")]
        {
            Command::new("explorer.exe")
                .arg(&dir_str)
                .spawn()
                .map_err(|e| AppError::Config(format!("无法打开 portable_config 目录: {e}")))?;
        }
        Ok(dir_str)
    }
}

/// Resolves the dedicated `portable_config` folder:
/// 1. `<exe_dir>/portable_config` (portable release mode)
/// 2. `<cwd>/portable_config` or `<cwd>/../portable_config` (workspace dev mode)
/// 3. Fallback `<app_data_dir>/portable_config`
fn resolve_portable_config_dir(app_data_dir: &Path) -> PathBuf {
    if let Ok(exe_path) = env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let adjacent = exe_dir.join("portable_config");
            if adjacent.exists() {
                return adjacent;
            }
        }
    }

    if let Ok(cwd) = env::current_dir() {
        let direct = cwd.join("portable_config");
        if direct.exists() {
            return direct;
        }
        if let Some(parent) = cwd.parent() {
            let parent_cfg = parent.join("portable_config");
            if parent_cfg.exists() {
                return parent_cfg;
            }
            if cwd.file_name().and_then(|n| n.to_str()) == Some("src-tauri") {
                return parent_cfg;
            }
        }
        return direct;
    }

    app_data_dir.join("portable_config")
}

fn probe_mpv_version(mpv_exe: &Path) -> Option<String> {
    let mut cmd = Command::new(mpv_exe);
    cmd.arg("--version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let output = cmd.output().ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.lines().next().map(|l| l.trim().to_string())
}
