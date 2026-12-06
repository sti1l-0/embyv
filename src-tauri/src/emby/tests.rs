use serde_json::json;

use crate::{
    config::models::{NetworkProxyMode, NetworkSettings},
    emby::{
        client::{
            build_auth_headers, build_resolved_playback_source, candidate_server_urls,
            detect_device_name, format_emby_auth_header, format_emby_sort_by,
            format_epoch_iso8601, normalize_candidate_base_url, normalize_container_ext,
            resolve_emby_relative_media_url,
        },
        map_emby_audio_to_mpv_aid, map_emby_sub_to_mpv_sid,
        models::{
            EmbyLoginRequest, EmbyMediaStream, EmbyServerAccount, ExternalSubtitleTrack,
            PlaybackInfoRequest, PlaybackProgressPayload, PlaybackStoppedPayload, ServerProtocol,
        },
        seconds_to_ticks, ticks_to_seconds,
        wire::{RawEmbyItem, RawItemsEnvelope, RawPlaybackInfoResponse},
        EmbyState,
    },
};

fn sample_stream(index: i32, stream_type: &str, is_external: bool) -> EmbyMediaStream {
    EmbyMediaStream {
        index,
        stream_type: stream_type.to_string(),
        codec: Some("hevc".to_string()),
        profile: None,
        language: Some("chi".to_string()),
        display_language: None,
        display_title: Some(format!("{stream_type} #{index}")),
        title: None,
        is_default: index == 1,
        is_forced: false,
        is_external,
        delivery_url: None,
        bit_rate: None,
        video_range: None,
        bit_depth: None,
        pixel_format: None,
        width: None,
        height: None,
        aspect_ratio: None,
        average_frame_rate: None,
        real_frame_rate: None,
        color_space: None,
        color_transfer: None,
        color_primaries: None,
        channels: None,
        channel_layout: None,
        sample_rate: None,
        is_text_subtitle_stream: Some(true),
        supports_external_stream: Some(is_external),
    }
}

#[test]
fn test_url_normalization_and_candidates() {
    let u1 = normalize_candidate_base_url("192.168.1.10", Some(8096), None, None).unwrap();
    assert_eq!(u1, "http://192.168.1.10:8096");
    assert_eq!(
        candidate_server_urls(&u1),
        vec![
            "http://192.168.1.10:8096/emby".to_string(),
            "http://192.168.1.10:8096".to_string()
        ]
    );

    // Port 8920 defaults to HTTPS when scheme omitted
    let u2 = normalize_candidate_base_url("nas.home.local", Some(8920), Some("/emby/"), None).unwrap();
    assert_eq!(u2, "https://nas.home.local:8920/emby");
    assert_eq!(
        candidate_server_urls(&u2),
        vec![
            "https://nas.home.local:8920/emby".to_string(),
            "https://nas.home.local:8920".to_string()
        ]
    );

    // Explicit port in host is preserved over fallback port param
    let u3 = normalize_candidate_base_url("https://emby.example.com:8443/", Some(8096), Some("media/emby"), None).unwrap();
    assert_eq!(u3, "https://emby.example.com:8443/media/emby");
}

#[test]
fn test_emby_authorization_header_formatting() {
    assert_eq!(detect_device_name(), "Embyv Desktop");

    let default_dev = format_emby_auth_header(None, &detect_device_name(), "dev-uuid-123");
    assert_eq!(
        default_dev,
        "Emby UserId=\"\", Client=\"Embyv\", Device=\"Embyv Desktop\", DeviceId=\"dev-uuid-123\", Version=\"0.2.1\""
    );

    let pre_login = format_emby_auth_header(None, "My-PC\"Test", "dev-uuid-123");
    assert_eq!(
        pre_login,
        "Emby UserId=\"\", Client=\"Embyv\", Device=\"My-PCTest\", DeviceId=\"dev-uuid-123\", Version=\"0.2.1\""
    );

    let authed = format_emby_auth_header(Some("user_abc"), "", "dev-uuid-123");
    assert_eq!(
        authed,
        "Emby UserId=\"user_abc\", Client=\"Embyv\", Device=\"Embyv Desktop\", DeviceId=\"dev-uuid-123\", Version=\"0.2.1\""
    );

    let hdrs = build_auth_headers(Some("u1"), Some("tok_999"), "Embyv Desktop", "d1").unwrap();
    assert_eq!(hdrs.get("X-Emby-Token").unwrap(), "tok_999");
    assert!(hdrs.contains_key("X-Emby-Authorization"));
}

#[test]
fn test_ffmpeg_stream_index_to_mpv_aid_and_sid_mapping() {
    // Global FFmpeg indices: Video=0, Audio1=1, Audio2=2, EmbeddedSub1=3, EmbeddedSub2=4, ExternalSub1=5, ExternalSub2=9
    let streams = vec![
        sample_stream(0, "Video", false),
        sample_stream(1, "Audio", false),
        sample_stream(2, "Audio", false),
        sample_stream(3, "Subtitle", false),
        sample_stream(4, "Subtitle", false),
        sample_stream(5, "Subtitle", true),
        sample_stream(9, "Subtitle", true),
    ];
    let ext_subs = vec![
        ExternalSubtitleTrack {
            stream_index: 5,
            title: "CHS ASS".to_string(),
            language: Some("chi".to_string()),
            codec: Some("ass".to_string()),
            url: "http://localhost/sub5.ass".to_string(),
            is_forced: false,
        },
        ExternalSubtitleTrack {
            stream_index: 9,
            title: "ENG SRT".to_string(),
            language: Some("eng".to_string()),
            codec: Some("srt".to_string()),
            url: "http://localhost/sub9.srt".to_string(),
            is_forced: false,
        },
    ];

    assert_eq!(map_emby_audio_to_mpv_aid(&streams, None), None);
    assert_eq!(map_emby_audio_to_mpv_aid(&streams, Some(-1)), None);
    assert_eq!(map_emby_audio_to_mpv_aid(&streams, Some(1)), Some(1));
    assert_eq!(map_emby_audio_to_mpv_aid(&streams, Some(2)), Some(2));
    assert_eq!(map_emby_audio_to_mpv_aid(&streams, Some(99)), None);

    // Embedded subs -> 1..=2, external subs -> 3..=4
    assert_eq!(map_emby_sub_to_mpv_sid(&streams, &ext_subs, None), None);
    assert_eq!(map_emby_sub_to_mpv_sid(&streams, &ext_subs, Some(3)), Some(1));
    assert_eq!(map_emby_sub_to_mpv_sid(&streams, &ext_subs, Some(4)), Some(2));
    assert_eq!(map_emby_sub_to_mpv_sid(&streams, &ext_subs, Some(5)), Some(3));
    assert_eq!(map_emby_sub_to_mpv_sid(&streams, &ext_subs, Some(9)), Some(4));
}

#[test]
fn test_ticks_and_sort_helpers() {
    assert_eq!(seconds_to_ticks(0.0), 0);
    assert_eq!(seconds_to_ticks(-12.5), 0);
    assert_eq!(seconds_to_ticks(f64::NAN), 0);
    assert_eq!(seconds_to_ticks(16.0), 160_000_000);
    assert!((ticks_to_seconds(83_650_000_000) - 8365.0).abs() < 1e-6);

    assert_eq!(format_emby_sort_by(Some("DateCreated")), "DateCreated,SortName");
    assert_eq!(format_emby_sort_by(Some("Random")), "Random");
    assert_eq!(format_emby_sort_by(Some("SortName")), "SortName");
    assert_eq!(format_epoch_iso8601(0), "1970-01-01T00:00:00Z");
}

#[test]
fn test_media_url_resolution_and_playback_info_builder() {
    let base = "http://192.168.1.10:8096/emby";
    // Avoids `/emby/emby` duplication whether Emby returns `/emby/videos/...` or `/videos/...`
    let u1 = resolve_emby_relative_media_url(
        base,
        "/emby/videos/99/master.m3u8?MediaSourceId=ms1",
        "tok123",
    )
    .unwrap();
    assert_eq!(
        u1,
        "http://192.168.1.10:8096/emby/videos/99/master.m3u8?MediaSourceId=ms1&api_key=tok123"
    );

    let u2 = resolve_emby_relative_media_url(
        base,
        "/videos/99/master.m3u8?MediaSourceId=ms1",
        "tok123",
    )
    .unwrap();
    assert_eq!(
        u2,
        "http://192.168.1.10:8096/emby/videos/99/master.m3u8?MediaSourceId=ms1&api_key=tok123"
    );

    assert_eq!(normalize_container_ext(Some("mov,mp4,m4a,3gp")), "mp4");

    let server = EmbyServerAccount {
        id: "local-1".to_string(),
        server_system_id: "sys-1".to_string(),
        protocol: ServerProtocol::Emby,
        display_name: "Home NAS".to_string(),
        server_url: base.to_string(),
        username: "admin".to_string(),
        user_id: "u-1".to_string(),
        access_token: "secret_tok".to_string(),
        device_id: "dev-1".to_string(),
        primary_image_tag: None,
        last_connected_at: None,
        last_watched_at: None,
        is_private: false,
        online: true,
    };

    let raw_pb: RawPlaybackInfoResponse = serde_json::from_value(json!({
        "PlaySessionId": "ps_777",
        "MediaSources": [
            {
                "Id": "ms_4k",
                "Name": "4K HEVC",
                "Container": "mov,mp4,m4a",
                "SupportsDirectPlay": true,
                "SupportsDirectStream": true,
                "SupportsTranscoding": true,
                "MediaStreams": [
                    { "Index": 0, "Type": "Video", "Codec": "hevc", "Width": 3840, "Height": 2160 },
                    { "Index": 1, "Type": "Audio", "Codec": "truehd", "IsDefault": true },
                    { "Index": 4, "Type": "Subtitle", "Codec": "ass", "Language": "chi", "DisplayTitle": "简英双语 ASS", "IsExternal": true }
                ]
            }
        ]
    }))
    .unwrap();

    let resolved = build_resolved_playback_source(
        &server,
        "DesktopPC",
        &PlaybackInfoRequest {
            item_id: "item_42".to_string(),
            media_source_id: Some("ms_4k".to_string()),
            audio_stream_index: Some(1),
            subtitle_stream_index: Some(4),
            start_time_ticks: Some(0),
            max_streaming_bitrate: None,
            force_direct_play: None,
        },
        raw_pb,
    )
    .unwrap();

    assert_eq!(resolved.delivery_method, "DirectPlay");
    assert_eq!(
        resolved.stream_url,
        "http://192.168.1.10:8096/emby/Videos/item_42/original.mp4?DeviceId=dev-1&MediaSourceId=ms_4k&PlaySessionId=ps_777&api_key=secret_tok"
    );
    assert_eq!(resolved.external_subtitles.len(), 1);
    assert_eq!(
        resolved.external_subtitles[0].url,
        "http://192.168.1.10:8096/emby/Videos/item_42/ms_4k/Subtitles/4/Stream.ass?api_key=secret_tok"
    );
}

#[test]
fn test_defensive_emby_json_deserialization() {
    // Verifies graceful handling of explicit nulls, mixed ProviderIds, TagItems + Studios objects, and tech field fallback
    let raw_json = json!({
        "Id": "movie_101",
        "Name": "星际穿越",
        "OriginalTitle": "Interstellar",
        "Type": "Movie",
        "ProductionYear": 2014,
        "CommunityRating": 8.7,
        "Genres": ["科幻", "冒险"],
        "Tags": ["IMAX"],
        "TagItems": [
            { "Name": "IMAX", "Id": 10 },
            { "Name": "诺兰", "Id": "11" }
        ],
        "Studios": [
            { "Name": "Paramount Pictures", "Id": 500 },
            "Warner Bros."
        ],
        "BackdropImageTags": null,
        "People": null,
        "Chapters": [
            { "StartPositionTicks": 0, "Name": "Chapter 1", "MarkerType": "Chapter" }
        ],
        "ProviderIds": {
            "Imdb": "tt0816692",
            "Tmdb": 157336,
            "Tvdb": null
        },
        "UserData": {
            "PlaybackPositionTicks": 3600000000_i64,
            "PlayCount": 1,
            "IsFavorite": true,
            "Played": false
        },
        "MediaSources": [
            {
                "Id": "ms_101",
                "Name": "1080p BluRay",
                "Container": "mkv",
                "Size": 12884901888_u64,
                "Bitrate": 15200000_u64,
                "RunTimeTicks": 101400000000_i64,
                "SupportsDirectPlay": true,
                "MediaStreams": [
                    { "Index": 0, "Type": "Video", "Codec": "hevc", "Width": 1920, "Height": 1080, "BitDepth": 10, "VideoRange": "HDR10" }
                ]
            }
        ]
    });

    let raw_item: RawEmbyItem = serde_json::from_value(raw_json).unwrap();
    let item = raw_item.into_item("fallback_srv");

    assert_eq!(item.id, "movie_101");
    assert_eq!(item.server_id, "fallback_srv");
    assert_eq!(item.tags, vec!["IMAX".to_string(), "诺兰".to_string()]);
    assert_eq!(
        item.studios,
        vec!["Paramount Pictures".to_string(), "Warner Bros.".to_string()]
    );
    assert_eq!(item.provider_ids.get("Imdb").unwrap(), "tt0816692");
    assert_eq!(item.provider_ids.get("Tmdb").unwrap(), "157336");
    assert!(!item.provider_ids.contains_key("Tvdb"));
    assert_eq!(item.width, Some(1920));
    assert_eq!(item.height, Some(1080));
    assert_eq!(item.container.as_deref(), Some("mkv"));
    assert_eq!(item.user_data.playback_position_ticks, 3_600_000_000);
    assert!(item.user_data.is_favorite);

    // Envelope with null Items array must not fail
    let empty_env: RawItemsEnvelope<RawEmbyItem> =
        serde_json::from_value(json!({ "Items": null, "TotalRecordCount": 0 })).unwrap();
    assert!(empty_env.items.is_empty());
}

#[tokio::test]
async fn test_mock_emby_login_views_and_progress_lifecycle() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = match TcpListener::bind("127.0.0.1:0").await {
        Ok(l) => l,
        Err(_) => return, // Skip gracefully if sandbox restricts loopback socket bind
    };
    let port = listener.local_addr().unwrap().port();

    let server_task = tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut buf = vec![0u8; 16384];
                let Ok(n) = stream.read(&mut buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req_str = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_str.lines().next().unwrap_or("");

                let (status, body) = if first_line.starts_with("GET /emby/System/Info/Public") {
                    (
                        "200 OK",
                        json!({
                            "Id": "srv_mock_01",
                            "ServerName": "Mock NAS Emby",
                            "Version": "4.8.10.0"
                        })
                        .to_string(),
                    )
                } else if first_line.starts_with("POST /emby/Users/AuthenticateByName") {
                    (
                        "200 OK",
                        json!({
                            "User": { "Id": "uid_01", "Name": "tester", "ServerId": "srv_mock_01" },
                            "AccessToken": "tok_mock_xyz",
                            "ServerId": "srv_mock_01"
                        })
                        .to_string(),
                    )
                } else if first_line.starts_with("GET /emby/Users/uid_01/Views") {
                    (
                        "200 OK",
                        json!({
                            "Items": [
                                { "Id": "view_movies", "Name": "Movies", "CollectionType": "movies", "ChildCount": 2 }
                            ]
                        })
                        .to_string(),
                    )
                } else if first_line.starts_with("GET /emby/Users/uid_01/Items?") {
                    (
                        "200 OK",
                        json!({
                            "Items": [
                                { "Id": "m1", "Name": "Film 1", "Type": "Movie", "ImageTags": { "Primary": "tag1" } },
                                { "Id": "m2", "Name": "Film 2", "Type": "Movie", "ImageTags": { "Primary": "tag2" } }
                            ],
                            "TotalRecordCount": 2
                        })
                        .to_string(),
                    )
                } else if first_line.starts_with("POST /emby/Items/m1/PlaybackInfo") {
                    (
                        "200 OK",
                        json!({
                            "PlaySessionId": "ps_trans_1",
                            "MediaSources": [
                                {
                                    "Id": "ms_1",
                                    "Name": "1080p",
                                    "Container": "mkv",
                                    "SupportsDirectPlay": false,
                                    "SupportsDirectStream": false,
                                    "SupportsTranscoding": true,
                                    "TranscodingUrl": "/emby/videos/m1/master.m3u8?MediaSourceId=ms_1&PlaySessionId=ps_trans_1",
                                    "MediaStreams": []
                                }
                            ]
                        })
                        .to_string(),
                    )
                } else if first_line.starts_with("POST /emby/Sessions/Playing")
                    || first_line.starts_with("DELETE /emby/Videos/ActiveEncodings")
                {
                    ("204 No Content", String::new())
                } else {
                    ("404 Not Found", "{}".to_string())
                };

                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes()).await;
            });
        }
    });

    let tmp_dir = std::env::temp_dir().join(format!("emby_test_{}", uuid::Uuid::new_v4()));
    let servers_file = tmp_dir.join("servers.json");
    let state = EmbyState::init(servers_file.clone()).unwrap();

    let net = NetworkSettings {
        ignore_ssl: true,
        proxy_mode: NetworkProxyMode::Direct,
        proxy_address: "DIRECT".to_string(),
    };

    let account = state
        .login(
            EmbyLoginRequest {
                protocol: ServerProtocol::Emby,
                display_name: None,
                host: "127.0.0.1".to_string(),
                port: Some(port),
                base_path: None,
                use_https: Some(false),
                username: "tester".to_string(),
                password: Some("pass".to_string()),
                ignore_ssl: Some(true),
            },
            &net,
        )
        .await
        .unwrap();

    assert_eq!(account.display_name, "Mock NAS Emby");
    assert_eq!(account.server_url, format!("http://127.0.0.1:{port}/emby"));
    assert!(servers_file.exists());

    let views = state.get_views(&net).await.unwrap();
    assert_eq!(views.len(), 1);
    assert_eq!(views[0].preview_posters.len(), 2);
    assert_eq!(views[0].preview_posters[0].item_id, "m1");

    let resolved = state
        .resolve_playback_source(
            PlaybackInfoRequest {
                item_id: "m1".to_string(),
                media_source_id: None,
                audio_stream_index: None,
                subtitle_stream_index: None,
                start_time_ticks: Some(0),
                max_streaming_bitrate: None,
                force_direct_play: None,
            },
            true,
        )
        .await
        .unwrap();
    assert_eq!(resolved.delivery_method, "Transcode");
    assert!(resolved.stream_url.contains("api_key=tok_mock_xyz"));

    state
        .report_playing(
            PlaybackProgressPayload {
                item_id: "m1".to_string(),
                media_source_id: "ms_1".to_string(),
                play_session_id: "ps_trans_1".to_string(),
                position_ticks: 0,
                is_paused: false,
                is_muted: false,
                volume_level: Some(100),
                audio_stream_index: None,
                subtitle_stream_index: None,
                play_method: Some("Transcode".to_string()),
                event_name: None,
            },
            true,
        )
        .await
        .unwrap();

    state
        .report_progress(
            PlaybackProgressPayload {
                item_id: "m1".to_string(),
                media_source_id: "ms_1".to_string(),
                play_session_id: "ps_trans_1".to_string(),
                position_ticks: 100_000_000,
                is_paused: false,
                is_muted: false,
                volume_level: Some(80),
                audio_stream_index: None,
                subtitle_stream_index: None,
                play_method: Some("Transcode".to_string()),
                event_name: Some("TimeUpdate".to_string()),
            },
            true,
        )
        .await
        .unwrap();

    state
        .report_stopped(
            PlaybackStoppedPayload {
                item_id: "m1".to_string(),
                media_source_id: "ms_1".to_string(),
                play_session_id: "ps_trans_1".to_string(),
                position_ticks: 250_000_000,
            },
            true,
        )
        .await
        .unwrap();

    let updated = state.get_active_server().await.unwrap();
    assert!(updated.last_watched_at.is_some());

    server_task.abort();
    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_trickplay_sprite_tile_math() {
    use crate::emby::trickplay::{
        compute_trickplay_sprite, select_best_trickplay_bucket, ComputedSpriteCoords,
        RawTrickplayInfo,
    };
    use std::collections::HashMap;

    let info = RawTrickplayInfo {
        width: 320,
        height: 180,
        tile_width: 10,
        tile_height: 10,
        thumbnail_count: 125,
        interval: 10_000, // 10s per frame
    };

    // t = 0s -> thumb 0 -> tile 0, (0, 0)
    assert_eq!(
        compute_trickplay_sprite(&info, 0.0),
        Some(ComputedSpriteCoords {
            tile_index: 0,
            sprite_x: 0,
            sprite_y: 0,
            width: 320,
            height: 180,
        })
    );

    // t = 235s -> thumb 23 -> tile 0, row 2, col 3 -> (960, 360)
    assert_eq!(
        compute_trickplay_sprite(&info, 235.0),
        Some(ComputedSpriteCoords {
            tile_index: 0,
            sprite_x: 3 * 320,
            sprite_y: 2 * 180,
            width: 320,
            height: 180,
        })
    );

    // t = 1055s -> thumb 105 -> tile 1 (since 10x10 = 100 per tile), in_tile = 5 -> row 0, col 5
    assert_eq!(
        compute_trickplay_sprite(&info, 1055.0),
        Some(ComputedSpriteCoords {
            tile_index: 1,
            sprite_x: 5 * 320,
            sprite_y: 0,
            width: 320,
            height: 180,
        })
    );

    // Beyond duration clamps to thumbnail_count - 1 = 124 -> tile 1, in_tile = 24 -> row 2, col 4
    assert_eq!(
        compute_trickplay_sprite(&info, 99_999.0),
        Some(ComputedSpriteCoords {
            tile_index: 1,
            sprite_x: 4 * 320,
            sprite_y: 2 * 180,
            width: 320,
            height: 180,
        })
    );

    let mut buckets = HashMap::new();
    buckets.insert("240".to_string(), RawTrickplayInfo { width: 240, height: 135, interval: 10_000, ..info.clone() });
    buckets.insert("320".to_string(), info);
    let (picked_key, _) = select_best_trickplay_bucket(&buckets, 320).unwrap();
    assert_eq!(picked_key, "320");
}

#[test]
fn test_roku_bif_binary_frame_extraction() {
    use crate::emby::{
        models::EmbyChapter,
        trickplay::{extract_bif_jpeg_frame, match_chapter_at_seconds, ROKU_BIF_MAGIC},
    };

    // Build a valid 3-frame Roku `.bif` binary archive in memory:
    // Frames at ts=0 (0s), ts=10 (10s), ts=20 (20s) with multiplier=1000ms
    let frame0 = b"\xFF\xD8\xFF\xE0FRAME_ZERO_JPEG\xFF\xD9";
    let frame1 = b"\xFF\xD8\xFF\xE0FRAME_TEN_SEC_JPEG\xFF\xD9";
    let frame2 = b"\xFF\xD8\xFF\xE0FRAME_TWENTY_SEC_JPEG\xFF\xD9";

    let frame_count: u32 = 3;
    let table_len = ((frame_count as usize) + 1) * 8;
    let data_start = 64 + table_len;
    let off0 = data_start as u32;
    let off1 = off0 + frame0.len() as u32;
    let off2 = off1 + frame1.len() as u32;
    let off_end = off2 + frame2.len() as u32;

    let mut bif = vec![0u8; off_end as usize];
    bif[0..8].copy_from_slice(&ROKU_BIF_MAGIC);
    bif[8..12].copy_from_slice(&0u32.to_le_bytes()); // version 0
    bif[12..16].copy_from_slice(&frame_count.to_le_bytes());
    bif[16..20].copy_from_slice(&1000u32.to_le_bytes()); // 1000ms multiplier

    let entries: [(u32, u32); 4] = [
        (0, off0),
        (10, off1),
        (20, off2),
        (0xFFFF_FFFF, off_end),
    ];
    for (idx, (ts, off)) in entries.iter().enumerate() {
        let pos = 64 + idx * 8;
        bif[pos..pos + 4].copy_from_slice(&ts.to_le_bytes());
        bif[pos + 4..pos + 8].copy_from_slice(&off.to_le_bytes());
    }
    bif[off0 as usize..off1 as usize].copy_from_slice(frame0);
    bif[off1 as usize..off2 as usize].copy_from_slice(frame1);
    bif[off2 as usize..off_end as usize].copy_from_slice(frame2);

    assert_eq!(extract_bif_jpeg_frame(&bif, 0.0), Some(frame0.as_slice()));
    assert_eq!(extract_bif_jpeg_frame(&bif, 9.9), Some(frame0.as_slice()));
    assert_eq!(extract_bif_jpeg_frame(&bif, 10.0), Some(frame1.as_slice()));
    assert_eq!(extract_bif_jpeg_frame(&bif, 18.4), Some(frame1.as_slice()));
    assert_eq!(extract_bif_jpeg_frame(&bif, 250.0), Some(frame2.as_slice()));
    assert_eq!(extract_bif_jpeg_frame(b"invalid_magic", 5.0), None);

    let chapters = vec![
        EmbyChapter {
            start_position_ticks: 0,
            name: "序章".to_string(),
            image_tag: Some("ch0".to_string()),
            marker_type: None,
        },
        EmbyChapter {
            start_position_ticks: 900_000_000, // 90s
            name: "正片".to_string(),
            image_tag: Some("ch1".to_string()),
            marker_type: None,
        },
    ];
    assert_eq!(match_chapter_at_seconds(&chapters, 45.0).unwrap().0, 0);
    assert_eq!(match_chapter_at_seconds(&chapters, 120.0).unwrap().1.name, "正片");
}
