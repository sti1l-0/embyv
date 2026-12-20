use tauri::State;

use crate::{
    emby::models::{
        EmbyFilterTag, EmbyItem, EmbyItemsQuery, EmbyItemsResult, EmbyLibraryView,
        EmbyLoginRequest, EmbySearchQuery, EmbyServerAccount, EmbyUserData, MediaSegmentsResult,
        PlaybackInfoRequest, PlaybackProgressPayload, PlaybackStoppedPayload, PublicServerInfo,
        ResolvedPlaybackSource, ServersSnapshot, TrickplayPreviewResult,
    },
    error::{AppError, AppResult},
    state::AppState,
};

#[tauri::command]
pub async fn emby_ping_server(
    state: State<'_, AppState>,
    server_url: String,
    ignore_ssl: Option<bool>,
) -> AppResult<PublicServerInfo> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .ping_server(&server_url, &settings.network, ignore_ssl)
        .await
}

#[tauri::command]
pub async fn emby_login(
    state: State<'_, AppState>,
    request: EmbyLoginRequest,
) -> AppResult<EmbyServerAccount> {
    let settings = state.config.get_settings().await;
    state.emby.login(request, &settings.network).await
}

#[tauri::command]
pub async fn emby_get_servers(state: State<'_, AppState>) -> AppResult<ServersSnapshot> {
    Ok(state.emby.get_snapshot().await)
}

#[tauri::command]
pub async fn emby_switch_server(
    state: State<'_, AppState>,
    server_id: String,
) -> AppResult<EmbyServerAccount> {
    let mut snap = state.emby.get_snapshot().await;
    let found = snap
        .servers
        .iter()
        .find(|s| s.id == server_id)
        .cloned()
        .ok_or_else(|| AppError::InvalidInput(format!("未找到服务器: {server_id}")))?;
    snap.active_server_id = Some(server_id);
    state.emby.save_snapshot(snap).await?;
    Ok(found)
}

#[tauri::command]
pub async fn emby_remove_server(
    state: State<'_, AppState>,
    server_id: String,
) -> AppResult<ServersSnapshot> {
    let mut snap = state.emby.get_snapshot().await;
    snap.servers.retain(|s| s.id != server_id);
    if snap.active_server_id.as_deref() == Some(server_id.as_str()) {
        snap.active_server_id = snap.servers.first().map(|s| s.id.clone());
    }
    state.emby.save_snapshot(snap).await
}

#[tauri::command]
pub async fn emby_get_views(state: State<'_, AppState>) -> AppResult<Vec<EmbyLibraryView>> {
    let settings = state.config.get_settings().await;
    state.emby.get_views(&settings.network).await
}

#[tauri::command]
pub async fn emby_get_resume_items(
    state: State<'_, AppState>,
    limit: Option<u32>,
    parent_id: Option<String>,
) -> AppResult<Vec<EmbyItem>> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_resume_items(&settings.network, limit, parent_id)
        .await
}

#[tauri::command]
pub async fn emby_get_latest_items(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    include_item_types: Option<String>,
    limit: Option<u32>,
) -> AppResult<Vec<EmbyItem>> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_latest_items(&settings.network, parent_id, include_item_types, limit)
        .await
}

#[tauri::command]
pub async fn emby_get_items(
    state: State<'_, AppState>,
    query: EmbyItemsQuery,
) -> AppResult<EmbyItemsResult> {
    let settings = state.config.get_settings().await;
    state.emby.get_items(&settings.network, query).await
}

#[tauri::command]
pub async fn emby_search(
    state: State<'_, AppState>,
    query: EmbySearchQuery,
) -> AppResult<EmbyItemsResult> {
    let settings = state.config.get_settings().await;
    state.emby.search(&settings.network, query).await
}

#[tauri::command]
pub async fn emby_get_genres(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    include_item_types: Option<String>,
) -> AppResult<Vec<EmbyFilterTag>> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_genres(&settings.network, parent_id, include_item_types)
        .await
}

#[tauri::command]
pub async fn emby_get_item_detail(
    state: State<'_, AppState>,
    item_id: String,
) -> AppResult<EmbyItem> {
    let settings = state.config.get_settings().await;
    state.emby.get_item_detail(&settings.network, &item_id).await
}

#[tauri::command]
pub async fn emby_get_seasons(
    state: State<'_, AppState>,
    series_id: String,
) -> AppResult<Vec<EmbyItem>> {
    let settings = state.config.get_settings().await;
    state.emby.get_seasons(&settings.network, &series_id).await
}

#[tauri::command]
pub async fn emby_get_episodes(
    state: State<'_, AppState>,
    series_id: String,
    season_id: Option<String>,
) -> AppResult<Vec<EmbyItem>> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_episodes(&settings.network, &series_id, season_id)
        .await
}

#[tauri::command]
pub async fn emby_get_person_items(
    state: State<'_, AppState>,
    person_id: String,
    include_item_types: Option<Vec<String>>,
    limit: Option<u32>,
) -> AppResult<EmbyItemsResult> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_person_items(&settings.network, &person_id, include_item_types, limit)
        .await
}

#[tauri::command]
pub async fn emby_get_collections(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    sort_by: Option<String>,
    sort_order: Option<String>,
    start_index: Option<u32>,
    limit: Option<u32>,
    is_favorite: Option<bool>,
) -> AppResult<EmbyItemsResult> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_collections(
            &settings.network,
            parent_id,
            sort_by,
            sort_order,
            start_index,
            limit,
            is_favorite,
        )
        .await
}

#[tauri::command]
pub async fn emby_get_collection_items(
    state: State<'_, AppState>,
    collection_id: String,
    sort_by: Option<String>,
    sort_order: Option<String>,
) -> AppResult<EmbyItemsResult> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_collection_items(&settings.network, &collection_id, sort_by, sort_order)
        .await
}

#[tauri::command]
pub async fn emby_get_trickplay_preview(
    state: State<'_, AppState>,
    item_id: String,
    media_source_id: Option<String>,
    seconds: f64,
    width: Option<u32>,
) -> AppResult<TrickplayPreviewResult> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .get_trickplay_preview(&settings.network, &item_id, media_source_id, seconds, width)
        .await
}

#[tauri::command]
pub async fn emby_get_media_segments(
    state: State<'_, AppState>,
    item_id: String,
    duration_seconds: Option<f64>,
    use_online_db: Option<bool>,
) -> AppResult<MediaSegmentsResult> {
    let settings = state.config.get_settings().await;
    let online = use_online_db.unwrap_or(settings.player.skip_use_online_db);
    state
        .emby
        .get_media_segments(&settings.network, &item_id, duration_seconds, online)
        .await
}

#[tauri::command]
pub async fn emby_toggle_favorite(
    state: State<'_, AppState>,
    item_id: String,
    favorite: bool,
) -> AppResult<EmbyUserData> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .toggle_favorite(&settings.network, &item_id, favorite)
        .await
}

#[tauri::command]
pub async fn emby_toggle_played(
    state: State<'_, AppState>,
    item_id: String,
    played: bool,
) -> AppResult<EmbyUserData> {
    let settings = state.config.get_settings().await;
    state
        .emby
        .toggle_played(&settings.network, &item_id, played)
        .await
}

#[tauri::command]
pub async fn emby_get_playback_info(
    state: State<'_, AppState>,
    request: PlaybackInfoRequest,
) -> AppResult<ResolvedPlaybackSource> {
    let settings = state.config.get_settings().await;
    let _ = state.emby.client_for_network(&settings.network).await?;
    state
        .emby
        .resolve_playback_source(request, settings.network.ignore_ssl)
        .await
}

#[tauri::command]
pub async fn emby_report_playing(
    state: State<'_, AppState>,
    payload: PlaybackProgressPayload,
) -> AppResult<()> {
    let settings = state.config.get_settings().await;
    let _ = state.emby.client_for_network(&settings.network).await?;
    state
        .emby
        .report_playing(payload, settings.network.ignore_ssl)
        .await
}

#[tauri::command]
pub async fn emby_report_progress(
    state: State<'_, AppState>,
    payload: PlaybackProgressPayload,
) -> AppResult<()> {
    let settings = state.config.get_settings().await;
    let _ = state.emby.client_for_network(&settings.network).await?;
    state
        .emby
        .report_progress(payload, settings.network.ignore_ssl)
        .await
}

#[tauri::command]
pub async fn emby_report_stopped(
    state: State<'_, AppState>,
    payload: PlaybackStoppedPayload,
) -> AppResult<()> {
    let settings = state.config.get_settings().await;
    let _ = state.emby.client_for_network(&settings.network).await?;
    state
        .emby
        .report_stopped(payload, settings.network.ignore_ssl)
        .await
}
