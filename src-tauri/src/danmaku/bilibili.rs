//! Zero-config Bilibili Danmaku provider (`src-tauri/src/danmaku/bilibili.rs`).
//! Implements RFC-1321 MD5, Bilibili 64-entry WBI request signing, cached anonymous `buvid3`/`buvid4`
//! session acquisition, PGC (`media_bangumi` + `media_ft`) & UGC (`video`) episode resolution,
//! and raw RFC-1951 deflate / zlib / gzip XML comment decompression.

use std::{
    io::Read,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use flate2::read::{DeflateDecoder, GzDecoder, ZlibDecoder};
use reqwest::{header::HeaderMap, Client};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    danmaku::{
        models::{DanmakuComment, DanmakuMatchCandidate},
        parser::parse_bilibili_xml_str,
    },
    error::{AppError, AppResult},
};

/// Namespace offset encoding a Bilibili `cid` inside `DanmakuMatchCandidate.episode_id`.
/// Values `>= BILIBILI_CID_OFFSET` represent `cid = episode_id - BILIBILI_CID_OFFSET`.
pub const BILIBILI_CID_OFFSET: i64 = 1_000_000_000_000;

const BILIBILI_CHROME_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const WBI_SESSION_TTL: Duration = Duration::from_secs(30 * 60);

/// Official Bilibili 64-index WBI permutation table.
pub const MIXIN_KEY_ENC_TAB: [usize; 64] = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29,
    28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22,
    25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

const MD5_S: [u32; 64] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
    14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15,
    21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K: [u32; 64] = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

/// Pure-Rust RFC-1321 MD5 lowercase hex digest (zero external crate dependency).
pub fn md5_hex(input: &[u8]) -> String {
    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut msg = input.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    let mut a0: u32 = 0x67452301;
    let mut b0: u32 = 0xefcdab89;
    let mut c0: u32 = 0x98badcfe;
    let mut d0: u32 = 0x10325476;

    for chunk in msg.chunks_exact(64) {
        let mut m = [0u32; 16];
        for (i, word) in m.iter_mut().enumerate() {
            let base = i * 4;
            *word = u32::from_le_bytes([chunk[base], chunk[base + 1], chunk[base + 2], chunk[base + 3]]);
        }

        let mut a = a0;
        let mut b = b0;
        let mut c = c0;
        let mut d = d0;

        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let temp = d;
            d = c;
            c = b;
            let rotated = a
                .wrapping_add(f)
                .wrapping_add(MD5_K[i])
                .wrapping_add(m[g])
                .rotate_left(MD5_S[i]);
            b = b.wrapping_add(rotated);
            a = temp;
        }

        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }

    let mut out = String::with_capacity(32);
    for word in [a0, b0, c0, d0] {
        for byte in word.to_le_bytes() {
            out.push_str(&format!("{byte:02x}"));
        }
    }
    out
}

pub fn extract_wbi_stem(url: &str) -> Option<String> {
    let after_slash = url.rsplit('/').next()?;
    let stem = after_slash.split('.').next()?.trim();
    if stem.is_empty() {
        None
    } else {
        Some(stem.to_string())
    }
}

pub fn derive_wbi_mixin_key(img_key: &str, sub_key: &str) -> String {
    let combined = format!("{img_key}{sub_key}");
    let bytes = combined.as_bytes();
    MIXIN_KEY_ENC_TAB
        .iter()
        .filter_map(|&idx| bytes.get(idx).map(|&b| b as char))
        .take(32)
        .collect()
}

/// RFC-3986 / JS `encodeURIComponent`-compatible uppercase percent-encoder (`%20` for space).
pub fn encode_uri_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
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

/// Signs arbitrary query parameters with Bilibili WBI (`wts` + `w_rid`) and returns the full query string.
pub fn sign_wbi_query(params: &[(&str, String)], mixin_key: &str, wts: u64) -> String {
    let mut pairs: Vec<(String, String)> = params
        .iter()
        .map(|(k, v)| {
            let filtered: String = v
                .chars()
                .filter(|c| !matches!(c, '!' | '\'' | '(' | ')' | '*'))
                .collect();
            (k.to_string(), filtered)
        })
        .collect();
    pairs.push(("wts".to_string(), wts.to_string()));
    pairs.sort_by(|a, b| a.0.cmp(&b.0));

    let query = pairs
        .iter()
        .map(|(k, v)| format!("{}={}", encode_uri_component(k), encode_uri_component(v)))
        .collect::<Vec<_>>()
        .join("&");

    let w_rid = md5_hex(format!("{query}{mixin_key}").as_bytes());
    format!("{query}&w_rid={w_rid}")
}

/// Decompresses Bilibili `dm/list.so` / `comment.bilibili.com/*.xml` payloads, supporting:
/// 1) Plain UTF-8 XML (`<?xml` / `<i`)
/// 2) Gzip (`0x1F 0x8B`)
/// 3) Raw headerless RFC-1951 Deflate (Bilibili's standard wire encoding!)
/// 4) Zlib-wrapped Deflate
pub fn decompress_bilibili_dm_bytes(raw: &[u8]) -> AppResult<String> {
    if raw.is_empty() {
        return Err(AppError::Internal("Bilibili 弹幕接口返回空内容".to_string()));
    }

    let trimmed_ascii = {
        let mut slice = raw;
        if slice.starts_with(&[0xEF, 0xBB, 0xBF]) {
            slice = &slice[3..];
        }
        while let Some((&first, rest)) = slice.split_first() {
            if first.is_ascii_whitespace() {
                slice = rest;
            } else {
                break;
            }
        }
        slice
    };

    if trimmed_ascii.starts_with(b"<?xml") || trimmed_ascii.starts_with(b"<i") {
        return Ok(String::from_utf8_lossy(trimmed_ascii).into_owned());
    }

    if raw.len() >= 2 && raw[0] == 0x1F && raw[1] == 0x8B {
        let mut gz = GzDecoder::new(raw);
        let mut decoded = Vec::new();
        if gz.read_to_end(&mut decoded).is_ok() && !decoded.is_empty() {
            return Ok(String::from_utf8_lossy(&decoded).into_owned());
        }
    }

    // Standard Bilibili `dm/list.so` encoding: raw headerless RFC-1951 deflate
    {
        let mut def = DeflateDecoder::new(raw);
        let mut decoded = Vec::new();
        if def.read_to_end(&mut decoded).is_ok() && !decoded.is_empty() {
            let text = String::from_utf8_lossy(&decoded).into_owned();
            if text.contains("<d ") || text.contains("<i>") || text.contains("<?xml") {
                return Ok(text);
            }
        }
    }

    // Fallback: Zlib wrapper
    {
        let mut zl = ZlibDecoder::new(raw);
        let mut decoded = Vec::new();
        if zl.read_to_end(&mut decoded).is_ok() && !decoded.is_empty() {
            let text = String::from_utf8_lossy(&decoded).into_owned();
            if text.contains("<d ") || text.contains("<i>") || text.contains("<?xml") {
                return Ok(text);
            }
        }
    }

    Err(AppError::Internal(
        "无法解压 Bilibili 弹幕数据流（非有效 Deflate/Gzip/XML）".to_string(),
    ))
}

/// Strips HTML highlight tags such as `<em class="keyword">...</em>` and basic HTML entities.
pub fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut inside_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => inside_tag = true,
            '>' => inside_tag = false,
            _ if !inside_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .trim()
        .to_string()
}

/// Cleans media title for Bilibili search (removes `(2024)` year suffixes, `[1080p]` brackets, and file extensions).
pub fn clean_bilibili_keyword(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    // Strip trailing file extension if present
    if let Some((stem, ext)) = s.rsplit_once('.') {
        if !stem.is_empty() && ext.len() <= 4 && ext.chars().all(|c| c.is_ascii_alphanumeric()) {
            s = stem.to_string();
        }
    }

    // Remove `[...]` release tags
    let mut cleaned = String::with_capacity(s.len());
    let mut bracket_depth = 0usize;
    for ch in s.chars() {
        match ch {
            '[' | '【' => bracket_depth += 1,
            ']' | '】' => bracket_depth = bracket_depth.saturating_sub(1),
            _ if bracket_depth == 0 => cleaned.push(ch),
            _ => {}
        }
    }

    // Remove trailing `(YYYY)` or `（YYYY）` year suffix
    let trimmed = cleaned.trim();
    for (open, close) in [('(', ')'), ('（', '）')] {
        if trimmed.ends_with(close) {
            if let Some(pos) = trimmed.rfind(open) {
                let inner = trimmed[pos + open.len_utf8()..trimmed.len() - close.len_utf8()].trim();
                if inner.len() == 4 && inner.chars().all(|c| c.is_ascii_digit()) {
                    return trimmed[..pos].trim().to_string();
                }
            }
        }
    }

    trimmed.to_string()
}

#[derive(Debug, Clone)]
pub struct CachedBiliSession {
    pub buvid3: String,
    pub buvid4: String,
    pub b_nut: u64,
    pub mixin_key: String,
    pub fetched_at: Instant,
}

impl CachedBiliSession {
    pub fn is_fresh(&self) -> bool {
        self.fetched_at.elapsed() < WBI_SESSION_TTL && self.mixin_key.len() == 32
    }

    pub fn cookie_header(&self) -> String {
        if self.buvid4.is_empty() {
            format!("buvid3={}; b_nut={}", self.buvid3, self.b_nut)
        } else {
            format!(
                "buvid3={}; buvid4={}; b_nut={}",
                self.buvid3, self.buvid4, self.b_nut
            )
        }
    }
}

#[derive(Debug, Deserialize)]
struct SpiResponse {
    data: Option<SpiData>,
}

#[derive(Debug, Deserialize)]
struct SpiData {
    #[serde(default)]
    b_3: String,
    #[serde(default)]
    b_4: String,
}

#[derive(Debug, Deserialize)]
struct NavResponse {
    data: Option<NavData>,
}

#[derive(Debug, Deserialize)]
struct NavData {
    wbi_img: Option<NavWbiImg>,
}

#[derive(Debug, Deserialize)]
struct NavWbiImg {
    #[serde(default)]
    img_url: String,
    #[serde(default)]
    sub_url: String,
}

#[derive(Debug, Deserialize)]
struct WbiSearchEnvelope {
    #[serde(default)]
    code: i32,
    data: Option<WbiSearchData>,
}

#[derive(Debug, Deserialize)]
struct WbiSearchData {
    #[serde(default)]
    result: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
struct PgcSeasonEnvelope {
    result: Option<PgcSeasonResult>,
}

#[derive(Debug, Deserialize)]
struct PgcSeasonResult {
    #[serde(default)]
    season_title: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    episodes: Vec<PgcEpisodeItem>,
}

#[derive(Debug, Clone, Deserialize)]
struct PgcEpisodeItem {
    #[serde(default)]
    cid: i64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    long_title: String,
    #[serde(default)]
    badge: String,
}

#[derive(Debug, Deserialize)]
struct UgcViewEnvelope {
    data: Option<UgcViewData>,
}

#[derive(Debug, Deserialize)]
struct UgcViewData {
    #[serde(default)]
    title: String,
    #[serde(default)]
    pages: Vec<UgcPageItem>,
}

#[derive(Debug, Deserialize)]
struct UgcPageItem {
    #[serde(default)]
    cid: i64,
    #[serde(default)]
    page: u32,
    #[serde(default)]
    part: String,
}

fn bilibili_headers(cookie: Option<&str>, referer: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert(
        reqwest::header::USER_AGENT,
        BILIBILI_CHROME_UA.parse().unwrap(),
    );
    headers.insert(
        reqwest::header::ACCEPT,
        "application/json, text/plain, */*".parse().unwrap(),
    );
    if let Ok(ref_val) = referer.parse() {
        headers.insert(reqwest::header::REFERER, ref_val);
    }
    if let Some(ck) = cookie.filter(|s| !s.is_empty()) {
        if let Ok(ck_val) = ck.parse() {
            headers.insert(reqwest::header::COOKIE, ck_val);
        }
    }
    headers
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// Acquires anonymous `buvid3` + `buvid4` cookies and WBI `mixin_key` from Bilibili public web endpoints.
pub async fn fetch_bilibili_session(client: &Client) -> AppResult<CachedBiliSession> {
    let b_nut = now_unix_secs();
    let base_headers = bilibili_headers(None, "https://www.bilibili.com/");

    // 1. Acquire `buvid3` & `buvid4` from `/x/frontend/finger/spi`
    let mut buvid3 = String::new();
    let mut buvid4 = String::new();

    if let Ok(resp) = client
        .get("https://api.bilibili.com/x/frontend/finger/spi")
        .headers(base_headers.clone())
        .send()
        .await
    {
        if let Ok(spi) = resp.json::<SpiResponse>().await {
            if let Some(d) = spi.data {
                buvid3 = d.b_3;
                buvid4 = d.b_4;
            }
        }
    }

    // Fallback: inspect `Set-Cookie` on `https://www.bilibili.com/` or generate valid anonymous buvid3
    if buvid3.is_empty() {
        if let Ok(resp) = client
            .get("https://www.bilibili.com/")
            .headers(base_headers)
            .send()
            .await
        {
            for val in resp.headers().get_all(reqwest::header::SET_COOKIE) {
                if let Ok(s) = val.to_str() {
                    if let Some(rest) = s.strip_prefix("buvid3=") {
                        if let Some(v) = rest.split(';').next() {
                            buvid3 = v.trim().to_string();
                        }
                    } else if let Some(rest) = s.strip_prefix("buvid4=") {
                        if let Some(v) = rest.split(';').next() {
                            buvid4 = v.trim().to_string();
                        }
                    }
                }
            }
        }
    }
    if buvid3.is_empty() {
        buvid3 = format!("{}infoc", Uuid::new_v4().to_string().to_uppercase());
    }

    let cookie_str = if buvid4.is_empty() {
        format!("buvid3={buvid3}; b_nut={b_nut}")
    } else {
        format!("buvid3={buvid3}; buvid4={buvid4}; b_nut={b_nut}")
    };

    // 2. Fetch WBI `img_url` & `sub_url` from `/x/web-interface/nav` (returned even on guest `code == -101`)
    let nav_resp = client
        .get("https://api.bilibili.com/x/web-interface/nav")
        .headers(bilibili_headers(Some(&cookie_str), "https://www.bilibili.com/"))
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("连接 Bilibili WBI 接口失败: {e}")))?;

    let nav_json: NavResponse = nav_resp
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("解析 Bilibili WBI 密钥失败: {e}")))?;

    let wbi_img = nav_json
        .data
        .and_then(|d| d.wbi_img)
        .ok_or_else(|| AppError::Internal("Bilibili 未返回 wbi_img 签名密钥".to_string()))?;

    let img_key = extract_wbi_stem(&wbi_img.img_url)
        .ok_or_else(|| AppError::Internal("无效的 Bilibili img_url".to_string()))?;
    let sub_key = extract_wbi_stem(&wbi_img.sub_url)
        .ok_or_else(|| AppError::Internal("无效的 Bilibili sub_url".to_string()))?;

    let mixin_key = derive_wbi_mixin_key(&img_key, &sub_key);
    if mixin_key.len() != 32 {
        return Err(AppError::Internal("生成的 WBI mixin_key 长度异常".to_string()));
    }

    Ok(CachedBiliSession {
        buvid3,
        buvid4,
        b_nut,
        mixin_key,
        fetched_at: Instant::now(),
    })
}

/// Searches Bilibili PGC (`media_bangumi` + `media_ft`) and UGC (`video`) for matching episode CIDs.
pub async fn search_bilibili_episodes(
    client: &Client,
    session: &CachedBiliSession,
    keyword: &str,
    season_number: Option<u32>,
    episode_number: Option<u32>,
    max_seasons_to_expand: usize,
) -> AppResult<Vec<DanmakuMatchCandidate>> {
    let clean_kw = clean_bilibili_keyword(keyword);
    if clean_kw.is_empty() {
        return Ok(Vec::new());
    }

    let cookie = session.cookie_header();
    let mut candidates: Vec<DanmakuMatchCandidate> = Vec::new();

    // 1. Search PGC (`media_bangumi` for anime + `media_ft` for movies/TV/docs)
    let mut season_hits: Vec<(i64, String)> = Vec::new();
    for search_type in ["media_bangumi", "media_ft"] {
        let wts = now_unix_secs();
        let params = [
            ("search_type", search_type.to_string()),
            ("keyword", clean_kw.clone()),
            ("page", "1".to_string()),
        ];
        let signed = sign_wbi_query(&params, &session.mixin_key, wts);
        let url = format!("https://api.bilibili.com/x/web-interface/wbi/search/type?{signed}");

        if let Ok(resp) = client
            .get(&url)
            .headers(bilibili_headers(Some(&cookie), "https://search.bilibili.com/"))
            .send()
            .await
        {
            if let Ok(env) = resp.json::<WbiSearchEnvelope>().await {
                if env.code == 0 {
                    if let Some(items) = env.data.and_then(|d| d.result) {
                        for item in items {
                            let sid = item
                                .get("season_id")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0);
                            let raw_title = item
                                .get("title")
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            let clean_title = strip_html_tags(raw_title);
                            if sid > 0 && !season_hits.iter().any(|(existing, _)| *existing == sid) {
                                season_hits.push((sid, clean_title));
                            }
                        }
                    }
                }
            }
        }
    }

    // Prioritize matching season number when `season_number > 1`
    if let Some(s_num) = season_number.filter(|&n| n > 1) {
        season_hits.sort_by_key(|(_, title)| {
            if season_title_matches_number(title, s_num) {
                0usize
            } else {
                1usize
            }
        });
    }

    for (season_idx, (season_id, fallback_title)) in season_hits
        .into_iter()
        .take(max_seasons_to_expand.max(1))
        .enumerate()
    {
        let season_url =
            format!("https://api.bilibili.com/pgc/view/web/season?season_id={season_id}");
        if let Ok(resp) = client
            .get(&season_url)
            .headers(bilibili_headers(Some(&cookie), "https://www.bilibili.com/"))
            .send()
            .await
        {
            if let Ok(env) = resp.json::<PgcSeasonEnvelope>().await {
                if let Some(res) = env.result {
                    let anime_title = if !res.season_title.trim().is_empty() {
                        res.season_title
                    } else if !res.title.trim().is_empty() {
                        res.title
                    } else {
                        fallback_title
                    };

                    // Filter out pure trailers (`预告` / `PV`) unless no main episodes exist
                    let non_pv_eps: Vec<&PgcEpisodeItem> = res
                        .episodes
                        .iter()
                        .filter(|ep| {
                            ep.cid > 0
                                && !ep.badge.contains("预告")
                                && !ep.title.eq_ignore_ascii_case("PV")
                        })
                        .collect();
                    let source_eps: Vec<&PgcEpisodeItem> = if non_pv_eps.is_empty() {
                        res.episodes.iter().filter(|ep| ep.cid > 0).collect()
                    } else {
                        non_pv_eps
                    };

                    for (ep_pos, ep) in source_eps.iter().enumerate() {
                        let ep_num_parsed = ep.title.trim().parse::<u32>().ok();
                        let matches_wanted_ep = match episode_number.filter(|&n| n > 0) {
                            Some(wanted) => {
                                ep_num_parsed == Some(wanted)
                                    || (ep_num_parsed.is_none() && (ep_pos as u32 + 1) == wanted)
                            }
                            None => ep_pos == 0,
                        };

                        let ep_label = format_pgc_episode_label(&ep.title, &ep.long_title);
                        let conf = if matches_wanted_ep && season_idx == 0 {
                            0.98
                        } else if matches_wanted_ep {
                            0.90
                        } else {
                            0.70
                        };

                        candidates.push(DanmakuMatchCandidate {
                            episode_id: BILIBILI_CID_OFFSET + ep.cid,
                            anime_id: Some(season_id),
                            anime_title: format!("{anime_title} [B站番剧]"),
                            episode_title: ep_label,
                            provider: "bilibili_pgc".to_string(),
                            confidence: Some(conf),
                        });
                    }
                }
            }
        }
    }

    // Sort high-confidence episode match to index 0 if PGC found matches
    candidates.sort_by(|a, b| {
        b.confidence
            .unwrap_or(0.0)
            .partial_cmp(&a.confidence.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    // 2. Fallback / Supplement: UGC `video` search when PGC yielded nothing (or during manual search)
    if candidates.is_empty() || max_seasons_to_expand > 2 {
        let ugc_kw = match episode_number.filter(|&n| n > 0) {
            Some(ep) => format!("{clean_kw} {ep:02}"),
            None => clean_kw,
        };
        let wts = now_unix_secs();
        let params = [
            ("search_type", "video".to_string()),
            ("keyword", ugc_kw),
            ("page", "1".to_string()),
        ];
        let signed = sign_wbi_query(&params, &session.mixin_key, wts);
        let url = format!("https://api.bilibili.com/x/web-interface/wbi/search/type?{signed}");

        if let Ok(resp) = client
            .get(&url)
            .headers(bilibili_headers(Some(&cookie), "https://search.bilibili.com/"))
            .send()
            .await
        {
            if let Ok(env) = resp.json::<WbiSearchEnvelope>().await {
                if env.code == 0 {
                    if let Some(items) = env.data.and_then(|d| d.result) {
                        for item in items.into_iter().take(3) {
                            let bvid = item
                                .get("bvid")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .trim();
                            if bvid.is_empty() {
                                continue;
                            }
                            let video_title = strip_html_tags(
                                item.get("title").and_then(|v| v.as_str()).unwrap_or(""),
                            );
                            let view_url = format!(
                                "https://api.bilibili.com/x/web-interface/view?bvid={bvid}"
                            );
                            if let Ok(v_resp) = client
                                .get(&view_url)
                                .headers(bilibili_headers(
                                    Some(&cookie),
                                    "https://www.bilibili.com/",
                                ))
                                .send()
                                .await
                            {
                                if let Ok(v_env) = v_resp.json::<UgcViewEnvelope>().await {
                                    if let Some(v_data) = v_env.data {
                                        let main_title = if !v_data.title.trim().is_empty() {
                                            v_data.title
                                        } else {
                                            video_title
                                        };
                                        for p in v_data.pages.into_iter().take(30) {
                                            if p.cid <= 0 {
                                                continue;
                                            }
                                            let is_ep_hit = match episode_number.filter(|&n| n > 0) {
                                                Some(wanted) => p.page == wanted,
                                                None => p.page == 1,
                                            };
                                            let part_label = if p.part.trim().is_empty() {
                                                format!("P{}", p.page)
                                            } else {
                                                format!("P{} {}", p.page, p.part.trim())
                                            };
                                            candidates.push(DanmakuMatchCandidate {
                                                episode_id: BILIBILI_CID_OFFSET + p.cid,
                                                anime_id: None,
                                                anime_title: format!("{main_title} [B站投稿]"),
                                                episode_title: part_label,
                                                provider: "bilibili_ugc".to_string(),
                                                confidence: Some(if is_ep_hit {
                                                    0.82
                                                } else {
                                                    0.55
                                                }),
                                            });
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        candidates.sort_by(|a, b| {
            b.confidence
                .unwrap_or(0.0)
                .partial_cmp(&a.confidence.unwrap_or(0.0))
                .unwrap_or(std::cmp::Ordering::Equal)
        });
    }

    Ok(candidates)
}

/// Downloads and parses XML Danmaku comments for a Bilibili `cid`.
pub async fn fetch_bilibili_cid_comments(
    client: &Client,
    cookie: Option<&str>,
    cid: i64,
) -> AppResult<Vec<DanmakuComment>> {
    if cid <= 0 {
        return Err(AppError::InvalidInput("无效的 Bilibili CID".to_string()));
    }

    let endpoints = [
        format!("https://api.bilibili.com/x/v1/dm/list.so?oid={cid}"),
        format!("https://comment.bilibili.com/{cid}.xml"),
    ];

    let mut last_err: Option<AppError> = None;
    for url in endpoints {
        match client
            .get(&url)
            .headers(bilibili_headers(cookie, "https://www.bilibili.com/"))
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(bytes) = resp.bytes().await {
                    match decompress_bilibili_dm_bytes(&bytes) {
                        Ok(xml_str) => {
                            let clean = xml_str.trim_start_matches('\u{feff}');
                            return parse_bilibili_xml_str(clean);
                        }
                        Err(e) => last_err = Some(e),
                    }
                }
            }
            Ok(resp) => {
                last_err = Some(AppError::Internal(format!(
                    "Bilibili 弹幕接口返回状态码 {}",
                    resp.status().as_u16()
                )));
            }
            Err(e) => {
                last_err = Some(AppError::Network(e));
            }
        }
    }

    Err(last_err.unwrap_or_else(|| AppError::Internal("获取 Bilibili 弹幕失败".to_string())))
}

fn season_title_matches_number(title: &str, season_num: u32) -> bool {
    let cn_num = match season_num {
        2 => "二",
        3 => "三",
        4 => "四",
        5 => "五",
        6 => "六",
        _ => "",
    };
    title.contains(&format!("第{season_num}季"))
        || (!cn_num.is_empty() && title.contains(&format!("第{cn_num}季")))
        || title.to_lowercase().contains(&format!("season {season_num}"))
        || title.ends_with(&format!(" {season_num}"))
}

fn format_pgc_episode_label(ep_title: &str, long_title: &str) -> String {
    let t = ep_title.trim();
    let lt = long_title.trim();
    let prefix = if t.chars().all(|c| c.is_ascii_digit()) && !t.is_empty() {
        format!("第{t}话")
    } else {
        t.to_string()
    };
    if lt.is_empty() {
        prefix
    } else if prefix.is_empty() {
        lt.to_string()
    } else {
        format!("{prefix} {lt}")
    }
}
