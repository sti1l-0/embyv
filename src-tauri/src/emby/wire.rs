//! Defensive Emby / Jellyfin PascalCase wire deserializers (`src-tauri/src/emby/wire.rs`).
//! Gracefully handles `null` vectors/maps, missing fields, and Emby 4.7/4.8/4.9 schema nuances.

use std::collections::HashMap;

use serde::{Deserialize, Deserializer};

use crate::emby::{
    models::{
        EmbyChapter, EmbyExternalUrl, EmbyFilterTag, EmbyImageTags, EmbyItem, EmbyLibraryView,
        EmbyMediaSource, EmbyMediaStream, EmbyPersonRole, EmbyPosterPreview, EmbyUserData,
        PublicServerInfo,
    },
    trickplay::RawTrickplayInfo,
};

/// Deserializes `null` or missing JSON values into `T::default()` (e.g. `"Genres": null` -> `vec![]`).
pub fn null_to_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    D: Deserializer<'de>,
    T: Default + Deserialize<'de>,
{
    let opt = Option::<T>::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

/// Deserializes a map where individual values might be `null` or numbers/strings (e.g. `ProviderIds`).
pub fn deserialize_string_map<'de, D>(deserializer: D) -> Result<HashMap<String, String>, D::Error>
where
    D: Deserializer<'de>,
{
    let opt = Option::<HashMap<String, serde_json::Value>>::deserialize(deserializer)?;
    let mut out = HashMap::new();
    if let Some(raw_map) = opt {
        for (k, v) in raw_map {
            match v {
                serde_json::Value::String(s) if !s.is_empty() => {
                    out.insert(k, s);
                }
                serde_json::Value::Number(n) => {
                    out.insert(k, n.to_string());
                }
                _ => {}
            }
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawPublicServerInfo {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub server_name: String,
    #[serde(default)]
    pub version: String,
    pub local_address: Option<String>,
    pub operating_system: Option<String>,
}

impl From<RawPublicServerInfo> for PublicServerInfo {
    fn from(raw: RawPublicServerInfo) -> Self {
        Self {
            id: raw.id,
            server_name: if raw.server_name.trim().is_empty() {
                "Emby Server".to_string()
            } else {
                raw.server_name
            },
            version: raw.version,
            local_address: raw.local_address,
            operating_system: raw.operating_system,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawAuthUser {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub server_id: Option<String>,
    pub primary_image_tag: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawAuthResponse {
    pub user: RawAuthUser,
    #[serde(default)]
    pub access_token: String,
    pub server_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    rename_all = "PascalCase",
    bound(deserialize = "T: serde::Deserialize<'de>")
)]
pub struct RawItemsEnvelope<T> {
    #[serde(default, deserialize_with = "null_to_default")]
    pub items: Vec<T>,
    pub total_record_count: Option<u32>,
    pub start_index: Option<u32>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawImageTags {
    pub primary: Option<String>,
    pub logo: Option<String>,
    pub thumb: Option<String>,
    pub banner: Option<String>,
    pub art: Option<String>,
    pub disc: Option<String>,
}

impl From<RawImageTags> for EmbyImageTags {
    fn from(raw: RawImageTags) -> Self {
        Self {
            primary: raw.primary,
            logo: raw.logo,
            thumb: raw.thumb,
            banner: raw.banner,
            art: raw.art,
            disc: raw.disc,
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawUserData {
    #[serde(default)]
    pub playback_position_ticks: i64,
    #[serde(default)]
    pub play_count: u32,
    #[serde(default)]
    pub is_favorite: bool,
    #[serde(default)]
    pub played: bool,
    pub played_percentage: Option<f64>,
    pub unplayed_item_count: Option<u32>,
    pub last_played_date: Option<String>,
}

impl From<RawUserData> for EmbyUserData {
    fn from(raw: RawUserData) -> Self {
        Self {
            playback_position_ticks: raw.playback_position_ticks.max(0),
            play_count: raw.play_count,
            is_favorite: raw.is_favorite,
            played: raw.played,
            played_percentage: raw.played_percentage,
            unplayed_item_count: raw.unplayed_item_count,
            last_played_date: raw.last_played_date,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawChapter {
    #[serde(default)]
    pub start_position_ticks: i64,
    #[serde(default)]
    pub name: String,
    pub image_tag: Option<String>,
    pub marker_type: Option<String>,
}

impl From<RawChapter> for EmbyChapter {
    fn from(raw: RawChapter) -> Self {
        Self {
            start_position_ticks: raw.start_position_ticks.max(0),
            name: raw.name,
            image_tag: raw.image_tag,
            marker_type: raw.marker_type,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawMediaStream {
    #[serde(default)]
    pub index: i32,
    #[serde(rename = "Type", default)]
    pub stream_type: String,
    pub codec: Option<String>,
    pub profile: Option<String>,
    pub language: Option<String>,
    pub display_language: Option<String>,
    pub display_title: Option<String>,
    pub title: Option<String>,
    #[serde(default)]
    pub is_default: bool,
    #[serde(default)]
    pub is_forced: bool,
    #[serde(default)]
    pub is_external: bool,
    pub delivery_url: Option<String>,

    pub bit_rate: Option<u64>,
    pub video_range: Option<String>,
    pub bit_depth: Option<u32>,
    pub pixel_format: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub aspect_ratio: Option<String>,
    pub average_frame_rate: Option<f64>,
    pub real_frame_rate: Option<f64>,
    pub color_space: Option<String>,
    pub color_transfer: Option<String>,
    pub color_primaries: Option<String>,

    pub channels: Option<u32>,
    pub channel_layout: Option<String>,
    pub sample_rate: Option<u32>,

    pub is_text_subtitle_stream: Option<bool>,
    pub supports_external_stream: Option<bool>,
}

impl From<RawMediaStream> for EmbyMediaStream {
    fn from(raw: RawMediaStream) -> Self {
        Self {
            index: raw.index,
            stream_type: raw.stream_type,
            codec: raw.codec,
            profile: raw.profile,
            language: raw.language,
            display_language: raw.display_language,
            display_title: raw.display_title,
            title: raw.title,
            is_default: raw.is_default,
            is_forced: raw.is_forced,
            is_external: raw.is_external,
            delivery_url: raw.delivery_url,
            bit_rate: raw.bit_rate,
            video_range: raw.video_range,
            bit_depth: raw.bit_depth,
            pixel_format: raw.pixel_format,
            width: raw.width,
            height: raw.height,
            aspect_ratio: raw.aspect_ratio,
            average_frame_rate: raw.average_frame_rate,
            real_frame_rate: raw.real_frame_rate,
            color_space: raw.color_space,
            color_transfer: raw.color_transfer,
            color_primaries: raw.color_primaries,
            channels: raw.channels,
            channel_layout: raw.channel_layout,
            sample_rate: raw.sample_rate,
            is_text_subtitle_stream: raw.is_text_subtitle_stream,
            supports_external_stream: raw.supports_external_stream,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawMediaSource {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub path: Option<String>,
    pub protocol: Option<String>,
    pub container: Option<String>,
    pub size: Option<u64>,
    pub bitrate: Option<u64>,
    pub run_time_ticks: Option<i64>,
    #[serde(default)]
    pub supports_direct_play: bool,
    #[serde(default)]
    pub supports_direct_stream: bool,
    #[serde(default)]
    pub supports_transcoding: bool,
    pub direct_stream_url: Option<String>,
    pub transcoding_url: Option<String>,
    pub default_audio_stream_index: Option<i32>,
    pub default_subtitle_stream_index: Option<i32>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub media_streams: Vec<RawMediaStream>,
}

impl From<RawMediaSource> for EmbyMediaSource {
    fn from(raw: RawMediaSource) -> Self {
        Self {
            id: raw.id,
            name: raw.name,
            path: raw.path,
            protocol: raw.protocol,
            container: raw.container,
            size: raw.size,
            bitrate: raw.bitrate,
            run_time_ticks: raw.run_time_ticks,
            supports_direct_play: raw.supports_direct_play,
            supports_direct_stream: raw.supports_direct_stream,
            supports_transcoding: raw.supports_transcoding,
            direct_stream_url: raw.direct_stream_url,
            transcoding_url: raw.transcoding_url,
            default_audio_stream_index: raw.default_audio_stream_index,
            default_subtitle_stream_index: raw.default_subtitle_stream_index,
            media_streams: raw.media_streams.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawPerson {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub role: Option<String>,
    #[serde(rename = "Type")]
    pub person_type: Option<String>,
    pub primary_image_tag: Option<String>,
}

impl From<RawPerson> for EmbyPersonRole {
    fn from(raw: RawPerson) -> Self {
        Self {
            id: raw.id,
            name: raw.name,
            role: raw.role,
            person_type: raw.person_type,
            primary_image_tag: raw.primary_image_tag,
        }
    }
}

/// Supports both string entries and `{ "Name": "...", "Id": "..." }` objects (used in `Studios` & `TagItems`).
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum RawNameOrObject {
    Name(String),
    Object {
        #[serde(rename = "Name", default)]
        name: String,
        #[serde(rename = "Id")]
        _id: Option<serde_json::Value>,
    },
}

impl RawNameOrObject {
    pub fn into_name(self) -> String {
        match self {
            RawNameOrObject::Name(s) => s,
            RawNameOrObject::Object { name, .. } => name,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawExternalUrl {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub url: String,
}

impl From<RawExternalUrl> for EmbyExternalUrl {
    fn from(raw: RawExternalUrl) -> Self {
        Self {
            name: raw.name,
            url: raw.url,
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawItemCounts {
    pub movie_count: Option<u32>,
    pub series_count: Option<u32>,
    pub episode_count: Option<u32>,
    pub item_count: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawEmbyItem {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub server_id: String,
    #[serde(default)]
    pub name: String,
    pub original_title: Option<String>,
    pub sort_name: Option<String>,
    #[serde(rename = "Type", default)]
    pub item_type: String,
    pub collection_type: Option<String>,
    pub parent_id: Option<String>,
    pub series_id: Option<String>,
    pub series_name: Option<String>,
    pub season_id: Option<String>,
    pub season_name: Option<String>,
    pub index_number: Option<u32>,
    pub parent_index_number: Option<u32>,
    pub production_year: Option<u32>,
    pub end_date: Option<String>,
    pub premiere_date: Option<String>,
    pub community_rating: Option<f64>,
    pub critic_rating: Option<f64>,
    pub official_rating: Option<String>,
    pub overview: Option<String>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub taglines: Vec<String>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub genres: Vec<String>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub tags: Vec<String>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub tag_items: Vec<RawNameOrObject>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub studios: Vec<RawNameOrObject>,
    pub run_time_ticks: Option<i64>,
    pub size: Option<u64>,
    pub bitrate: Option<u64>,
    pub container: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub child_count: Option<u32>,
    pub recursive_item_count: Option<u32>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub image_tags: RawImageTags,
    #[serde(default, deserialize_with = "null_to_default")]
    pub backdrop_image_tags: Vec<String>,
    pub parent_backdrop_item_id: Option<String>,
    pub parent_backdrop_image_tags: Option<Vec<String>>,
    pub parent_logo_item_id: Option<String>,
    pub parent_logo_image_tag: Option<String>,
    pub series_primary_image_tag: Option<String>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub user_data: RawUserData,
    #[serde(default, deserialize_with = "null_to_default")]
    pub media_sources: Vec<RawMediaSource>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub people: Vec<RawPerson>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub chapters: Vec<RawChapter>,
    #[serde(default, deserialize_with = "deserialize_string_map")]
    pub provider_ids: HashMap<String, String>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub external_urls: Vec<RawExternalUrl>,
    pub item_counts: Option<RawItemCounts>,
    #[serde(default, deserialize_with = "null_to_default")]
    pub trickplay: HashMap<String, HashMap<String, RawTrickplayInfo>>,
}

impl RawEmbyItem {
    pub fn into_item(self, fallback_server_id: &str) -> EmbyItem {
        let mut merged_tags: Vec<String> = Vec::new();
        for t in self.tags {
            let trimmed = t.trim().to_string();
            if !trimmed.is_empty() && !merged_tags.contains(&trimmed) {
                merged_tags.push(trimmed);
            }
        }
        for ti in self.tag_items {
            let name = ti.into_name().trim().to_string();
            if !name.is_empty() && !merged_tags.contains(&name) {
                merged_tags.push(name);
            }
        }

        let studios: Vec<String> = self
            .studios
            .into_iter()
            .map(|s| s.into_name().trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let media_sources: Vec<EmbyMediaSource> =
            self.media_sources.into_iter().map(Into::into).collect();

        // Populate top-level convenience tech fields from primary MediaSource when omitted on item root
        let first_source = media_sources.first();
        let first_video = first_source.and_then(|ms| {
            ms.media_streams
                .iter()
                .find(|s| s.stream_type.eq_ignore_ascii_case("Video"))
        });

        let size = self.size.or_else(|| first_source.and_then(|ms| ms.size));
        let bitrate = self
            .bitrate
            .or_else(|| first_source.and_then(|ms| ms.bitrate))
            .or_else(|| first_video.and_then(|v| v.bit_rate));
        let container = self
            .container
            .or_else(|| first_source.and_then(|ms| ms.container.clone()));
        let width = self.width.or_else(|| first_video.and_then(|v| v.width));
        let height = self.height.or_else(|| first_video.and_then(|v| v.height));
        let run_time_ticks = self
            .run_time_ticks
            .or_else(|| first_source.and_then(|ms| ms.run_time_ticks));

        EmbyItem {
            id: self.id,
            server_id: if self.server_id.is_empty() {
                fallback_server_id.to_string()
            } else {
                self.server_id
            },
            name: self.name,
            original_title: self.original_title,
            sort_name: self.sort_name,
            item_type: self.item_type,
            parent_id: self.parent_id,
            series_id: self.series_id,
            series_name: self.series_name,
            season_id: self.season_id,
            season_name: self.season_name,
            index_number: self.index_number,
            parent_index_number: self.parent_index_number,
            production_year: self.production_year,
            end_date: self.end_date,
            premiere_date: self.premiere_date,
            community_rating: self.community_rating,
            critic_rating: self.critic_rating,
            official_rating: self.official_rating,
            overview: self.overview,
            taglines: self.taglines,
            genres: self.genres,
            tags: merged_tags,
            studios,
            run_time_ticks,
            size,
            bitrate,
            container,
            width,
            height,
            child_count: self.child_count,
            recursive_item_count: self.recursive_item_count,
            image_tags: self.image_tags.into(),
            backdrop_image_tags: self.backdrop_image_tags,
            parent_backdrop_item_id: self.parent_backdrop_item_id,
            parent_backdrop_image_tags: self.parent_backdrop_image_tags,
            parent_logo_item_id: self.parent_logo_item_id,
            parent_logo_image_tag: self.parent_logo_image_tag,
            series_primary_image_tag: self.series_primary_image_tag,
            user_data: self.user_data.into(),
            media_sources,
            people: self.people.into_iter().map(Into::into).collect(),
            chapters: self.chapters.into_iter().map(Into::into).collect(),
            provider_ids: self.provider_ids,
            external_urls: self.external_urls.into_iter().map(Into::into).collect(),
        }
    }

    pub fn into_library_view(
        self,
        fallback_server_id: &str,
        preview_posters: Vec<EmbyPosterPreview>,
    ) -> EmbyLibraryView {
        EmbyLibraryView {
            id: self.id,
            server_id: if self.server_id.is_empty() {
                fallback_server_id.to_string()
            } else {
                self.server_id
            },
            name: self.name,
            collection_type: self
                .collection_type
                .unwrap_or_else(|| "mixed".to_string())
                .to_lowercase(),
            primary_image_tag: self.image_tags.primary,
            backdrop_image_tag: self.backdrop_image_tags.into_iter().next(),
            child_count: self.child_count.or(self.recursive_item_count),
            preview_posters,
        }
    }

    pub fn into_filter_tag(self) -> EmbyFilterTag {
        let count = self.child_count.or_else(|| {
            self.item_counts.and_then(|ic| {
                ic.item_count
                    .or_else(|| match (ic.movie_count, ic.series_count) {
                        (Some(m), Some(s)) => Some(m + s),
                        (Some(m), None) => Some(m),
                        (None, Some(s)) => Some(s),
                        _ => ic.episode_count,
                    })
            })
        });
        EmbyFilterTag {
            id: self.id,
            name: self.name,
            item_count: count,
            preview_posters: None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RawPlaybackInfoResponse {
    #[serde(default, deserialize_with = "null_to_default")]
    pub media_sources: Vec<RawMediaSource>,
    pub play_session_id: Option<String>,
    pub error_code: Option<String>,
}
