use std::io::Write as _;

use flate2::{write::DeflateEncoder, Compression};
use serde_json::json;

use crate::{
    config::models::{NetworkProxyMode, NetworkSettings},
    danmaku::{
        ass::{
            format_ass_time, opacity_percent_to_ass_alpha, render_danmaku_to_ass_string,
            rgb_hex_to_ass_bgr,
        },
        bilibili::{
            clean_bilibili_keyword, decompress_bilibili_dm_bytes, derive_wbi_mixin_key,
            extract_wbi_stem, md5_hex, sign_wbi_query, strip_html_tags, BILIBILI_CID_OFFSET,
        },
        compute_dandan_signature,
        models::{
            DanmakuAutoMatchRequest, DanmakuComment, DanmakuMode, DanmakuSettings,
            DanmakuSourceKind,
        },
        parser::{parse_bilibili_xml_str, parse_dandan_comment},
        DanmakuState,
    },
};

#[test]
fn test_rfc1321_md5_and_bilibili_wbi_signature() {
    // Official RFC-1321 MD5 test vectors
    assert_eq!(md5_hex(b""), "d41d8cd98f00b204e9800998ecf8427e");
    assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
    assert_eq!(md5_hex(b"message digest"), "f96b697d7cb7938d525a2f31aaf161d0");
    assert_eq!(
        md5_hex(b"12345678901234567890123456789012345678901234567890123456789012345678901234567890"),
        "57edf4a22be3c955ac49da2e2107b67a"
    );

    // Canonical Bilibili WBI documentation test vector
    let img_key = extract_wbi_stem("https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png").unwrap();
    let sub_key = extract_wbi_stem("https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png").unwrap();
    let mixin = derive_wbi_mixin_key(&img_key, &sub_key);
    assert_eq!(mixin, "ea1db124af3c7062474693fa704f4ff8");

    let signed = sign_wbi_query(
        &[
            ("foo", "114".to_string()),
            ("bar", "514".to_string()),
            ("zab", "1919810".to_string()),
        ],
        &mixin,
        1702204169,
    );
    assert_eq!(
        signed,
        "bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4"
    );

    assert_eq!(
        strip_html_tags(r#"葬送的<em class="keyword">芙莉莲</em> &amp; 冒险"#),
        "葬送的芙莉莲 & 冒险"
    );
    assert_eq!(
        clean_bilibili_keyword("[桜都字幕组] 乱马1/2 (2024).mkv"),
        "乱马1/2"
    );
    assert!(BILIBILI_CID_OFFSET == 1_000_000_000_000);
}

#[test]
fn test_raw_deflate_bilibili_xml_and_dandan_x_signature() {
    let sample_xml = r#"<?xml version="1.0" encoding="UTF-8"?><i><d p="6.50,1,25,16777215,1700000000,0,u1,1">B站原生Deflate弹幕成功！</d></i>"#;
    let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(sample_xml.as_bytes()).unwrap();
    let raw_deflate_bytes = encoder.finish().unwrap();

    // Verify raw headerless RFC-1951 deflate (used by `api.bilibili.com/x/v1/dm/list.so`) decompresses & parses
    let decoded_xml = decompress_bilibili_dm_bytes(&raw_deflate_bytes).unwrap();
    let comments = parse_bilibili_xml_str(&decoded_xml).unwrap();
    assert_eq!(comments.len(), 1);
    assert_eq!(comments[0].text, "B站原生Deflate弹幕成功！");
    assert!((comments[0].time_seconds - 6.5).abs() < 1e-6);

    // Verify DandanPlay Open API v2 `X-Signature = Base64(SHA256(AppId + Timestamp + lower(Path) + AppSecret))`
    let sig = compute_dandan_signature("myAppId", 1700000000, "/api/v2/Match", "mySecretKey");
    let sig_lower = compute_dandan_signature("myAppId", 1700000000, "/api/v2/match", "mySecretKey");
    assert_eq!(sig, sig_lower);
    assert_eq!(sig.len(), 44); // 32-byte SHA256 Base64-encoded

    // Default settings without AppId/AppSecret skip `api.dandanplay.net` (preventing HTTP 403)
    let default_cfg = DanmakuSettings::default();
    assert!(!DanmakuState::is_dandan_usable(&default_cfg));
    let mut keyed_cfg = DanmakuSettings::default();
    keyed_cfg.dandan_app_id = "demo_id".to_string();
    keyed_cfg.dandan_app_secret = "demo_secret".to_string();
    assert!(DanmakuState::is_dandan_usable(&keyed_cfg));
}

#[test]
fn test_dandan_comment_and_bilibili_xml_parsing() {
    let c1 = parse_dandan_comment("12.50,1,16711680,user1", "前方高能预警").unwrap();
    assert!((c1.time_seconds - 12.5).abs() < 1e-6);
    assert_eq!(c1.mode, DanmakuMode::Scroll);
    assert_eq!(c1.color_hex, "#FF0000");
    assert_eq!(c1.text, "前方高能预警");

    let c_top = parse_dandan_comment("3.2,5,65280,u2", "顶部弹幕").unwrap();
    assert_eq!(c_top.mode, DanmakuMode::Top);
    assert_eq!(c_top.color_hex, "#00FF00");

    let c_bot = parse_dandan_comment("8.0,4,255,u3", "底部打卡").unwrap();
    assert_eq!(c_bot.mode, DanmakuMode::Bottom);
    assert_eq!(c_bot.color_hex, "#0000FF");

    let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<i>
  <chatserver>chat.bilibili.com</chatserver>
  <d p="25.40,1,25,16777215,1700000000,0,abcd,1001">第二条滚动 &amp; 测试</d>
  <d p="4.10,5,25,16724838,1700000001,0,efgh,1002">第一条顶部弹幕</d>
  <d p="9.00,7,25,16777215,1700000002,0,ijkl,1003">["scripted_bas_ignored"]</d>
</i>"#;

    let list = parse_bilibili_xml_str(xml).unwrap();
    assert_eq!(list.len(), 2);
    assert!((list[0].time_seconds - 4.10).abs() < 1e-6);
    assert_eq!(list[0].mode, DanmakuMode::Top);
    assert_eq!(list[0].color_hex, "#FF3366");
    assert_eq!(list[1].text, "第二条滚动 & 测试");
    assert_eq!(list[1].font_size, Some(25));
}

#[test]
fn test_ass_bgr_alpha_and_lane_collision_avoidance() {
    assert_eq!(rgb_hex_to_ass_bgr("#FF3366"), "&H6633FF&");
    assert_eq!(rgb_hex_to_ass_bgr("#FFFFFF"), "&HFFFFFF&");
    assert_eq!(opacity_percent_to_ass_alpha(100), 0x00);
    assert_eq!(opacity_percent_to_ass_alpha(50), 128);
    assert_eq!(format_ass_time(65.432), "0:01:05.43");

    let mut settings = DanmakuSettings::default();
    settings.rows_scroll = 2;
    settings.rows_top = 1;
    settings.opacity = 80;
    settings.delay_seconds = 1.0;

    let comments = vec![
        DanmakuComment {
            time_seconds: 5.0,
            mode: DanmakuMode::Scroll,
            color_hex: "#FFFFFF".to_string(),
            text: "第一行滚动弹幕测试".to_string(),
            font_size: None,
        },
        DanmakuComment {
            time_seconds: 5.0,
            mode: DanmakuMode::Scroll,
            color_hex: "#FF3366".to_string(),
            text: "第二行滚动弹幕测试".to_string(),
            font_size: None,
        },
        DanmakuComment {
            time_seconds: 5.0,
            mode: DanmakuMode::Scroll,
            color_hex: "#00FFAA".to_string(),
            text: "第三行超出上限应被防重叠丢弃".to_string(),
            font_size: None,
        },
        DanmakuComment {
            time_seconds: 5.0,
            mode: DanmakuMode::Top,
            color_hex: "#FFFF00".to_string(),
            text: "顶部居中提示".to_string(),
            font_size: None,
        },
    ];

    let ass = render_danmaku_to_ass_string(&comments, &settings, 1920, 1080);
    assert!(ass.contains("PlayResX: 1920"));
    assert!(ass.contains("PlayResY: 1080"));
    assert!(ass.contains(r"\c&H6633FF&"));
    assert!(ass.contains("第一行滚动弹幕测试"));
    assert!(ass.contains("第二行滚动弹幕测试"));
    assert!(!ass.contains("第三行超出上限应被防重叠丢弃"));
    assert!(ass.contains(r"\an8\pos(960,"));
    assert!(ass.contains("Dialogue: 0,0:00:06.00,"));
}

#[tokio::test]
async fn test_mock_dandanplay_auto_match_and_ass_cache() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = match TcpListener::bind("127.0.0.1:0").await {
        Ok(l) => l,
        Err(_) => return,
    };
    let port = listener.local_addr().unwrap().port();

    let server_task = tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut buf = vec![0u8; 8192];
                let Ok(n) = stream.read(&mut buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req = String::from_utf8_lossy(&buf[..n]);
                let first = req.lines().next().unwrap_or("");

                // Verify X-AppId and X-Signature headers are attached when configured!
                assert!(req.contains("x-appid: test_id") || req.contains("X-AppId: test_id"));
                assert!(req.contains("x-signature:") || req.contains("X-Signature:"));

                let body = if first.starts_with("POST /api/v2/match") {
                    json!({
                        "isMatched": true,
                        "matches": [
                            {
                                "episodeId": 9001,
                                "animeId": 77,
                                "animeTitle": "葬送的芙莉莲",
                                "episodeTitle": "第01话 冒险的终点"
                            }
                        ]
                    })
                    .to_string()
                } else if first.starts_with("GET /api/v2/comment/9001") {
                    json!({
                        "count": 2,
                        "comments": [
                            { "cid": 1, "p": "10.0,1,16777215,u1", "m": "神作开播！" },
                            { "cid": 2, "p": "2.5,5,16776960,u2", "m": "恭迎芙莉莲" }
                        ]
                    })
                    .to_string()
                } else {
                    "{}".to_string()
                };

                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            });
        }
    });

    let tmp_dir = std::env::temp_dir().join(format!("danmaku_test_{}", uuid::Uuid::new_v4()));
    let state = DanmakuState::init(tmp_dir.clone()).unwrap();
    state
        .sync_network(&NetworkSettings {
            ignore_ssl: true,
            proxy_mode: NetworkProxyMode::Direct,
            proxy_address: "DIRECT".to_string(),
        })
        .await;

    let mut settings = DanmakuSettings::default();
    settings.api_base_url = format!("http://127.0.0.1:{port}");
    settings.dandan_app_id = "test_id".to_string();
    settings.dandan_app_secret = "test_secret".to_string();

    let res = state
        .auto_match(
            DanmakuAutoMatchRequest {
                file_name: "original.mkv".to_string(),
                file_size_bytes: None,
                duration_seconds: Some(1440.0),
                series_name: Some("葬送的芙莉莲".to_string()),
                season_number: Some(1),
                episode_number: Some(1),
                title: None,
                generate_ass_for_mpv: Some(true),
                video_width: Some(1920),
                video_height: Some(1080),
            },
            &settings,
            true,
        )
        .await
        .unwrap();

    assert!(res.matched);
    assert_eq!(res.source, DanmakuSourceKind::Dandanplay);
    assert_eq!(res.episode_id, Some(9001));
    assert_eq!(res.comments.len(), 2);
    assert!((res.comments[0].time_seconds - 2.5).abs() < 1e-6);
    assert!(res.status_message.as_deref().unwrap_or("").contains("共 2 条弹幕"));
    let ass_path = res.ass_file_path.expect("generated ass file");
    assert!(!ass_path.contains('\\'));
    assert!(std::path::Path::new(&ass_path).is_file());

    server_task.abort();
    let _ = std::fs::remove_dir_all(&tmp_dir);
}
