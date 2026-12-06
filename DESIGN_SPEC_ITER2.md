# Desktop Media Client (Emby + mpv) — Iteration 2 UI & Visual Design Specification

> **Companion to**: `DESIGN_SPEC_MVP.md` (inherits all core CSS custom properties, dark palette `#0B1118` / `#141920` / `#20262E` / `#F5F7FA`, glassmorphism utilities `.glass-pill` & `.glass-popover`, and `1280 × 776` logical main canvas).  
> **Source of Truth**: Pixel-inspected against the 1:1 exported PNG mockups `24_person_detail.png`, `25_person_detail_scrolled.png`, `31_collections_page.png`, `32_collection_detail.png`, `39_settings_general.png`, `47_settings_interaction.png`, `52_settings_external_player.png`, `53_settings_danmaku.png`, and `61_player_danmaku_settings.png`.  
> **Coordinate System**: All values below are **CSS Logical Pixels (`1x`)**, converted from the `@1.25x` (`1600 × 970` / `2560 × 1440`) PNG exports via `logical_px = png_px ÷ 1.25`.

---

> [!IMPORTANT]
> **Key Visual Discoveries from Iteration 2 PNG Inspection (Read Before Coding)**
> 1. **Portrait & Collection Hero Dimensions (`24`, `32`)**: `00_设计稿说明.md` listed `≈290 × 420`, which is raw `@1.25x` PNG pixels! In logical `1280 × 776` coordinates, the left `2:3` cover on both `PersonDetailPage` (`24`) and `CollectionDetailPage` (`32`) is **`232 × 348 px`** (`border-radius: 16px`), on a **solid `#0B1118` canvas** (no full-bleed blurred hero backdrop).
> 2. **Circular `36 × 36 px` Action Buttons on Person & Collection Detail (`24`, `32`)**: Unlike Movie/Series Detail (`17`/`26`) which use `68 × 34 px` stadium pills above a `224px` Play button, `PersonDetailPage` and `CollectionDetailPage` have **no Play CTA** and render Favorite (`♡`) and More (`⋯`) as **true `36 × 36 px` circles** right below the title/metadata in the right column.
> 3. **AppTitleBar Variants for New Routes (`24`, `31`, `32`)**:
>    - `person-detail` (`24`) & `collection-detail` (`32`): Left `(←)` circle only (no text title); Center empty; Right `(🔍)` circle + `[— ❐ ✕]` capsule (no `(🌐)` icon).
>    - `collections` (`31`): Left `(←)` circle + `合集` (`16px` bold); Center **2-tab segmented capsule `[ 合集 | 收藏 ]`**; Right `(🔍)` circle + `[— ❐ ✕]` capsule.
> 4. **Danmaku Defaults & Dual-Mode Parity (`53`, `61`)**: `开启弹幕` defaults to `ON` (monochrome white `#F5F7FA` switch), `滚动=5 / 顶部=3 / 底部=3`, `缩放=1.0x`, `行间距=4px`, `透明度=100%`, `速度=1.0x`, `随倍速=OFF`. In `embedded_osd`, render via high-FPS `<canvas>` (`z-index: 12`, below OSD scrims/menus); in `external_mpv`, compile comments into a `.ass` track and mount via mpv `--sub-files` / `sub-add`.

---

## 1. Person / Actor Detail Page (`24_person_detail.png`, `25_person_detail_scrolled.png`)

### 1.1 AppBar & Page Container
- **Route**: `{ kind: "person-detail"; personId: string; personName?: string }`
- **AppTitleBar Morph**:
  - Background: `bg-[#0B1118]/88 backdrop-blur-xl`
  - Left: `36 × 36 px` `.glass-pill` `(←)` Back button (`popRoute()`), **no** header text next to arrow.
  - Center: Empty (`data-tauri-drag-region`).
  - Right: `36 × 36 px` `(🔍)` Search button + `108 × 36 px` `[— ❐ ✕]` Window Control Capsule.
- **Page Root**: `min-h-screen w-full bg-[#0B1118] px-9 pt-[76px] pb-14 text-[#F5F7FA]`.

### 1.2 Hero Split Anatomy (`24_person_detail.png`)

```
┌─────────────────────┐   丛志军 (28px Bold #F5F7FA)
│                     │   1927-04-15 · 中国辽宁本溪 (optional subtle meta, 13px white/65%)
│   232 × 348 px      │   (♡)  (⋯)   ← Two 36×36px circular buttons (mt-3.5, gap-2.5)
│   Portrait (2:3)    │
│   radius: 16px      │   [Optional Overview biography, 13px line-height 1.65, 4-line clamp]
│                     │
└─────────────────────┘
```

- **Layout Grid**: `display: grid; grid-template-columns: 232px minmax(0, 1fr); gap: 36px; align-items: start;`
- **Left Portrait (`232 × 348 px`)**:
  - Container: `width: 232px; height: 348px; border-radius: 16px; overflow: hidden; background: #161C24; border: 1px solid rgba(255, 255, 255, 0.08); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);`
  - Image: `buildEmbyImageUrl(activeServer, person.id, "Primary", { tag: person.imageTags.primary, maxWidth: 520 })` (`w-full h-full object-cover`).
  - Missing-photo fallback: Centered `56 × 56 px` `User` outline icon (`stroke: rgba(255,255,255,0.32)`).
- **Right Info Column (`padding-top: 4px`)**:
  - **Person Name**: `font-size: 28px; font-weight: 700; line-height: 1.25; letter-spacing: -0.01em; color: #F5F7FA;`
  - **Optional Birth / Location Subtitle** (if `premiereDate` or `productionLocations` exist): `margin-top: 8px; font-size: 13px; color: rgba(255,255,255,0.62);`
  - **Circular Action Row (`margin-top: 14px; display: flex; align-items: center; gap: 10px`)**:
    1. **Favorite Circle (`♡` / `♥`)**: `width: 36px; height: 36px; border-radius: 9999px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-default);` (`15px` `Heart` icon; when `isFavorite`, `fill-[#FF5A5F] text-[#FF5A5F]`). Calls `embyApi.toggleFavorite(person.id, next)`.
    2. **More Menu Circle (`⋯`)**: `width: 36px; height: 36px; border-radius: 9999px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-default);` -> opens `144px` `.glass-popover` menu (`刷新人物信息`, `复制姓名`).
  - **Optional Biography (`Overview`)**: If `person.overview` is non-empty, render below action buttons (`margin-top: 16px; max-width: 760px; font-size: 13px; line-height: 1.65; color: rgba(255,255,255,0.82);`), clamped to 4 lines with an inline `展开 ⌄` / `收起 ⌃` toggle.

### 1.3 Filmography & External Links (`24_person_detail.png`, `25_person_detail_scrolled.png`)
- **Credits Sections (`margin-top: 32px`, `display: flex; flex-direction: column; gap: 28px`)**:
  - Partition `embyApi.getPersonItems(personId)` into:
    1. **`电影 ›`** (`item.type === "Movie"`)
    2. **`剧集 ›`** (`item.type === "Series"`)
    *(Only render non-empty sections; if both are empty, render `<EmptyState title="暂无参演作品" />`).*
  - **Section Header**: `margin-bottom: 12px; display: inline-flex; align-items: center; gap: 6px; font-size: 17px; font-weight: 700; color: #F5F7FA;` (`电影` + `16px` `ChevronRight` `›`). If a section has `> 7` items, clicking the header toggles between single-row preview (`slice(0, 7)`) and expanded full 7-column grid (`展开全部 N 部`).
  - **Poster Grid**: `display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 26px 16px;` using shared `<PosterCard />` (clicking navigates to `movie-detail` or `series-detail`!).
- **External Links (`25_person_detail_scrolled.png`, `margin-top: 32px`)**:
  - Shown when `providerIds` (`Imdb`, `Tmdb`, `Tvdb`) or `externalUrls` exist.
  - Heading: `外部链接` (`17px` bold `#F5F7FA`, `margin-bottom: 12px`).
  - **Link Capsules (`display: flex; flex-wrap: wrap; gap: 10px`)**:
    - Capsule style: `height: 36px; padding: 0 20px; border-radius: 9999px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-default); display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 500; color: #F5F7FA; hover:bg-white/[0.09] hover:border-white/[0.22]`.
    - Left icon: `14px` `ExternalLink` (`↗` square-arrow icon, `text-white/75`).
    - Standard labels matching `25_person_detail_scrolled.png`: `IMDb` (`https://www.imdb.com/name/{Imdb}`), `TheMovieDb` (`https://www.themoviedb.org/person/{Tmdb}`).

---

## 2. Collections Library (`31`) & Collection Detail Page (`32`)

### 2.1 Collections Browse Page (`31_collections_page.png`)
- **Route**: `{ kind: "collections"; parentId?: string; title?: string }` (entered from Home `合集` card or Library `合集` sub-tab).
- **AppTitleBar Morph (`31_collections_page.png`)**:
  - Left: `(←)` `36 × 36 px` `.glass-pill` back button + `合集` (`16px` bold `#F5F7FA`).
  - **Center Segmented Capsule**: `height: 38px; padding: 3px; border-radius: 9999px;` `.glass-pill` containing **2 tabs**:
    - `合集` (`active`: `bg-[#434A54] text-white`, `h-[30px] px-6 rounded-full text-[13px] font-medium`)
    - `收藏` (filters to `isFavorite: true` BoxSets; shows `03_favorites_empty` state when empty)
  - Right: `(🔍)` `36 × 36 px` Search circle + `[— ❐ ✕]` Window Control Capsule.
- **Sub-Header Toolbar (`padding: 72px 36px 0`, `mb-4 flex items-center justify-between`)**:
  - **Left**: Sort trigger capsule `[ ≡  更新日期  ↓ ]` (`height: 36px; padding: 0 16px; border-radius: 9999px; border: 1px solid var(--border-default); bg-white/[0.04]`), opening the 12-item `.glass-popover` sort menu.
  - **Right**: Single circular View Mode toggle button `(⊞)` (`width: 36px; height: 36px; border-radius: 9999px; border: 1px solid var(--border-default); bg-white/[0.04]`, toggles 7-col `2:3` Grid vs 6-col `16:9` List) + `{totalCount} 项目` (`12.5px text-white/65 tabular-nums`).
- **BoxSet Card Anatomy (`31_collections_page.png`)**:
  - 7-Column Grid: `display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 26px 16px;`
  - Frame: `aspect-[2/3] w-full rounded-[12px] border border-white/[0.06] bg-[#161B22] overflow-hidden` (hover `scale-[1.03] border-white/[0.24]`).
  - Image / Placeholder: Uses `resolvePosterUrl(server, boxset, 400)`; when absent (as in `31_collections_page.png`), renders `#161B22` dark surface with centered `28 × 28 px` `Clapperboard` SVG (`text-white/45`).
  - Title below card (`mt-2`): `13.5px` medium `#F5F7FA` (`line-clamp-2`, e.g. `加勒比海盗（系列）`). Clicking routes to `{ kind: "collection-detail", collectionId: item.id, title: item.name }`.

### 2.2 Collection Detail Page (`32_collection_detail.png`)
- **Route**: `{ kind: "collection-detail"; collectionId: string; title?: string }`
- **AppTitleBar Morph**: Identical to `PersonDetailPage` — Left `(←)` circle only; Center empty; Right `(🔍)` circle + `[— ❐ ✕]`.
- **Hero Split (`padding: 76px 36px 0`, `grid-cols-[232px_minmax(0,1fr)] gap-9 items-start`)**:
  - **Left Cover (`232 × 348 px`, `rounded-[16px]`)**:
    - Shows `BoxSet` primary poster (`maxWidth: 520`), or `#161B22` dark slate card (`border: 1px solid rgba(255,255,255,0.06)`) with centered **`56 × 56 px` `Clapperboard` icon** (`text-white/45`, matching `32_collection_detail.png`).
  - **Right Metadata Column (`padding-top: 4px`)**:
    - **Title**: `font-size: 26px; font-weight: 700; line-height: 1.28; color: #F5F7FA;` (e.g. `加勒比海盗（系列）`).
    - **Rating & Genres Row (`margin-top: 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; font-size: 13.5px; color: #F5F7FA`)**:
      - `OfficialRating` (e.g. `US:PG-13`) + Genres (`Adventure  Fantasy  Action`, derived from `boxset.genres` or aggregated from child items if `boxset.genres` is empty!).
    - **Action Circles (`margin-top: 16px; display: flex; gap: 10px`)**:
      - `36 × 36 px` Favorite circle `(♡)` (`embyApi.toggleFavorite`)
      - `36 × 36 px` More circle `(⋯)` (`按上映年份排序`, `按标题排序`, `刷新`)
    - **Optional Overview**: `margin-top: 14px; max-width: 760px; font-size: 13px; line-height: 1.65; color: rgba(255,255,255,0.82); line-clamp-3`.
- **`项目` Child Items Wall (`padding: 30px 36px 48px`)**:
  - Section title: `项目` (`17px` bold `#F5F7FA`, `margin-bottom: 14px`).
  - 7-Column Grid: `grid-cols-7 gap-x-4 gap-y-[26px]` rendering `<PosterCard />` for every child Movie/Series returned by `embyApi.getCollectionItems(collectionId)`!

---

## 3. Real-Time Danmaku UI (`53_settings_danmaku.png`, `61_player_danmaku_settings.png` & OSD)

### 3.1 `Settings › 弹幕` (`53_settings_danmaku.png`)
- **Sidebar Nav Entry**: Add `{ key: "danmaku", label: "弹幕", group: "播放器" }` inside `SettingsPage.tsx` `220px` left sidebar (right below `mpv 与插件目录` / `外部播放器`, matching `53_settings_danmaku.png`).
- **Grouped Cards & Exact Rows (`#12171E` / `#141920`, `rounded-[16px]`, `min-height: 76px` per row)**:

| Card | # | Icon | Row Title (`14px` `#F5F7FA`) | Subtitle (`12px` `white/58%`) | Right Control & Exact Range / Default |
|---|---|---|---|---|---|
| **Card 1** | 1 | `MessageSquareText` | `开启弹幕` | `数据来源于 DandanPlay API，支持自动匹配番剧与导入本地 XML 弹幕` | **Monochrome Switch** — Default: **`ON`** (`true`) |
| **Card 1** | 2 | `AlignJustify` | `滚动弹幕最大行数` | — | **Slider** `1`–`20` (step `1`) — Default: **`5`** |
| **Card 1** | 3 | `PanelTop` | `顶部弹幕最大行数` | — | **Slider** `0`–`15` (step `1`) — Default: **`3`** |
| **Card 1** | 4 | `PanelBottom` | `底部弹幕最大行数` | — | **Slider** `0`–`15` (step `1`) — Default: **`3`** |
| **Card 2** | 5 | `Type` (`tT`) | `弹幕缩放` | — | **Slider** `0.5`–`2.0` (step `0.1`, suffix `x`) — Default: **`1.0x`** |
| **Card 2** | 6 | `ArrowUpDown` | `弹幕行间距` | — | **Slider** `0`–`24` (step `2`, suffix `px`) — Default: **`4px`** |
| **Card 2** | 7 | `Blend` | `弹幕透明度` | — | **Slider** `10`–`100` (step `5`, suffix `%`) — Default: **`100%`** |
| **Card 2** | 8 | `Gauge` | `弹幕滚动速度` | — | **Slider** `0.5`–`2.5` (step `0.1`, suffix `x`) — Default: **`1.0x`** |
| **Card 2** | 9 | `Repeat` (`⇄`) | `弹幕速度同步播放倍速` | `开启后，弹幕速度会乘以当前视频倍速` | **Monochrome Switch** — Default: **`OFF`** (`false`) |
| **Card 3** | 10 | `Globe` | `弹幕 API 源地址` | `默认使用 DandanPlay 开放接口；独立 mpv 窗口模式会自动生成并挂载 ASS 弹幕轨` | **Capsule Input** (`240px`) + `[ 恢复默认 ]` pill (`https://api.dandanplay.net`) |

### 3.2 Built-in Player OSD Danmaku Controls & Canvas Layer (`55`, `56`, `61`)
1. **Canvas Danmaku Renderer (`DanmakuCanvasOverlay.tsx`)**:
   - **DOM Stacking**: `position: fixed; inset: 0; width: 100vw; height: 100vh; z-index: 12; pointer-events: none;`
   - Must keep `background: transparent` so the underlying `mpv` hardware-decoded Win32 surface shines through!
   - **Stroke & Typography**: `font: "${bold ? 700 : 600} ${Math.round(25 * scale)}px '${fontFamily}', 'Microsoft YaHei UI', sans-serif"`, `globalAlpha = opacity / 100`. Draw `2.5px` dark outline (`rgba(0, 0, 0, 0.88)`, `lineJoin = "round"`) before filling `comment.colorHex` (`#FFFFFF` default) for crisp anime readability without GPU-heavy blur filters.
   - **Track Allocation**: Non-overlapping horizontal track allocator capped to `rowsScroll` (`5`), `rowsTop` (`3`), and `rowsBottom` (`3`) with `gap` (`4px`) vertical spacing and top margin `24px`. Freezes cleanly in place when `state.paused === true`.
2. **Transport Bar Quick Toggle + `PlayerSettingsPopup` Entry**:
   - **Bottom Transport Right Cluster**: Add a `34 × 34 px` **Danmaku Quick Toggle Button** (`弹` rounded-square badge icon: solid `#F5F7FA` badge with dark `弹` + small check dot when `danmaku.enabled && comments.length > 0`, or muted outline `弹` with diagonal slash when `OFF`). Clicking toggles `danmaku.enabled` immediately with transient HUD toast (`弹幕已开启 · 已加载 842 条` / `弹幕已关闭`).
   - **`PlayerSettingsPopup` (`56_player_settings_menu.png`)**: Add row **`弹幕设置`** right below `字幕设置` (showing right badge `关闭` or `{count}条`), opening `PlayerDanmakuModal`.
3. **`PlayerDanmakuModal` (`61_player_danmaku_settings.png` + Source Matcher Tab)**:
   - **Modal Box**: Centered `width: 384px; border-radius: 20px; background: #161B22; border: 1px solid var(--border-default); padding: 22px 24px; box-shadow: var(--shadow-modal); z-index: 45;`.
   - **Header (`display: flex; align-items: center; justify-content: space-between`)**:
     - Left: `弹幕设置` (`16px` bold `#F5F7FA`) + **2-Page Circular Tab Pill `[ (1)  2 ]`** (identical visual pattern to `59_player_subtitle_settings_1.png`! Page `1` = Style & Sync from `61_player_danmaku_settings.png`; Page `2` = Manual Search & Local `.xml` Import).
     - Right: `30 × 30 px` circular `✕` button (`bg-[#22272E] border border-white/[0.12]`).
   - **Page `1` — Exact `61_player_danmaku_settings.png` Controls (`gap: 14px`)**:
     1. `弹幕字体`: Label `12px white/75%` + full-width `38px` capsule dropdown (`Microsoft YaHei UI`, `HarmonyOS Sans SC`, `SimHei`, `PingFang SC`).
     2. `弹幕同步`: Label `12px white/75%` + **3-part Stepper Row** (`display: grid; grid-template-columns: 34px 1fr 34px; gap: 8px; align-items: center`):
        - Left `[-]` (`34 × 34 px` circle, `-0.5s`), Middle `[ 0.0s ]` (`height: 36px; border-radius: 9999px; bg-[#20262E] border border-white/[0.12] px-4 text-[13px] tabular-nums`), Right `[+]` (`34 × 34 px` circle, `+0.5s`).
     3. `滚动弹幕最大行数`: Full-width white slider (`1`–`20`, right value `5`).
     4. `顶部弹幕最大行数`: Full-width white slider (`0`–`15`, right value `3`).
     5. `底部弹幕最大行数`: Full-width white slider (`0`–`15`, right value `3`).
     6. `弹幕透明度`: Full-width white slider (`10%`–`100%`, right value `100%`).
     7. Footer: Right-aligned `[ 确定 ]` solid `#F5F7FA` capsule (`width: 84px; height: 34px; color: #0E1318; font-weight: 600; font-size: 13px`).
   - **Page `2` — Danmaku Search & Local Bilibili `.xml` Import**:
     - **Active Match Pill**: `rounded-[12px] bg-white/[0.05] border border-white/[0.08] px-3.5 py-2.5 text-xs` showing matched `animeTitle · episodeTitle` + comment count (`共 1,248 条`), or `暂未匹配到在线弹幕`.
     - **Manual Search Row**: `[ 🔍 输入番剧或剧集名称 ]` (`height: 36px` stadium input) + `[ 搜索 ]` capsule (`height: 36px; px-4; bg-[#2A313B]`).
     - **Candidate List**: `max-height: 168px; overflow-y: auto;` rows (`height: 36px; rounded-[9px]; px-3; hover:bg-white/[0.10]`), clicking calls `danmakuApi.loadEpisode(candidate.episodeId)` and updates live canvas / `.ass` file!
     - **Bottom Action Row**: Left `[ 📂 加载本地 XML 弹幕 ]` (`@tauri-apps/plugin-dialog` `.xml` filter -> `danmakuApi.parseXml`) + Right `[ 确定 ]` solid `#F5F7FA` capsule.

---

## 4. Scrubber `16:9` Trickplay / BIF Thumbnail Preview (`PlayerScrubber.tsx`)

```
              ┌──────────────────────────────┐
              │ ┌──────────────────────────┐ │
              │ │                          │ │
              │ │   168 × 94.5 px (16:9)   │ │  ← Sprite crop (`background-position`) or Frame `<img />`
              │ │      radius: 8px         │ │
              │ └──────────────────────────┘ │
              │       第 2 章 · 片头曲        │  ← Optional chapter title (11px white/70% truncate)
              │           00:14:28           │  ← Tabular timestamp (12px semibold #F5F7FA)
              └──────────────────────────────┘
─────────────────────────────●──────────────────────────────────────────
```

- **Anchor & Edge Clamping**:
  - Positioned inside `PlayerScrubber` at `bottom: 26px` above the scrubber hitbox (`transform: translateX(-50%)`), with `leftPx` clamped to `[92px, scrubberWidth - 92px]` so the `176px` card never clips off screen edges.
- **Preview Card Surface (When `kind === "sprite" || kind === "image"`)**:
  - `width: 176px; padding: 4px 4px 6px; border-radius: 12px; background: rgba(18, 22, 28, 0.90); backdrop-filter: blur(20px) saturate(140%); border: 1px solid rgba(255, 255, 255, 0.16); box-shadow: 0 12px 28px rgba(0, 0, 0, 0.62); pointer-events: none;`
  - **16:9 Viewport**: `width: 168px; height: 94.5px; border-radius: 8px; overflow: hidden; background: #0E1318; position: relative;`
    - When `kind === "sprite"` (`spriteWidth × spriteHeight` tile at `spriteX, spriteY`): scale the tile cleanly into `168 × 94.5 px` using `scale = 168 / spriteWidth` on an inner `div` (`width: spriteWidth, height: spriteHeight, backgroundImage, backgroundPosition: -spriteX -spriteY, transformOrigin: "top left", transform: scale(${168 / spriteWidth})`).
    - When `kind === "image"`: `<img src={dataUri || imageUrl} class="w-full h-full object-cover" />`.
  - **Caption Stack (`margin-top: 5px; text-align: center; padding: 0 4px`)**:
    - Chapter label (if `chapterName` exists): `font-size: 11px; color: rgba(255,255,255,0.68); truncate; margin-bottom: 1px;`.
    - Timestamp: `font-size: 12px; font-weight: 600; color: #F5F7FA; font-variant-numeric: tabular-nums;`.
- **Compact Pill Fallback (When `kind === "none"` or still loading first request)**:
  - Render the crisp compact pill (`padding: 4px 10px; border-radius: 9999px; background: rgba(18, 22, 28, 0.88); border: 1px solid var(--border-default); font-size: 11.5px; tabular-nums;`) showing `{chapterName ? `${chapterName} · ` : ""}{formattedTime}` — **never** show an empty black `168 × 94` rectangle when a server doesn't have Trickplay/BIF generated for a video!
- **Hover Debounce / Throttling**: Throttle `embyApi.getTrickplayPreview` calls to `~80ms` (quantizing `seconds` to `Math.floor(sec / 5) * 5` or `Math.floor(sec / 10) * 10` on an in-memory LRU cache) so scrubbing across the timeline is 60fps butter-smooth with zero IPC flooding.

---

## 5. Keybinding Recorder, Global Boss Key (`老板键`) & System Tray (`39`, `47`)

### 5.1 Minimize to System Tray (`39_settings_general.png`)
- Located in **`设置 › 常规`** (Card 2 / Card 3, exact row from `39_settings_general.png`):
  - Left Icon: `Monitor` (`18px`)
  - Title: `关闭时最小化到托盘`
  - Description: `关闭主界面时将程序最小化到系统托盘（右键托盘图标可恢复主界面或彻底退出）`
  - Right Control: **Monochrome Switch** (`settings.general.minimizeToTray`).
- **Close Button Behavior (`AppTitleBar.tsx` / Rust Window Close Intercept)**:
  - When `settings.general.minimizeToTray === true`, clicking `[✕]` in `AppTitleBar` (or Alt+F4) invokes `system_hide_to_tray` instead of terminating the process; clicking the tray icon (or selecting `显示主界面`) invokes `system_restore_from_tray`.

### 5.2 Global Boss Key (`老板键`) & Custom Keybinding Recorder (`47_settings_interaction.png`)
- Located in **`设置 › 默认与交互`** below the existing seek/long-press sliders:

#### Card A — `全局老板键 (Boss Key)`
1. **Row 1**:
   - Icon: `EyeOff` / `Shield`
   - Title: `启用全局老板键`
   - Description: `在任意界面或后台按下全局热键，立即暂停 mpv 播放并隐藏主窗口与播放器窗口；再次按下即可一键恢复原窗口状态`
   - Right Control: **Monochrome Switch** (`settings.shortcuts.bossKeyEnabled`, default `false` or `true` per defaults).
2. **Row 2**:
   - Title: `老板键全局快捷键`
   - Description: `建议使用含 Ctrl / Alt 的组合键（如 Alt+Q），避免与日常打字冲突`
   - Right Control: `<ShortcutRecorderButton value={settings.shortcuts.bossKey} requireModifier />`

#### Card B — `播放器快捷键自定义`
- Card top-right or bottom row includes `[ 恢复默认快捷键 ]` action capsule.
- **8 Remappable Rows**:
  1. `播放 / 暂停` — Default: `Space`
  2. `快退` — Default: `ArrowLeft` (`←`)
  3. `快进` — Default: `ArrowRight` (`→`)
  4. `长按倍速加速` — Default: `ArrowRight` *(displays suffix badge `长按`)*
  5. `切换全屏` — Default: `KeyF` (`F`)
  6. `静音切换` — Default: `KeyM` (`M`)
  7. `弹幕显示开关` — Default: `KeyD` (`D`)
  8. `统计信息浮层` — Default: `KeyI` (`I`)

#### `<ShortcutRecorderButton />` Visual States
- **Idle State**:
  - `min-width: 124px; height: 34px; padding: 0 14px; border-radius: 9999px; background: #20262E; border: 1px solid rgba(255, 255, 255, 0.14); display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; color: #F5F7FA;`
  - Pretty-print key names: `ArrowLeft` -> `← 左方向键`, `ArrowRight` -> `→ 右方向键`, `Space` -> `Space 空格`, `Alt+KeyQ` -> `Alt + Q`.
- **Recording / Listening State (Clicked)**:
  - `background: rgba(245, 247, 250, 0.14); border: 1.5px solid #F5F7FA; color: #FFFFFF; box-shadow: 0 0 0 3px rgba(245, 247, 250, 0.10);`
  - Content: `6px` pulsing white dot + `请按键... (Esc取消)`.
  - Captures `keydown` (`e.preventDefault(); e.stopPropagation()`), ignores standalone modifier presses (`Control`, `Alt`, `Shift`, `Meta`), formats combo (`Ctrl+Alt+...`), and exits on `Escape`.
- **Conflict Feedback**:
  - If the recorded shortcut collides with another action in `settings.shortcuts`, show a `3s` inline amber/coral notice banner (`快捷键「...」已从「静音切换」转移至当前操作` or block duplicate with `#FF5A5F` border shake).

---

## 6. Standalone Playlist Pre-Mounting, Portable Mode & One-Click `mpv` Auto-Downloader (`52`)

### 6.1 Episode Playlist Pre-Mounting UX (`52_settings_external_player.png` & OSD)
- **Settings (`52_settings_external_player.png` bottom row)**:
  - `剧集加载数量` (`seriesLoadCount`, Slider `1`–`24`, default `5`): Subtitle `播放剧集时自动向 mpv 播放列表预挂载后续集数，支持原生 < / > 或控制条无缝切集并逐集回传 Emby 进度`.
- **Built-in OSD (`PlayerOsdView.tsx`)**:
  - When `(state?.playlistCount ?? 1) > 1`, display `32 × 32 px` **`⏮` (Previous Episode)** and **`⏭` (Next Episode)** borderless white icon buttons right next to the `42px` white Play/Pause circle, plus update the bottom-left watermark (`S2E12 · 集名`) dynamically whenever `mpv://episode-changed` fires!

### 6.2 Built-in `mpv` One-Click Auto-Download Wizard (`52` & `MpvLaunchErrorModal`)

```
┌─────────────────────────────────────────────────────────────────────────┐
│  ⬇ 内置 mpv 播放内核下载向导                                    58%     │
│  正在下载 mpv Windows x64 组件 (19.8 MB / 34.1 MB)...                   │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Where Exposed**:
  1. **`Settings › mpv 与插件目录` (`external_player`)** inside the `mpv 可执行文件检测` card: alongside `[ 重新检测 ]` and `[ 选择文件 ]`, render a primary CTA **`[ ⬇ 一键下载内置 mpv ]`** (`height: 36px; padding: 0 18px; border-radius: 9999px; background: #F5F7FA; color: #0E1318; font-weight: 600; font-size: 13px`) whenever `!mpvInfo?.found` (or secondary `[ 更新内置 mpv ]` when already installed in `./mpv/mpv.exe`).
  2. **`MpvLaunchErrorModal` (`EmptyState.tsx` & `Detail/PlaybackStatusOverlay.tsx`)**: When a user clicks Play on a system without `mpv.exe`, let them click **`[ ⬇ 立即自动下载 mpv 并就绪 ]`** right inside the modal (with live inline progress bar!) in addition to `[ 前往设置手动指定 ]`!
- **Progress Sub-Panel Anatomy (`config://mpv-download-progress`)**:
  - Container (`margin-top: 12px`): `rounded-[12px] bg-[#0B1118]/75 border border-white/[0.10] px-4 py-3`.
  - Top Row (`display: flex; justify-content: space-between; align-items: center; font-size: 12.5px`):
    - Left: Spinner (`Loader2 animate-spin` during active stages, `CheckCircle2 text-[#52B54B]` on `done`, `AlertCircle text-[#FF5A5F]` on `error`) + `payload.message`.
    - Right: `font-variant-numeric: tabular-nums; font-weight: 600; color: #F5F7FA;` (`${Math.round(percent)}%` when `totalBytes` known).
  - Progress Track (`margin-top: 8px`): `height: 6px; width: 100%; border-radius: 9999px; background: #262D36; overflow: hidden;`
    - Fill: `height: 100%; border-radius: 9999px; background: #F5F7FA; transition: width 150ms linear;` (use `animate-pulse w-2/5` indeterminate bar during `fetching_release` and `extracting`).

### 6.3 Portable Mode (`便携模式`) Card (`Settings › mpv 与插件目录` & `常规`)
- **SettingsCard Anatomy**:
  - **Row 1**:
    - Title: `便携绿色模式 (portable.mode)` + inline status pill (`便携模式运行中` in `bg-[#52B54B]/18 text-[#7EE276] border border-[#52B54B]/30` vs `系统目录模式 (AppData)` in `bg-white/[0.08] text-white/70`).
    - Description: `开启后在程序同级目录创建 portable.mode 标记，服务器配置、设置、缓存与 portable_config 均保存在程序目录 ./data 下，拷入 U 盘或移动文件夹即开即用`
    - Right Control: **Monochrome Switch** (`isPortableMode` -> `configApi.setPortableMode(next)`).
  - **Row 2**:
    - Title: `当前数据存储根目录`
    - Description: `{portableStatus.dataRootDir}` (`font-mono text-[11.5px]`)
    - Right Control: `[ 打开数据目录 ]` action capsule.
