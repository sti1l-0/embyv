//! Emby 4.8+ Trickplay Sprite Math, Roku `.bif` Binary Index Frame Extractor, and Chapter Fallback.

use std::collections::HashMap;

use serde::Deserialize;

use crate::emby::{models::EmbyChapter, seconds_to_ticks};

/// Roku `.bif` 8-byte magic header: `\x89BIF\r\n\x1a\n`
pub const ROKU_BIF_MAGIC: [u8; 8] = [0x89, 0x42, 0x49, 0x46, 0x0D, 0x0A, 0x1A, 0x0A];

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawTrickplayInfo {
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    #[serde(default)]
    pub tile_width: u32,
    #[serde(default)]
    pub tile_height: u32,
    #[serde(default)]
    pub thumbnail_count: u32,
    /// Milliseconds per thumbnail (typically `10000` = 10s)
    #[serde(default)]
    pub interval: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComputedSpriteCoords {
    pub tile_index: u32,
    pub sprite_x: u32,
    pub sprite_y: u32,
    pub width: u32,
    pub height: u32,
}

/// Picks the Trickplay resolution bucket closest to `preferred_width` (default `320`).
pub fn select_best_trickplay_bucket<'a>(
    buckets: &'a HashMap<String, RawTrickplayInfo>,
    preferred_width: u32,
) -> Option<(&'a str, &'a RawTrickplayInfo)> {
    buckets
        .iter()
        .filter(|(_, info)| info.width > 0 && info.height > 0 && info.interval > 0)
        .min_by_key(|(key, info)| {
            let parsed_w = key.parse::<u32>().unwrap_or(info.width);
            parsed_w.abs_diff(preferred_width)
        })
        .map(|(k, v)| (k.as_str(), v))
}

/// Computes `(tileIndex, spriteX, spriteY, width, height)` inside an Emby Trickplay M×N tile sheet.
pub fn compute_trickplay_sprite(
    info: &RawTrickplayInfo,
    seconds: f64,
) -> Option<ComputedSpriteCoords> {
    if info.width == 0 || info.height == 0 || info.interval == 0 {
        return None;
    }

    let clamped_sec = if seconds.is_finite() && seconds > 0.0 {
        seconds
    } else {
        0.0
    };
    let raw_index = ((clamped_sec * 1000.0) / (info.interval as f64)).floor() as u32;
    let thumb_index = if info.thumbnail_count > 0 {
        raw_index.min(info.thumbnail_count - 1)
    } else {
        raw_index
    };

    let tile_w = info.tile_width.max(1);
    let tile_h = info.tile_height.max(1);
    let per_tile = tile_w.saturating_mul(tile_h).max(1);

    let tile_index = thumb_index / per_tile;
    let in_tile = thumb_index % per_tile;
    let col = in_tile % tile_w;
    let row = in_tile / tile_w;

    Some(ComputedSpriteCoords {
        tile_index,
        sprite_x: col.saturating_mul(info.width),
        sprite_y: row.saturating_mul(info.height),
        width: info.width,
        height: info.height,
    })
}

/// Parses a Roku `.bif` binary archive in memory and extracts the exact JPEG slice covering `seconds`.
///
/// Binary layout:
/// - `0..8`: Magic `0x89 'B' 'I' 'F' 0x0D 0x0A 0x1A 0x0A`
/// - `8..12`: Version `u32` LE
/// - `12..16`: Frame count `N` (`u32` LE)
/// - `16..20`: Timestamp multiplier in ms (`u32` LE; `0` means `1000` ms)
/// - `64 .. 64 + (N + 1) * 8`: Index table of `(timestamp_u32_le, offset_u32_le)` pairs,
///   terminated by `(0xFFFFFFFF, total_end_offset_u32_le)`.
pub fn extract_bif_jpeg_frame(bif_bytes: &[u8], seconds: f64) -> Option<&[u8]> {
    if bif_bytes.len() < 72 || bif_bytes[0..8] != ROKU_BIF_MAGIC {
        return None;
    }

    let frame_count = u32::from_le_bytes([
        bif_bytes[12],
        bif_bytes[13],
        bif_bytes[14],
        bif_bytes[15],
    ]) as usize;
    if frame_count == 0 {
        return None;
    }

    let raw_mult = u32::from_le_bytes([
        bif_bytes[16],
        bif_bytes[17],
        bif_bytes[18],
        bif_bytes[19],
    ]);
    let multiplier_ms = if raw_mult == 0 { 1000_u64 } else { raw_mult as u64 };

    let table_end = 64_usize.checked_add((frame_count.checked_add(1)?) * 8)?;
    if table_end > bif_bytes.len() {
        return None;
    }

    let entry_at = |idx: usize| -> (u32, usize) {
        let base = 64 + idx * 8;
        let ts = u32::from_le_bytes([
            bif_bytes[base],
            bif_bytes[base + 1],
            bif_bytes[base + 2],
            bif_bytes[base + 3],
        ]);
        let off = u32::from_le_bytes([
            bif_bytes[base + 4],
            bif_bytes[base + 5],
            bif_bytes[base + 6],
            bif_bytes[base + 7],
        ]) as usize;
        (ts, off)
    };

    let clamped_ms = if seconds.is_finite() && seconds > 0.0 {
        (seconds * 1000.0).floor() as u64
    } else {
        0
    };
    let target_ts = (clamped_ms / multiplier_ms).min(u32::MAX as u64 - 1) as u32;

    // Binary-search `0..frame_count` for largest index where `entry.ts <= target_ts`
    let mut lo = 0_usize;
    let mut hi = frame_count;
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        if entry_at(mid).0 <= target_ts {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    let chosen = lo.saturating_sub(1).min(frame_count - 1);

    let (_ts, start_offset) = entry_at(chosen);
    let (_next_ts, end_offset) = entry_at(chosen + 1);

    if start_offset >= end_offset || end_offset > bif_bytes.len() {
        return None;
    }

    Some(&bif_bytes[start_offset..end_offset])
}

/// Finds the active chapter `(chapter_index, &EmbyChapter)` at `seconds`.
pub fn match_chapter_at_seconds(
    chapters: &[EmbyChapter],
    seconds: f64,
) -> Option<(usize, &EmbyChapter)> {
    if chapters.is_empty() {
        return None;
    }
    let target_ticks = seconds_to_ticks(seconds);
    let mut best: Option<(usize, &EmbyChapter)> = None;
    for (idx, ch) in chapters.iter().enumerate() {
        if ch.start_position_ticks <= target_ticks {
            match best {
                None => best = Some((idx, ch)),
                Some((_, prev)) if ch.start_position_ticks >= prev.start_position_ticks => {
                    best = Some((idx, ch));
                }
                _ => {}
            }
        }
    }
    best
}
