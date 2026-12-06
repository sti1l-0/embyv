use tauri::State;

use crate::{
    danmaku::models::{
        DanmakuAutoMatchRequest, DanmakuLoadResult, DanmakuMatchCandidate, DanmakuRenderAssRequest,
    },
    error::AppResult,
    state::AppState,
};

#[tauri::command]
pub async fn danmaku_auto_match(
    state: State<'_, AppState>,
    request: DanmakuAutoMatchRequest,
) -> AppResult<DanmakuLoadResult> {
    let settings = state.config.get_settings().await;
    state.danmaku.sync_network(&settings.network).await;
    state
        .danmaku
        .auto_match(request, &settings.danmaku, settings.network.ignore_ssl)
        .await
}

#[tauri::command]
pub async fn danmaku_search(
    state: State<'_, AppState>,
    keyword: String,
    episode_number: Option<u32>,
) -> AppResult<Vec<DanmakuMatchCandidate>> {
    let settings = state.config.get_settings().await;
    state.danmaku.sync_network(&settings.network).await;
    state
        .danmaku
        .search(
            &keyword,
            episode_number,
            &settings.danmaku,
            settings.network.ignore_ssl,
        )
        .await
}

#[tauri::command]
pub async fn danmaku_load_episode(
    state: State<'_, AppState>,
    episode_id: i64,
    anime_title: Option<String>,
    episode_title: Option<String>,
    generate_ass_for_mpv: Option<bool>,
) -> AppResult<DanmakuLoadResult> {
    let settings = state.config.get_settings().await;
    state.danmaku.sync_network(&settings.network).await;
    state
        .danmaku
        .load_episode(
            episode_id,
            anime_title,
            episode_title,
            generate_ass_for_mpv.unwrap_or(false),
            &settings.danmaku,
            settings.network.ignore_ssl,
        )
        .await
}

#[tauri::command]
pub async fn danmaku_parse_xml(
    state: State<'_, AppState>,
    xml_path: String,
    generate_ass_for_mpv: Option<bool>,
) -> AppResult<DanmakuLoadResult> {
    let settings = state.config.get_settings().await;
    state
        .danmaku
        .parse_xml(&xml_path, generate_ass_for_mpv.unwrap_or(false), &settings.danmaku)
}

#[tauri::command]
pub async fn danmaku_render_ass(
    state: State<'_, AppState>,
    request: DanmakuRenderAssRequest,
) -> AppResult<String> {
    let settings = state.config.get_settings().await;
    state.danmaku.render_ass(request, &settings.danmaku)
}
