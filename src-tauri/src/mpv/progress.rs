use crate::{
    emby::models::{EmbyMediaStream, EMBY_TICKS_PER_SECOND},
    mpv::models::MpvTrackItem,
};

const TICKS_PER_SEC_F64: f64 = EMBY_TICKS_PER_SECOND as f64;

/// Converts floating-point playback seconds (`time-pos`) into 100ns Emby `PositionTicks`.
#[inline]
pub fn seconds_to_ticks(seconds: f64) -> i64 {
    if !seconds.is_finite() || seconds <= 0.0 {
        0
    } else {
        (seconds * TICKS_PER_SEC_F64).round() as i64
    }
}

/// Converts 100ns Emby ticks (`PlaybackPositionTicks` / `RunTimeTicks`) into seconds.
#[inline]
pub fn ticks_to_seconds(ticks: i64) -> f64 {
    if ticks <= 0 {
        0.0
    } else {
        (ticks as f64) / TICKS_PER_SEC_F64
    }
}

/// Determines whether playback reached the configured watched percentage threshold (e.g. 80%).
#[inline]
pub fn has_completed_watched_threshold(
    position_ticks: i64,
    duration_ticks: i64,
    threshold_percent: u32,
) -> bool {
    if duration_ticks <= 0 || position_ticks <= 0 {
        return false;
    }
    let clamped_pct = threshold_percent.clamp(1, 100) as f64 / 100.0;
    (position_ticks as f64) / (duration_ticks as f64) >= clamped_pct
}

/// Maps an Emby global FFmpeg `MediaStream.Index` for an audio stream to mpv's 1-based `--aid`.
/// Returns `None` if `emby_audio_index` is not found among audio streams (allowing `auto`).
pub fn map_emby_stream_to_mpv_aid(
    media_streams: &[EmbyMediaStream],
    emby_audio_index: i32,
) -> Option<i32> {
    let mut aid_counter = 0_i32;
    for stream in media_streams {
        if stream.stream_type.eq_ignore_ascii_case("Audio") {
            aid_counter += 1;
            if stream.index == emby_audio_index {
                return Some(aid_counter);
            }
        }
    }
    None
}

/// Maps an Emby global FFmpeg `MediaStream.Index` for a subtitle stream to mpv's 1-based `--sid`.
/// Embedded subtitles occupy `1..=K`, and external subtitles loaded via `--sub-file` follow in
/// `K+1..=K+M` order.
pub fn map_emby_stream_to_mpv_sid(
    media_streams: &[EmbyMediaStream],
    external_stream_indices: &[i32],
    emby_sub_index: i32,
) -> Option<i32> {
    let mut sid_counter = 0_i32;
    for stream in media_streams {
        if stream.stream_type.eq_ignore_ascii_case("Subtitle") && !stream.is_external {
            sid_counter += 1;
            if stream.index == emby_sub_index {
                return Some(sid_counter);
            }
        }
    }

    for &ext_idx in external_stream_indices {
        sid_counter += 1;
        if ext_idx == emby_sub_index {
            return Some(sid_counter);
        }
    }

    None
}

/// Reverse-maps an active mpv `aid`/`sid` back to Emby's `MediaStream.Index` when reporting
/// `AudioStreamIndex` / `SubtitleStreamIndex` in `Sessions/Playing/Progress`.
pub fn map_mpv_track_to_emby_stream_index(
    tracks: &[MpvTrackItem],
    track_type: &str,
    mpv_track_id: Option<i32>,
    media_streams: &[EmbyMediaStream],
) -> Option<i32> {
    let target_id = mpv_track_id?;
    if let Some(track) = tracks
        .iter()
        .find(|t| t.track_type == track_type && t.id == target_id)
    {
        if let Some(ff_idx) = track.ff_index {
            return Some(ff_idx);
        }
    }

    // Fallback positional lookup among matching Emby streams
    let emby_type = match track_type {
        "audio" => "Audio",
        "sub" => "Subtitle",
        "video" => "Video",
        _ => return None,
    };
    media_streams
        .iter()
        .filter(|s| s.stream_type.eq_ignore_ascii_case(emby_type))
        .nth((target_id.saturating_sub(1)) as usize)
        .map(|s| s.index)
}
