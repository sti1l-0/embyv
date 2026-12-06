use std::{
    env, fs,
    path::{Path, PathBuf},
};

use crate::{error::AppResult, mpv::models::Anime4kPreset};

const DEFAULT_MPV_CONF: &str = include_str!("../../../portable_config/mpv.conf");
const DEFAULT_INPUT_CONF: &str = include_str!("../../../portable_config/input.conf");
const DEFAULT_README_MD: &str = include_str!("../../../portable_config/README.md");
const DEFAULT_STATS_CONF: &str = include_str!("../../../portable_config/script-opts/stats.conf");
const DEFAULT_HOOK_LUA: &str =
    include_str!("../../../portable_config/scripts/emby_client_hook.lua");
const DEFAULT_SHARPEN_GLSL: &str =
    include_str!("../../../portable_config/shaders/cas_light_sharpen.glsl");
const DEFAULT_ANIME4K_LICENSE: &str =
    include_str!("../../../portable_config/shaders/LICENSE-Anime4K.txt");

/// Marker string present exclusively in earlier hand-crafted heuristic placeholder shaders.
/// Any existing `Anime4K_*.glsl` containing this marker is automatically upgraded in-place
/// to the official `bloc97/Anime4K` v4.0.1 CNN shader while custom user shaders stay untouched.
pub const LEGACY_HEURISTIC_ANIME4K_MARKER: &str = "//!DESC Anime4K-v4.x-";

// All 14 official bloc97/Anime4K v4.0.1 CNN GLSL shaders embedded at compile time for seeding & migration
const A4K_CLAMP_HIGHLIGHTS: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Clamp_Highlights.glsl");
const A4K_RESTORE_VL: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Restore_CNN_VL.glsl");
const A4K_RESTORE_M: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Restore_CNN_M.glsl");
const A4K_RESTORE_S: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Restore_CNN_S.glsl");
const A4K_RESTORE_SOFT_VL: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Restore_CNN_Soft_VL.glsl");
const A4K_RESTORE_SOFT_M: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Restore_CNN_Soft_M.glsl");
const A4K_RESTORE_SOFT_S: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Restore_CNN_Soft_S.glsl");
const A4K_UPSCALE_VL: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Upscale_CNN_x2_VL.glsl");
const A4K_UPSCALE_M: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Upscale_CNN_x2_M.glsl");
const A4K_UPSCALE_S: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Upscale_CNN_x2_S.glsl");
const A4K_UPSCALE_DENOISE_VL: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Upscale_Denoise_CNN_x2_VL.glsl");
const A4K_UPSCALE_DENOISE_M: &str =
    include_str!("../../../portable_config/shaders/Anime4K_Upscale_Denoise_CNN_x2_M.glsl");
const A4K_AUTODOWNSCALE_X2: &str =
    include_str!("../../../portable_config/shaders/Anime4K_AutoDownscalePre_x2.glsl");
const A4K_AUTODOWNSCALE_X4: &str =
    include_str!("../../../portable_config/shaders/Anime4K_AutoDownscalePre_x4.glsl");

pub const EMBEDDED_ANIME4K_SHADERS: &[(&str, &str)] = &[
    ("Anime4K_Clamp_Highlights.glsl", A4K_CLAMP_HIGHLIGHTS),
    ("Anime4K_Restore_CNN_VL.glsl", A4K_RESTORE_VL),
    ("Anime4K_Restore_CNN_M.glsl", A4K_RESTORE_M),
    ("Anime4K_Restore_CNN_S.glsl", A4K_RESTORE_S),
    ("Anime4K_Restore_CNN_Soft_VL.glsl", A4K_RESTORE_SOFT_VL),
    ("Anime4K_Restore_CNN_Soft_M.glsl", A4K_RESTORE_SOFT_M),
    ("Anime4K_Restore_CNN_Soft_S.glsl", A4K_RESTORE_SOFT_S),
    ("Anime4K_Upscale_CNN_x2_VL.glsl", A4K_UPSCALE_VL),
    ("Anime4K_Upscale_CNN_x2_M.glsl", A4K_UPSCALE_M),
    ("Anime4K_Upscale_CNN_x2_S.glsl", A4K_UPSCALE_S),
    (
        "Anime4K_Upscale_Denoise_CNN_x2_VL.glsl",
        A4K_UPSCALE_DENOISE_VL,
    ),
    (
        "Anime4K_Upscale_Denoise_CNN_x2_M.glsl",
        A4K_UPSCALE_DENOISE_M,
    ),
    ("Anime4K_AutoDownscalePre_x2.glsl", A4K_AUTODOWNSCALE_X2),
    ("Anime4K_AutoDownscalePre_x4.glsl", A4K_AUTODOWNSCALE_X4),
];

/// Ensures `<portable_config_dir>` and its `scripts/`, `shaders/`, and `script-opts/`
/// subdirectories exist, seeds all default configs + all 14 official `bloc97/Anime4K` v4.0.1
/// `Anime4K_*.glsl` CNN shaders, and automatically upgrades any legacy heuristic `Anime4K-v4.x-*`
/// shaders without overwriting user customizations.
pub fn ensure_portable_config_seeded(portable_dir: &Path) -> AppResult<()> {
    let scripts_dir = portable_dir.join("scripts");
    let shaders_dir = portable_dir.join("shaders");
    let script_opts_dir = portable_dir.join("script-opts");

    fs::create_dir_all(&scripts_dir)?;
    fs::create_dir_all(&shaders_dir)?;
    fs::create_dir_all(&script_opts_dir)?;

    seed_or_upgrade_default_mpv_conf(&portable_dir.join("mpv.conf"))?;
    seed_if_missing(&portable_dir.join("input.conf"), DEFAULT_INPUT_CONF)?;
    seed_if_missing(&portable_dir.join("README.md"), DEFAULT_README_MD)?;
    seed_if_missing(&script_opts_dir.join("stats.conf"), DEFAULT_STATS_CONF)?;
    seed_if_missing(&scripts_dir.join("emby_client_hook.lua"), DEFAULT_HOOK_LUA)?;
    seed_if_missing(
        &shaders_dir.join("cas_light_sharpen.glsl"),
        DEFAULT_SHARPEN_GLSL,
    )?;
    seed_if_missing(
        &shaders_dir.join("LICENSE-Anime4K.txt"),
        DEFAULT_ANIME4K_LICENSE,
    )?;

    for &(filename, source) in EMBEDDED_ANIME4K_SHADERS {
        seed_anime4k_shader(&shaders_dir.join(filename), source)?;
    }

    Ok(())
}

fn seed_if_missing(path: &Path, content: &str) -> AppResult<()> {
    if !path.exists() {
        fs::write(path, content)?;
    }
    Ok(())
}

/// Seeds an official `bloc97/Anime4K` v4.0.1 shader if missing, or upgrades an existing file
/// in-place if and only if it carries our legacy heuristic placeholder marker (`//!DESC Anime4K-v4.x-`).
/// Custom user-modified shaders without that marker are never overwritten.
fn seed_anime4k_shader(path: &Path, official_content: &str) -> AppResult<()> {
    if !path.exists() {
        fs::write(path, official_content)?;
        return Ok(());
    }

    if let Ok(existing) = fs::read_to_string(path) {
        if existing.trim().is_empty() || existing.contains(LEGACY_HEURISTIC_ANIME4K_MARKER) {
            fs::write(path, official_content)?;
        }
    }
    Ok(())
}

/// Seeds `mpv.conf` if missing, or upgrades an unmodified earlier default `mpv.conf` (identified by
/// our canonical header + exact line count of 50 without `scale=`) so existing `appDataDir` installs
/// receive the crisp `spline36`/`mitchell` baseline scalers while preserving any user edits.
fn seed_or_upgrade_default_mpv_conf(path: &Path) -> AppResult<()> {
    if !path.exists() {
        fs::write(path, DEFAULT_MPV_CONF)?;
        return Ok(());
    }

    if let Ok(existing) = fs::read_to_string(path) {
        let normalized = existing.replace("\r\n", "\n");
        let is_unmodified_prev_default = normalized.starts_with(
            "# ============================================================================\n# Emby Desktop Client — Dedicated mpv Portable Configuration (mpv.conf)\n",
        ) && !normalized.contains("\nscale=")
            && normalized.lines().count() == 50;
        if is_unmodified_prev_default {
            fs::write(path, DEFAULT_MPV_CONF)?;
        }
    }
    Ok(())
}

/// Converts a filesystem path into a clean forward-slash absolute path accepted by mpv on Windows
/// (e.g. `D:/User/.../portable_config/shaders/Anime4K_Clamp_Highlights.glsl`, never `\\?\`).
pub fn normalize_mpv_path(path: &Path) -> String {
    let abs: PathBuf = if path.is_absolute() {
        path.to_path_buf()
    } else if let Ok(cwd) = env::current_dir() {
        cwd.join(path)
    } else {
        path.to_path_buf()
    };

    let raw = abs.to_string_lossy();
    let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
    stripped.replace('\\', "/")
}

/// Returns the canonical Anime4K v4.x shader file basenames for the 13 OSD presets
/// matching `58_player_anime4k_submenu.png` (`关闭` + 6 HQ + 6 Fast).
pub fn anime4k_preset_basenames(preset: Anime4kPreset) -> &'static [&'static str] {
    match preset {
        Anime4kPreset::Off => &[],
        Anime4kPreset::HqA => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_VL.glsl",
            "Anime4K_Upscale_CNN_x2_VL.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
        ],
        Anime4kPreset::HqB => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_Soft_VL.glsl",
            "Anime4K_Upscale_CNN_x2_VL.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
        ],
        Anime4kPreset::HqC => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Upscale_Denoise_CNN_x2_VL.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
        ],
        Anime4kPreset::HqAa => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_VL.glsl",
            "Anime4K_Upscale_CNN_x2_VL.glsl",
            "Anime4K_Restore_CNN_M.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
        ],
        Anime4kPreset::HqBb => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_Soft_VL.glsl",
            "Anime4K_Upscale_CNN_x2_VL.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Restore_CNN_Soft_M.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
        ],
        Anime4kPreset::HqCa => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Upscale_Denoise_CNN_x2_VL.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Restore_CNN_M.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
        ],
        Anime4kPreset::FastA => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_M.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_S.glsl",
        ],
        Anime4kPreset::FastB => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_Soft_M.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_S.glsl",
        ],
        Anime4kPreset::FastC => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Upscale_Denoise_CNN_x2_M.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_S.glsl",
        ],
        Anime4kPreset::FastAa => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_M.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
            "Anime4K_Restore_CNN_S.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Upscale_CNN_x2_S.glsl",
        ],
        Anime4kPreset::FastBb => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Restore_CNN_Soft_M.glsl",
            "Anime4K_Upscale_CNN_x2_M.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Restore_CNN_Soft_S.glsl",
            "Anime4K_Upscale_CNN_x2_S.glsl",
        ],
        Anime4kPreset::FastCa => &[
            "Anime4K_Clamp_Highlights.glsl",
            "Anime4K_Upscale_Denoise_CNN_x2_M.glsl",
            "Anime4K_AutoDownscalePre_x2.glsl",
            "Anime4K_AutoDownscalePre_x4.glsl",
            "Anime4K_Restore_CNN_S.glsl",
            "Anime4K_Upscale_CNN_x2_S.glsl",
        ],
    }
}

const ALL_NON_OFF_PRESETS: &[Anime4kPreset] = &[
    Anime4kPreset::HqA,
    Anime4kPreset::HqB,
    Anime4kPreset::HqC,
    Anime4kPreset::HqAa,
    Anime4kPreset::HqBb,
    Anime4kPreset::HqCa,
    Anime4kPreset::FastA,
    Anime4kPreset::FastB,
    Anime4kPreset::FastC,
    Anime4kPreset::FastAa,
    Anime4kPreset::FastBb,
    Anime4kPreset::FastCa,
];

/// Resolves normalized forward-slash absolute filesystem paths for each shader in `preset`,
/// seeding missing default shaders into `portable_dir/shaders/` first so every path exists on disk.
pub fn resolve_shader_paths(preset: Anime4kPreset, portable_dir: &Path) -> Vec<String> {
    let basenames = anime4k_preset_basenames(preset);
    if basenames.is_empty() {
        return Vec::new();
    }

    let _ = ensure_portable_config_seeded(portable_dir);
    let shaders_dir = portable_dir.join("shaders");

    basenames
        .iter()
        .map(|name| normalize_mpv_path(&shaders_dir.join(name)))
        .collect()
}

/// Matches a list of active mpv shader paths (by file basename) back to a known `Anime4kPreset`.
/// Returns `None` if an incomplete/custom shader chain is active.
pub fn infer_preset_from_shaders(active_shaders: &[String]) -> Option<Anime4kPreset> {
    if active_shaders.is_empty() {
        return Some(Anime4kPreset::Off);
    }

    let active_basenames: Vec<&str> = active_shaders
        .iter()
        .map(|p| p.rsplit(['/', '\\']).next().unwrap_or(p.as_str()))
        .collect();

    for &candidate in ALL_NON_OFF_PRESETS {
        let expected = anime4k_preset_basenames(candidate);
        if active_basenames.as_slice() == expected {
            return Some(candidate);
        }
    }

    None
}
