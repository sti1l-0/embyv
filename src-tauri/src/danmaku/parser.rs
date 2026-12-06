//! Bilibili standard `.xml` and DandanPlay `"p"` string comment parsers (`src-tauri/src/danmaku/parser.rs`).

use quick_xml::{events::Event, Reader, XmlVersion};

use crate::{
    danmaku::models::{DanmakuComment, DanmakuMode},
    error::{AppError, AppResult},
};

pub fn int_color_to_hex(color_int: u32) -> String {
    format!("#{:06X}", color_int & 0xFF_FFFF)
}

pub fn map_danmaku_mode_code(mode_code: i32) -> Option<DanmakuMode> {
    match mode_code {
        1 | 2 | 3 | 6 => Some(DanmakuMode::Scroll),
        5 => Some(DanmakuMode::Top),
        4 => Some(DanmakuMode::Bottom),
        // Skip scripted/BAS special positioning modes (7, 8, 9) so plain text doesn't spam raw JSON
        _ => None,
    }
}

/// Parses a single DandanPlay comment (`"p": "time,mode,colorInt,uid"`).
pub fn parse_dandan_comment(p_attr: &str, text: &str) -> Option<DanmakuComment> {
    let trimmed_text = text.trim();
    if trimmed_text.is_empty() {
        return None;
    }

    let mut parts = p_attr.split(',');
    let time_seconds = parts.next()?.trim().parse::<f64>().ok()?;
    if !time_seconds.is_finite() || time_seconds < 0.0 {
        return None;
    }
    let mode_code = parts
        .next()
        .and_then(|s| s.trim().parse::<i32>().ok())
        .unwrap_or(1);
    let mode = map_danmaku_mode_code(mode_code)?;
    let color_int = parts
        .next()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .unwrap_or(0xFF_FFFF);

    Some(DanmakuComment {
        time_seconds,
        mode,
        color_hex: int_color_to_hex(color_int),
        text: trimmed_text.replace('\r', "").replace('\n', " "),
        font_size: None,
    })
}

/// Parses a Bilibili XML string (`<i><d p="time,mode,fontSize,colorInt,...">text</d></i>`) using `quick-xml 0.42`.
pub fn parse_bilibili_xml_str(xml_content: &str) -> AppResult<Vec<DanmakuComment>> {
    let mut reader = Reader::from_str(xml_content);
    reader.config_mut().trim_text(false);

    let mut comments: Vec<DanmakuComment> = Vec::new();
    let mut current_p: Option<String> = None;
    let mut current_text = String::new();

    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) if e.name().as_ref().eq_ignore_ascii_case("d") => {
                current_p = None;
                current_text.clear();
                for attr in e.attributes().flatten() {
                    if attr.key.as_ref().eq_ignore_ascii_case("p") {
                        if let Ok(val) = attr.normalized_value(XmlVersion::Implicit1_0) {
                            current_p = Some(val.into_owned());
                        }
                    }
                }
            }
            Ok(Event::Text(t)) if current_p.is_some() => {
                current_text.push_str(&t.html_content());
            }
            Ok(Event::GeneralRef(r)) if current_p.is_some() => {
                if let Ok(Some(ch)) = r.resolve_char_ref() {
                    current_text.push(ch);
                } else {
                    let entity = r.html_content();
                    if let Some(resolved) = quick_xml::escape::resolve_xml_entity(&entity) {
                        current_text.push_str(resolved);
                    } else {
                        current_text.push('&');
                        current_text.push_str(&entity);
                        current_text.push(';');
                    }
                }
            }
            Ok(Event::CData(c)) if current_p.is_some() => {
                current_text.push_str(&c.into_inner());
            }
            Ok(Event::End(ref e)) if e.name().as_ref().eq_ignore_ascii_case("d") => {
                if let Some(p_attr) = current_p.take() {
                    if let Some(parsed) = parse_bilibili_d_tag(&p_attr, &current_text) {
                        comments.push(parsed);
                    }
                }
                current_text.clear();
            }
            Ok(Event::Eof) => break,
            Err(err) => {
                return Err(AppError::InvalidInput(format!(
                    "解析 XML 弹幕文件失败: {err}"
                )));
            }
            _ => {}
        }
    }

    comments.sort_by(|a, b| {
        a.time_seconds
            .partial_cmp(&b.time_seconds)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    Ok(comments)
}

fn parse_bilibili_d_tag(p_attr: &str, text: &str) -> Option<DanmakuComment> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    let parts: Vec<&str> = p_attr.split(',').collect();
    if parts.len() < 4 {
        return parse_dandan_comment(p_attr, trimmed);
    }

    let time_seconds = parts[0].trim().parse::<f64>().ok()?;
    if !time_seconds.is_finite() || time_seconds < 0.0 {
        return None;
    }
    let mode_code = parts[1].trim().parse::<i32>().ok().unwrap_or(1);
    let mode = map_danmaku_mode_code(mode_code)?;
    let font_size = parts[2].trim().parse::<u32>().ok();
    let color_int = parts[3].trim().parse::<u32>().ok().unwrap_or(0xFF_FFFF);

    Some(DanmakuComment {
        time_seconds,
        mode,
        color_hex: int_color_to_hex(color_int),
        text: trimmed.replace('\r', "").replace('\n', " "),
        font_size,
    })
}
