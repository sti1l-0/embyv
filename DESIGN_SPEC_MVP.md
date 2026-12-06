# Desktop Media Client (Emby + mpv) — MVP UI & Visual Design Specification

> **Target Stack**: Tauri v2 + React + TypeScript + Tailwind CSS (Dark Theme Only)  
> **Source of Truth**: Pixel-inspected against the 1:1 exported PNG mockups (`01_home.png` – `62_player_stats.png`) and cross-referenced with `00_设计稿说明.md` & `manifest.json`.  
> **Coordinate System**: All dimensions in this specification are expressed in **CSS Logical Pixels (`px` at `100%` / `1x`)**, derived from the `@1.25x` PNG exports (`logical_px = png_px ÷ 1.25`).
> - **Main Window Logical Base**: `1280 × 776 px` (`min-width: 1080px, min-height: 680px`, frameless `decorations: false`)
> - **Fullscreen Player OSD Logical Base**: `2048 × 1152 px` (scales fluidly to `100vw × 100vh`, e.g., `1920 × 1080` / `2560 × 1440`)

---

> [!IMPORTANT]
> **Critical Visual Corrections Discovered from 1:1 PNG Inspection (Overrides `00_设计稿说明.md` Prose)**
> Direct pixel inspection of the PNG mockups revealed **7 subtle discrepancies** where `00_设计稿说明.md` used shorthand descriptions that differ from the actual rendered UI. **Always follow the PNG-verified rules below**:
> 1. **AppBar Glassmorphism on Scroll (`02_home_scrolled.png`)**: The top bar does **not** become an opaque bar on Home/Detail scroll. Instead, page content scrolls underneath a subtle top gradient scrim while each AppBar pill/capsule (`gzhunas`, `[首页 | 收藏 | 聚合视界]`, circular icon buttons, window controls) applies independent frosted glass (`backdrop-filter: blur(20px) saturate(140%)`).
> 2. **Home Library Entry Cards (`01_home.png`)**: `Movies` and `TV shows` cards are **not** a 2×2 grid. They render **4 vertical `2:3` poster strips side-by-side** occupying the top `76%` of the card, with a **vertically flipped mirror reflection (`transform: scaleY(-1)`) + dark bottom fade** in the bottom `24%` of the card.
> 3. **Detail Page Secondary Action Buttons (`17_movie_detail_hero.png`, `26_series_detail_hero.png`)**: Played (`⊙✓`), Favorite (`♡`), and More (`⋯`) are **not** `36×36` circles. They are **3 equal-width stadium capsules** (`width: 68px, height: 34px, border-radius: 9999px, gap: 10px`) spanning the exact `224px` width directly above the `224px` primary Play/Resume capsule.
> 4. **Server Panel `+ 添加服务器` Button (`36_user_server_panel.png`)**: Uses a **solid** `1px solid rgba(255, 255, 255, 0.14)` full-width capsule border (not a dashed border), and all inputs in `添加服务器` (`38_add_server_dialog.png`) are **full stadium capsules (`border-radius: 9999px`)**.
> 5. **Toggle Switch Active State (`52_settings_external_player.png`)**: Switch `ON` is **monochrome inverted** — solid off-white track (`#F5F7FA`) with a dark charcoal circular thumb (`#141920`), **not** green or blue.
> 6. **Built-in Player OSD Watermark Position (`55_player_fullscreen.png` – `62_player_stats.png`)**: The ClearLogo + Year (`2001`) watermark sits at **bottom-left directly above the timeline scrubber** (`left: 32px, bottom: 106px`), **not** top-left. Top-left (`top: 20px, left: 24px`) is reserved for the `stats` diagnostic text overlay (`62_player_stats.png`).
> 7. **Player Settings Menu & Cascading Submenus (`56` – `58`)**: The enhancement item is literally titled **`Anime4K  ›`** (13 shader presets: `关闭`, 6 `HQ`, 6 `Fast`), and cascading submenus (`缩放模式`, `Anime4K`) fly out to the **left** of the main settings menu (`right: calc(100% + 8px)`).

---

## 1. Design Tokens & Tailwind / CSS Custom Properties

### 1.1 Complete `:root` CSS Variables (`src/styles/tokens.css`)

```css
:root {
  /* === Core Canvas & Surfaces === */
  --bg-canvas: #0B1118;                       /* Solid deep blue-black (Library, Search, Settings) */
  --bg-ambient-tint: rgba(11, 17, 24, 0.72);  /* Darkening veil over blurred Home ambient backdrop */
  --bg-card: #141920;                         /* Settings group cards, solid containers */
  --bg-card-subtle: rgba(255, 255, 255, 0.04);/* Media info stream cards, inactive episode pills */
  --bg-elevated: #181E26;                     /* Centered modals (Add Server, Jump To, Subtitle Settings) */
  --bg-control: #20262E;                      /* Form capsule inputs, setting dropdown triggers */
  --bg-control-hover: #2A313B;                /* Hover surface on controls & list rows */
  --bg-pill-active: #434A54;                  /* Selected tab inside segmented capsule / active filter chip */
  --bg-menu-item-active: rgba(255, 255, 255, 0.12); /* Selected dropdown/menu row highlight */

  /* === Glassmorphism Surfaces === */
  --glass-appbar-pill: rgba(20, 25, 32, 0.56);
  --glass-popover: rgba(26, 31, 38, 0.80);
  --glass-player-menu: rgba(18, 22, 28, 0.86);
  --blur-pill: blur(20px) saturate(140%);
  --blur-popover: blur(28px) saturate(150%);

  /* === Primary & Semantic Accents === */
  --cta-bg: #F5F7FA;                          /* Primary Play, Confirm, Login, Switch ON track, Active Ep Pill */
  --cta-bg-hover: #FFFFFF;
  --cta-fg: #0E1318;                          /* High-contrast dark ink on #F5F7FA */
  --cta-resume-track: #C2C7CE;                /* Unplayed portion of Resume button ("继续播放 03:37") */
  --accent-emby: #52B54B;                     /* Emby diamond badge green */
  --accent-star: #F5B82E;                     /* Rating star ★ & numeric score (e.g., 8.2) */
  --accent-danger: #FF5A5F;                   /* Destructive menu item ("删除") & validation errors */

  /* === Borders & Dividers === */
  --border-subtle: rgba(255, 255, 255, 0.08); /* Settings group card outer border & row dividers */
  --border-default: rgba(255, 255, 255, 0.12);/* AppBar pills, capsules, dropdowns, modals */
  --border-strong: rgba(255, 255, 255, 0.22); /* Hover border on pills/inputs */
  --border-focus: rgba(255, 255, 255, 0.48);  /* Focused text input capsule border */
  --border-active-card: #F5F7FA;              /* 2px solid border on currently selected episode 16:9 card */

  /* === Typography Colors === */
  --text-primary: #F5F7FA;                    /* Headings, card titles, active controls */
  --text-secondary: rgba(255, 255, 255, 0.65);/* Subtitles, years, metadata labels, descriptions */
  --text-muted: rgba(255, 255, 255, 0.42);    /* Input placeholders, Settings nav group headers */
  --text-inverse: #0E1318;                    /* Text on white buttons/badges */

  /* === Radii === */
  --radius-badge: 6px;                        /* Search 1080P / Mbps badges */
  --radius-menu-item: 10px;                   /* Highlighted row inside dropdown/menu */
  --radius-thumb: 10px;                       /* Episode 16:9 thumbnail */
  --radius-poster: 12px;                      /* 2:3 Poster, 16:9 Continue Watching, Home Library card */
  --radius-dropdown: 14px;                    /* Sort/Audio/Subtitle/Season dropdown popovers, Media Info card */
  --radius-card: 16px;                        /* Settings group cards, Server Panel popover */
  --radius-modal: 20px;                       /* Add Server modal, Jump To dialog, Player Subtitle modal */
  --radius-pill: 9999px;                      /* All buttons, inputs, tabs, chips, window control group */

  /* === Shadows === */
  --shadow-popover: 0 12px 32px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.28);
  --shadow-modal: 0 24px 64px rgba(0, 0, 0, 0.65);
  --shadow-card-hover: 0 10px 24px rgba(0, 0, 0, 0.42);

  /* === Layout Constants (Logical px) === */
  --appbar-height: 64px;
  --page-px: 36px;                            /* Horizontal padding on Home / Library / Search / Detail (45px @1.25x) */
  --transition-fast: 160ms cubic-bezier(0.2, 0, 0, 1);
}
```

### 1.2 Tailwind Theme Extension (`tailwind.config.ts`)

```ts
export default {
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"HarmonyOS Sans SC"',
          '"PingFang SC"',
          '"Microsoft YaHei UI"',
          '"Segoe UI Variable Text"',
          'system-ui',
          'sans-serif',
        ],
        mono: ['"JetBrains Mono"', '"Cascadia Mono"', 'Consolas', 'monospace'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        card: 'var(--bg-card)',
        elevated: 'var(--bg-elevated)',
        control: {
          DEFAULT: 'var(--bg-control)',
          hover: 'var(--bg-control-hover)',
        },
        pill: {
          active: 'var(--bg-pill-active)',
        },
        cta: {
          DEFAULT: 'var(--cta-bg)',
          hover: 'var(--cta-bg-hover)',
          fg: 'var(--cta-fg)',
          resume: 'var(--cta-resume-track)',
        },
        emby: 'var(--accent-emby)',
        star: 'var(--accent-star)',
        danger: 'var(--accent-danger)',
      },
      borderRadius: {
        poster: '12px',
        dropdown: '14px',
        card: '16px',
        modal: '20px',
      },
      boxShadow: {
        popover: 'var(--shadow-popover)',
        modal: 'var(--shadow-modal)',
      },
    },
  },
};
```

### 1.3 Typography Scale & Numeric Formatting

| Token / Usage | Size (`px`) | Weight | Line Height | Tracking / Notes |
|---|---|---|---|---|
| **Settings Page Title** (`常规`, `播放配置`) | `22px` | `700` | `1.3` | `#F5F7FA`, left-aligned with right pane |
| **Section Heading** (`媒体库`, `继续观看`, `演职人员`) | `17px` | `700` | `1.35` | With optional right chevron `›` (`16px`, muted hover white) |
| **Modal Title** (`添加服务器`, `跳至`, `字幕设置`) | `18px` | `700` | `1.35` | `#F5F7FA` |
| **AppBar Secondary Title** (`Movies`, `设置`) | `16px` | `700` | `1.2` | `margin-left: 12px` after circular back button |
| **Body / Control / Button / Poster Title** | `13.5px` | `500` | `1.4` | Poster titles clamp at 2 lines (`line-clamp-2`) |
| **Detail Synopsis** | `13px` | `400` | `1.65` | `rgba(255,255,255,0.88)`, `-webkit-line-clamp: 3` |
| **Setting Subtitle / Poster Year / Episode Sub** | `12px` | `400` | `1.4` | `rgba(255,255,255,0.60)` |
| **Field Label / Group Header** (`版本:`, `通用`) | `11.5px` | `500` | `1.3` | `rgba(255,255,255,0.55)` |
| **Badge / Timestamp** (`1080P`, `00:00:16`) | `11px–12px` | `600` | `1.0` | Always set `font-variant-numeric: tabular-nums` on timestamps & bitrates |

### 1.4 Shared Micro-Components & Interactive States

1. **Poster & Thumbnail Hover Physics**:
   - Rest: `transform: scale(1); border: 1px solid rgba(255,255,255,0.06);`
   - Hover: `transform: scale(1.03); border-color: rgba(255,255,255,0.24); box-shadow: var(--shadow-card-hover);` (`transition: all 180ms cubic-bezier(0.2, 0, 0, 1)`). Title text stays static below the image container (`overflow: hidden` on image wrapper only).
2. **Episode / Unwatched Count Badge (`16_tvshows_library_grid.png`)**:
   - Position: `position: absolute; top: 6px; right: 6px;`
   - Surface: `min-width: 22px; height: 22px; padding: 0 6px; border-radius: 9999px; background: rgba(242, 245, 248, 0.94); color: #0E1318; font-size: 11px; font-weight: 600; box-shadow: 0 2px 6px rgba(0,0,0,0.35);`
3. **Watched Checkmark Badge (`26_series_detail_hero.png`, `29_series_episode_numbers.png`)**:
   - On 16:9 Episode Card: `position: absolute; top: 6px; right: 6px; width: 18px; height: 18px; border-radius: 9999px; background: #F5F7FA; color: #0E1318;` centered `11px` stroke-2 `✓`.
   - On Episode Number Pill: `width: 13px; height: 13px;` solid `#F5F7FA` circle at `top: 5px; right: 7px;` with dark `8px` `✓`.
4. **Card Bottom Progress Bar (`01_home.png`, `26_series_detail_hero.png`)**:
   - Flush along bottom inside `overflow: hidden` rounded thumbnail:
   - Track: `position: absolute; inset: auto 0 0 0; height: 3.5px; background: rgba(255, 255, 255, 0.24);`
   - Fill: `height: 100%; background: #FFFFFF; border-radius: 0 9999px 9999px 0;`
5. **Monochrome Toggle Switch (`39`, `48`, `52`)**:
   - Dimensions: `width: 42px; height: 24px; border-radius: 9999px; padding: 3px; cursor: pointer;`
   - **OFF**: `background: #282F38; border: 1px solid rgba(255,255,255,0.14);` -> Thumb `16×16px` circle `background: #F5F7FA; transform: translateX(0);`
   - **ON**: `background: #F5F7FA; border: 1px solid #F5F7FA;` -> Thumb `16×16px` circle `background: #141920; transform: translateX(18px);`
6. **Range Slider (`47_settings_interaction.png`, `52_settings_external_player.png`)**:
   - Layout: `[Track: 156px × 4px] + [Value Text: 40px right-aligned, 13px #F5F7FA tabular-nums]`.
   - Track: `background: #2E353E; border-radius: 9999px;`, left active fill `#F5F7FA`, circular thumb `16×16px` solid `#FFFFFF` (`box-shadow: 0 1px 4px rgba(0,0,0,0.45)`).
7. **Empty State (`03_favorites_empty.png`)**:
   - Centered vertically and horizontally inside content viewport:
   - Title: `暂无数据` (`18px`, `font-weight: 700`, `#F5F7FA`).
   - Optional Action (`margin-top: 16px`): `[ 刷新 ]` capsule (`height: 36px; padding: 0 26px; border-radius: 9999px; background: rgba(255,255,255,0.08); border: 1px solid var(--border-default); font-size: 13px;`).

---

## 2. Layout Anatomy & Screen-by-Screen Blueprint

### 2.1 Custom Frameless AppBar (`height: 64px`, Sticky `top: 0`, `z-index: 40`)

Because Tauri runs with `decorations: false`, the entire `64px` AppBar background container MUST carry `data-tauri-drag-region`, while all interactive buttons/inputs inside MUST omit `data-tauri-drag-region` (or set `app-region: no-drag`).

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [◆ gzhunas ⌄]                [ (🏠 首页)   ♡ 收藏   ∞ 聚合视界 ]    (🔍)(↻)(⤓)(⚙) [— ❐ ✕] │  ← Home State (01)
├────────────────────────────────────────────────────────────────────────────────────────┤
│ (←) Movies          [ (全部) 继续观看 收藏 类型 标签 合集 文件夹 ]            (🔍) [— ❐ ✕] │  ← Library State (08)
├────────────────────────────────────────────────────────────────────────────────────────┤
│ (←)                                                                     (🌐)(🔍) [— ❐ ✕] │  ← Detail State (17/26)
├────────────────────────────────────────────────────────────────────────────────────────┤
│ (←)                       [ 🔍 pirate                        × ]               [— ❐ ✕] │  ← Search State (33/34)
├────────────────────────────────────────────────────────────────────────────────────────┤
│ (←) 设置                                                                        [— ❐ ✕] │  ← Settings State (39)
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Outer Container**: `height: 64px; padding: 0 20px; display: flex; align-items: center; justify-content: space-between;`
  - On **Home** & **Detail** pages: transparent background with subtle top readability scrim (`background: linear-gradient(to bottom, rgba(11,17,24,0.55) 0%, rgba(11,17,24,0) 100%)`); individual pills carry `background: var(--glass-appbar-pill); backdrop-filter: var(--blur-pill); border: 1px solid var(--border-default);`.
  - On **Library**, **Search**, and **Settings** pages: `background: rgba(11, 17, 24, 0.90); backdrop-filter: blur(20px);`.
- **Left Zone**:
  - **Home Server Account Pill (`01_home.png`)**: `height: 36px; min-width: 124px; max-width: 200px; padding: 0 12px 0 10px; border-radius: 9999px; gap: 8px;`.
    - Left icon: `20×20px` Emby green rotated-square badge (`#52B54B`, `border-radius: 5px`, rotated `45deg` or SVG diamond with white `▶` inside).
    - Server name: `13.5px` medium `#F5F7FA` (`truncate`).
    - Right chevron: `14px` `⌄` (rotates `180deg` to `⌃` when Server Panel is open).
  - **Secondary Back Button (`08`, `17`, `33`, `39`)**: `36×36px` circle (`border-radius: 9999px; background: var(--glass-appbar-pill); border: 1px solid var(--border-default)`), `16px` `←` icon, hover tooltip `返回`.
- **Center Zone**:
  - **Home Segmented Nav (`01`)**: Outer capsule `height: 38px; padding: 3px; border-radius: 9999px; background: var(--glass-appbar-pill); border: 1px solid var(--border-default); display: inline-flex; gap: 2px;`.
    - Each tab (`🏠 首页`, `♡ 收藏`, `∞ 聚合视界` — *note: for MVP, `聚合视界` can either be hidden or disabled/stubbed if single-server, or kept if multi-server is supported*): `height: 30px; padding: 0 22px; border-radius: 9999px; font-size: 13px; gap: 6px;`.
    - Active tab: `background: var(--bg-pill-active); color: #FFFFFF; font-weight: 500;`. Inactive: `color: rgba(255,255,255,0.78)`.
  - **Library Category Tabs (`08`, `16`)**: Same outer capsule (`height: 38px; padding: 3px;`), tabs: `全部`, `继续观看`, `收藏`, `类型`, `标签`, `合集`, `文件夹` (`padding: 0 18px`). *(MVP scope: `全部`, `继续观看`, `收藏` active; non-MVP tabs can be omitted or added progressively).*
- **Right Zone (`display: flex; align-items: center; gap: 10px`)**:
  - **Circular Icon Buttons**: `width: 36px; height: 36px; border-radius: 9999px; background: var(--glass-appbar-pill); border: 1px solid var(--border-default);` (`16px` stroke-1.75 icons).
    - Home shows: `🔍` (Search), `↻` (Refresh current view), `⤓` (Downloads — omit in MVP if out of scope), `⚙` (Settings).
    - Library shows: `🔍` only.
    - Detail shows: `🌐` (Other sources — optional in MVP) + `🔍`.
    - Search & Settings show: none (only Window Control Capsule).
  - **Window Control Capsule (`[ —   ❐   ✕ ]`)**:
    - Single unified capsule: `width: 108px; height: 36px; border-radius: 9999px; background: var(--glass-appbar-pill); border: 1px solid var(--border-default); display: grid; grid-template-columns: repeat(3, 1fr); overflow: hidden;`.
    - Buttons: Minimize (`—`), Maximize/Restore (`❐`), Close (`✕`, hover background `rgba(255, 90, 95, 0.85)` with `#FFFFFF` icon). Wired to `@tauri-apps/api/window` (`getCurrentWindow().minimize()`, `toggleMaximize()`, `close()`).

---

### 2.2 Server Panel Popover (`36`) & Add Emby Server Modal (`38`)

#### A. Server Panel Popover (`36_user_server_panel.png`)
- **Position**: Anchored below the Server Account Pill: `position: fixed; top: 58px; left: 20px; width: 270px; z-index: 50;`.
- **Surface**: `background: var(--glass-popover); backdrop-filter: var(--blur-popover); border: 1px solid var(--border-default); border-radius: 16px; box-shadow: var(--shadow-popover); padding: 14px;`.
- **Anatomy**:
  1. **Header (`height: 32px`)**: Left `服务器` (`16px` bold `#F5F7FA`), Right `30×30px` circular `⚙` button (`border: 1px solid var(--border-default)`).
  2. **Divider**: `1px solid var(--border-subtle); margin: 10px -14px;`.
  3. **Server List (`max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px`)**:
     - **Server Item Card**: `height: 54px; padding: 0 12px; border-radius: 12px; display: flex; align-items: center; gap: 10px; cursor: pointer;`
     - Active server background: `background: rgba(255, 255, 255, 0.10);` (inactive: transparent, hover `rgba(255,255,255,0.06)`).
     - Left: `26×26px` green Emby diamond play icon.
     - Middle (`flex: 1; min-width: 0`): Name `gzhunas` (`13.5px` medium `#F5F7FA`) + Subtext `今天看过` (`11.5px` `var(--text-secondary)`).
     - Right: `⋯` icon button (`24×24px`, opens context menu: Edit / Reconnect / Delete server in `--accent-danger`).
  4. **Divider**: `1px solid var(--border-subtle); margin: 10px -14px;`.
  5. **Footer Action**: Full-width capsule button `[ +  添加服务器 ]` (`width: 100%; height: 38px; border-radius: 9999px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.14); font-size: 13px; color: #F5F7FA;`).

#### B. Add Emby Server Modal (`38_add_server_dialog.png` — Simplified to Emby Focus for MVP)
- **Backdrop**: `position: fixed; inset: 0; background: rgba(0, 0, 0, 0.52); z-index: 60; display: grid; place-items: center;`.
- **Modal Box**: `width: 496px; background: #161B22; border: 1px solid var(--border-default); border-radius: 20px; padding: 24px 26px; box-shadow: var(--shadow-modal);`.
- **Header**: Left `添加服务器` (`18px` bold), Right `32×32px` circular `✕` button (`background: #22272E; border: 1px solid var(--border-default)`).
- **Protocol Badge / Selector (`margin-top: 18px`)**:
  - For MVP (Emby-only), render the selected Emby capsule `[ ◆ Emby ]` (`height: 40px; padding: 0 28px; border-radius: 9999px; background: #FFFFFF; color: #0E1318; font-weight: 600; font-size: 14px; gap: 8px`). *(If showing protocol tabs as in `38`, `Jellyfin` and `飞牛影视` can carry a subtle `即将支持` disabled state at `opacity: 0.45`, or be omitted cleanly).*
- **Form Fields (`margin-top: 18px; display: flex; flex-direction: column; gap: 14px`)**:
  - Every field uses: Label (`12px` `rgba(255,255,255,0.75)`, `margin-bottom: 6px`) + **Full Capsule Input** (`height: 40px; padding: 0 16px; border-radius: 9999px; background: #22272E; border: 1px solid rgba(255,255,255,0.12); font-size: 13px; color: #F5F7FA;`, `:focus` -> `border: 1.5px solid var(--border-focus)`):
  1. `显示名称` — placeholder `选填（自动获取）`
  2. `服务器地址` — placeholder `例：https://emby.hills.com` *(auto-parse protocol/host/port if user pastes full URL, or combine with Port/Path below)*
  3. **2-Column Row (`display: grid; grid-template-columns: 148px 1fr; gap: 12px`)**:
     - Left: `端口` — placeholder `选填` (e.g. `8096` / `8920`)
     - Right: `路径` — placeholder `选填` (e.g. `/emby`)
  4. `用户名` — placeholder `必填`
  5. `密码` — placeholder `选填`, right-side password visibility toggle icon `👁` (`16px`, `rgba(255,255,255,0.65)`).
- **Inline Status / Error Slot**: Reserve `min-height: 18px` above footer for connection spinner (`正在连接服务器...`) or `--accent-danger` auth error message.
- **Footer (`margin-top: 22px; display: flex; justify-content: flex-end; gap: 12px`)**:
  - `取消`: `width: 88px; height: 38px; border-radius: 9999px; background: #22272E; border: 1px solid var(--border-default); color: #F5F7FA; font-size: 13.5px;`
  - `登录`: `width: 88px; height: 38px; border-radius: 9999px; background: var(--cta-bg); color: var(--cta-fg); font-weight: 600; font-size: 13.5px;`

---

### 2.3 Home Page (`01_home.png`, `02_home_scrolled.png`)

- **Ambient Blurred Backdrop**:
  - Fixed full-window layer (`position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden;`):
  - Renders the featured/first media item's backdrop image scaled `scale(1.25)` with `filter: blur(64px) saturate(130%) brightness(0.42)` + radial dark vignette (`radial-gradient(circle at 30% 25%, rgba(11,17,24,0.35), rgba(11,17,24,0.88) 80%)`).
- **Content Container**: `padding: 12px 36px 48px; display: flex; flex-direction: column; gap: 28px; position: relative; z-index: 1;`.

#### Row 1: `媒体库` Entry Cards (`GET /Users/{UserId}/Views`)
- Section title `媒体库` (`17px` bold, `margin-bottom: 12px`).
- Horizontal flex / grid (`display: flex; flex-wrap: wrap; gap: 18px`):
- **Card Dimensions**: `width: 206px; cursor: pointer;`
  - **Visual Box**: `width: 206px; height: 118px; border-radius: 12px; overflow: hidden; background: #1E242B; border: 1px solid rgba(255,255,255,0.08); position: relative;`
  - **Variant A — Populated Library (`Movies`, `TV shows`)**:
    - If Emby already provides a primary view image, you may show it OR build the signature **4-Strip Poster Collage + Reflection** seen in `01_home.png`:
      - Top `76%` (`height: 90px`): `display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px;` rendering up to 4 item posters (`object-fit: cover`).
      - Bottom `24%` (`height: 28px`): duplicate of the 4 posters with `transform: scaleY(-1); filter: blur(1px) brightness(0.55);` overlaid with `linear-gradient(to bottom, rgba(20,25,32,0.25), rgba(20,25,32,0.92))`.
  - **Variant B — Empty / Collections Fallback (`合集`)**:
    - Dark slate fill `rgba(34, 40, 48, 0.78)` with centered clapperboard SVG icon (`28×28px`, `rgba(255,255,255,0.45)`).
  - **Label Below Box (`margin-top: 8px`)**: `Movies` / `TV shows` / `合集` (`13.5px` medium `#F5F7FA`).

#### Row 2: `继续观看` (`GET /Users/{UserId}/Items/Resume`)
- Hidden automatically if `Items.length === 0`.
- Section title `继续观看` (`17px` bold, `margin-bottom: 12px`).
- Horizontal scroll strip (`display: flex; gap: 18px; overflow-x: auto; scrollbar-width: none;`):
- **Continue Watching Card**: `width: 236px; flex-shrink: 0;`
  - **16:9 Thumbnail**: `width: 236px; height: 133px; border-radius: 12px; overflow: hidden; position: relative; background: #181E26;`
    - Image priority: Episode/Movie `Backdrop` / `Thumb` (`16:9`), fallback to blurred `Primary` + centered logo.
    - **Bottom Progress Bar**: `height: 3.5px` white progress bar flush along bottom edge (`width = (UserData.PlaybackPositionTicks / RunTimeTicks) * 100%`).
  - **Primary Title (`margin-top: 8px`)**: Series Name (for episodes, e.g. `乱马½ (2024)`) or Movie Name (`13.5px` medium `#F5F7FA`, `truncate`).
  - **Secondary Subtitle (`margin-top: 2px`)**: For episodes: `S{ParentIndexNumber}E{IndexNumber} - {EpisodeName}` (e.g. `S2E12 - 加油吧，沐丝！`); for movies: `{ProductionYear}` (`12px` `var(--text-secondary)`, `truncate`).

#### Row 3+: Latest per Library (`Movies ›`, `TV shows ›` — `GET /Users/{UserId}/Items/Latest`)
- Header (`margin-bottom: 12px`): Clickable inline trigger `Movies  ›` (`17px` bold + `15px` chevron `›`, clicking navigates to `/library/:viewId`).
- **7-Column Poster Row**:
  - `display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 16px;` (shows top 7 items on Home).
  - At `1280px` base (`1280 - 72px padding = 1208px` content width, minus `6 × 16px = 96px` gaps), each poster is **`158.8px × 238.2px`** (`aspect-ratio: 2 / 3`, `border-radius: 12px`).
  - Top-right badge on Series items (`TV shows`): `UserData.UnplayedItemCount` (or `RecursiveItemCount`) in the `22px` off-white pill badge (`8`, `7`, `12`, `2`).
  - **Title (`margin-top: 8px`)**: `13.5px` medium `#F5F7FA`, up to 2 lines (`line-clamp-2`).
  - **Year (`margin-top: 2px`)**: `12px` `var(--text-secondary)` (e.g. `2026`, `2024-现在` when `Status === "Continuing"`).

---

### 2.4 Library Browse (`08`, `13`, `16`) & Search Page (`33`, `34`)

#### A. Library Grid View (`08_movies_library_grid.png`, `16_tvshows_library_grid.png`)
- **Canvas Background**: Solid `var(--bg-canvas)` (`#0B1118`).
- **Sub-Header Toolbar (`height: 48px; padding: 0 36px; display: flex; align-items: center; justify-content: space-between`)**:
  - **Left — Sort Trigger Pill**:
    - `height: 36px; padding: 0 16px; border-radius: 9999px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-default); display: inline-flex; align-items: center; gap: 8px; font-size: 13px;`
    - Content: `[ ≡  加入日期  ↓ ]` (Movies default: `DateCreated,SortName` Desc) or `[ ≡  更新日期  ↓ ]` (TV shows default: `DateLastContentAdded,SortName` Desc).
  - **Right — View Controls & Item Count (`display: flex; align-items: center; gap: 12px`)**:
    - Unified 3-icon capsule (`height: 36px; padding: 0 6px; border-radius: 9999px; border: 1px solid var(--border-default); background: rgba(255,255,255,0.04)`):
      1. Grid / List toggle (`⊞` `2×2` grid vs `16:9` list view `15_movies_list_view.png`)
      2. Filter funnel (`⧩` — optional in MVP, or quick Played/Favorite filter)
      3. Reset filters (`✕`)
    - Total count text: `{TotalRecordCount} 项目` (`12.5px`, `var(--text-secondary)`).
- **Sort Dropdown Menu (`13_movies_sort_dropdown.png`)**:
  - Anchored `6px` below Sort Trigger Pill (`left: 36px; width: 146px; padding: 6px; border-radius: 14px; z-index: 45;`).
  - Frosted glass: `background: rgba(30, 35, 42, 0.72); backdrop-filter: var(--blur-popover); border: 1px solid var(--border-default); box-shadow: var(--shadow-popover);`.
  - **12 Sort Fields** (`height: 34px; padding: 0 12px; border-radius: 10px; font-size: 13px; display: flex; justify-content: space-between; align-items: center`):
    - `加入日期` (`DateCreated`), `更新日期` (`DateLastContentAdded` on TV), `标题` (`SortName`), `IMDb评分` (`CommunityRating`), `影评人评分` (`CriticRating`), `出品年份` (`ProductionYear`), `首映日期` (`PremiereDate`), `官方评级` (`OfficialRating`), `播放日期` (`DatePlayed`), `播放时长` (`Runtime`), `比特率` (`MediaSourceBitrate` / `Bitrate`), `大小` (`Size`), `随机` (`Random`).
    - Clicking the **already active** sort field toggles `Descending` (`↓`) ↔ `Ascending` (`↑`); clicking a different field selects it with default `Descending` (`↓`).
- **7-Column Poster Grid**:
  - `padding: 8px 36px 48px; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 26px 16px;`
  - Infinite scroll pagination (`StartIndex` + `Limit: 49`, loading next page via `IntersectionObserver` sentinel).

#### B. Search Page (`33_search_landing.png`, `34_search_results.png`)
- **Top Search Capsule (Centered in AppBar)**:
  - `width: 404px; height: 38px; border-radius: 9999px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.22); padding: 0 14px; display: flex; align-items: center; gap: 8px;`
  - Left `15px` `🔍`, middle `<input placeholder="搜索" autoFocus />` (`13.5px`), right `×` clear button when non-empty.
  - **Recent Search Suggestion Dropdown (`34`)**: `position: absolute; top: 56px; width: 404px; background: var(--glass-popover); backdrop-filter: var(--blur-popover); border: 1px solid var(--border-default); border-radius: 14px; padding: 6px; z-index: 50;`. Each row (`height: 36px; padding: 0 12px; border-radius: 10px`) shows `↺` history icon + keyword + right `×` remove button.
- **Filter Chip Rows (`padding: 8px 36px 16px; display: flex; flex-direction: column; gap: 10px`)**:
  - **Row 1 (Type Chips)**: `[聚合搜索]` + vertical `1px × 18px` divider + `[电影]` (`Movie`), `[剧]` (`Series`), `[集]` (`Episode`), `[视频]` (`Video`), `[合集]` (`BoxSet`), `[演职人员]` (`Person`).
    - Chip style: `height: 32px; padding: 0 16px; border-radius: 9999px; font-size: 12.5px;`.
    - Active chip: `background: var(--bg-pill-active); border: 1px solid rgba(255,255,255,0.14); color: #FFFFFF;`.
    - Inactive chip: `background: rgba(255,255,255,0.03); border: 1px solid var(--border-default); color: rgba(255,255,255,0.80);`.
  - **Row 2 (Server Scope Chips)**: `[全部]` + `[gzhunas]` (for multi-server filtering).
- **Search Results Group (`34_search_results.png`)**:
  - Group Header (`margin: 12px 0 14px; display: flex; align-items: center; gap: 8px`):
    - `[18×18 Emby green diamond]  gzhunas  ›` (`14px` semibold `#F5F7FA`) + `已加载 {N} 个结果` (`12px` `var(--text-secondary)`, `margin-left: 8px`).
  - **Result Poster Card Overlay Badges**:
    - Same 7-column `2:3` poster grid, PLUS **bottom-left stacked technical pills** (`position: absolute; left: 8px; bottom: 8px; display: flex; flex-direction: column; align-items: flex-start; gap: 4px;`):
      - Pill 1 (Resolution, e.g. `1080P` / `4K`): `padding: 3px 7px; border-radius: 6px; background: rgba(12, 16, 20, 0.82); color: #F5F7FA; font-size: 10.5px; font-weight: 600;`
      - Pill 2 (Bitrate, e.g. `6.6 Mbps`): identical dark pill directly underneath.

---

### 2.5 Movie & Series Detail Page (`17`, `18`, `20`, `21`, `22`, `23`, `26`, `27`, `28`, `29`)

#### A. Full-Bleed Hero Backdrop & Exact Gradient Stops
- **Backdrop Layer (`position: absolute; top: 0; left: 0; right: 0; height: 590px; z-index: 0; overflow: hidden`)**:
  - `<img src={backdropUrl} class="w-full h-full object-cover object-top" />`
  - **Dual-Layer Gradient Mask** (reproduces both the left text-readability darkening in `17`/`26` and seamless melt into `#0B1118` at `y ≈ 540px`):
    ```css
    .detail-backdrop-scrim {
      background:
        /* 1. Bottom seamless melt into #0B1118 */
        linear-gradient(
          to bottom,
          rgba(11, 17, 24, 0.18) 0%,
          rgba(11, 17, 24, 0.12) 38%,
          rgba(11, 17, 24, 0.68) 72%,
          #0B1118 100%
        ),
        /* 2. Left-side cinematic shadow behind Logo & metadata */
        linear-gradient(
          to right,
          rgba(11, 17, 24, 0.82) 0%,
          rgba(11, 17, 24, 0.52) 34%,
          rgba(11, 17, 24, 0.18) 68%,
          rgba(11, 17, 24, 0.30) 100%
        );
    }
    ```

#### B. Two-Column Hero Split (`padding: 210px 44px 0; display: grid; grid-template-columns: 224px minmax(0, 1fr); gap: 36px; align-items: end`)

```
┌──────────────────────────┐  ┌──────────────────────────────────────────────────────────────┐
│      [ ClearLogo ]       │  │ ★ 8.2  NR  2001/10/26  139分25秒  剧情  战争                  │
│   (or 28px Bold Title)   │  │ 1080p HEVC · 3.8 GB · 3.7 Mbps · MKV                         │
│                          │  │ 版本:                  音频:                  字幕:           │
│ [ ⊙✓ ]  [  ♡  ]  [  ⋯  ] │  │ [ 1080p FLAC        ] [ FLAC 5.1 (默认)   ⌄ ] [ Chinese.. ⌄ ] │
│ [       ▶  播放        ] │  │ 抗日战争末期，在河北山海关附近的一座名为挂甲台的偏僻小村...     │
└──────────────────────────┘  └──────────────────────────────────────────────────────────────┘
```

1. **Left Column (`width: 224px; display: flex; flex-direction: column; gap: 12px`)**:
   - **Title Logo / Text Fallback**:
     - If item (or parent Series) has `ImageTags.Logo`: `<img class="max-w-[224px] max-h-[124px] w-auto object-contain object-left-bottom mb-2 drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)]" />`.
     - Fallback when `Logo` is missing: `font-size: 28px; font-weight: 800; line-height: 1.2; color: #FFFFFF; line-clamp-2; text-shadow: 0 2px 12px rgba(0,0,0,0.65);`.
   - **3 Secondary Stadium Action Pills (`display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px`)**:
     - Each pill: `height: 34px; border-radius: 9999px; background: rgba(20, 25, 32, 0.68); backdrop-filter: blur(16px); border: 1px solid var(--border-default); display: grid; place-items: center;`
     - Button 1 — **Played (`⊙✓`)**: Toggles `PlayedItems/{Id}`. When `UserData.Played === true`, highlight icon in `#FFFFFF` with subtle `rgba(255,255,255,0.16)` background (or filled check circle).
     - Button 2 — **Favorite (`♡`)**: Toggles `FavoriteItems/{Id}`. When `UserData.IsFavorite === true`, render solid heart (`♥` in `#FF5A5F` or `#FFFFFF`).
     - Button 3 — **More (`⋯`)**: Opens `21_movie_detail_more_menu.png` popover (`width: 152px; border-radius: 14px; background: var(--glass-popover); backdrop-filter: var(--blur-popover)`). For MVP, expose:
       - `↺ 从头播放` (starts playback at `0s`)
       - `▶ 使用独立 mpv 播放` *(handy shortcut when user wants one-click external mpv launch regardless of default mode!)*
       - `↻ 刷新元数据`
   - **Primary Play / Resume Capsule (`width: 224px; height: 42px; border-radius: 9999px; position: relative; overflow: hidden`)**:
     - **Unplayed / Fresh State (`17_movie_detail_hero.png`)**:
       - `background: var(--cta-bg)` (`#F5F7FA`), hover `#FFFFFF`, centered `▶  播放` (`14px`, `font-weight: 600`, `color: #0E1318`).
     - **In-Progress / Resume State (`26_series_detail_hero.png`)**:
       - Base container: `background: var(--cta-resume-track)` (`#C2C7CE`).
       - Left progress fill layer: `position: absolute; inset: 0 auto 0 0; width: ${progressPercent}%; background: #FFFFFF; pointer-events: none;`.
       - Foreground label (`position: relative; z-index: 1`): `|▶  继续播放 {mm:ss}` (or `{hh:mm:ss}` when `>= 1h`, e.g. `继续播放 03:37`, `#0E1318`, `13.5px` `font-weight: 600` `tabular-nums`).

2. **Right Column (`display: flex; flex-direction: column; justify-content: flex-end`)**:
   - **Line 1 — Metadata Row (`display: flex; flex-wrap: wrap; align-items: center; gap: 12px; font-size: 13px; color: #F5F7FA`)**:
     - Star rating (if `CommunityRating`): `<span class="text-star font-semibold">★ {rating.toFixed(1)}</span>` (both star and number in `#F5B82E`).
     - Official rating: `NR` / `PG-13` / `M` (plain text, same baseline).
     - Date / Year range: Movies show `YYYY/MM/DD` (`PremiereDate`, fallback `ProductionYear`); Series show `2024–2025` + `共{ChildCount}季`.
     - Runtime: formatted as `{minutes}分{seconds}秒` (e.g., `139分25秒`, `22分50秒`).
     - Genres: space/gap-separated plain text items (`剧情  战争` or `Fantasy  Comedy  Animation`).
   - **Line 2 — Technical Stream Summary (`margin-top: 6px; font-size: 12px; color: rgba(255,255,255,0.82)`)**:
     - `{ResolutionLabel} {VideoCodec} · {FileSizeGB} · {BitrateMbps} · {ContainerUpperCase}`
     - Example: `1080p HEVC · 3.8 GB · 3.7 Mbps · MKV` or `1080p H264 · 526.3 MB · 3.1 Mbps · MP4`.
   - **Line 3 — Version / Audio / Subtitle Selector Row (`margin-top: 10px; display: grid; grid-template-columns: repeat(3, minmax(0, 236px)); gap: 14px`)**:
     - *(Note: If the selected media source has 0 subtitle tracks, as in `26_series_detail_hero.png`, omit the `字幕:` column cleanly so only `版本:` and `音频:` render!)*
     - Label above each pill: `版本:` / `音频:` / `字幕:` (`11.5px` `rgba(255,255,255,0.68)`, `margin-bottom: 4px`).
     - **Trigger Capsule**: `height: 36px; padding: 0 14px; border-radius: 9999px; background: rgba(20, 25, 32, 0.72); backdrop-filter: blur(16px); border: 1px solid var(--border-default); display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; color: #F5F7FA;`.
       - `版本:` shows `{MediaSource.Name}` (no chevron `⌄` if `MediaSources.length === 1`; shows `⌄` dropdown if multiple versions exist).
       - `音频:` & `字幕:` always show right chevron `⌄` (flips to `⌃` when open).
     - **Track Dropdown Popover (`22_movie_detail_audio_dropdown.png`, `23_movie_detail_subtitle_dropdown.png`)**:
       - Matches exact width of trigger pill (`width: 100%; margin-top: 6px; padding: 6px; border-radius: 14px; background: var(--glass-popover); backdrop-filter: var(--blur-popover); border: 1px solid var(--border-default); box-shadow: var(--shadow-popover)`).
       - First option is ALWAYS `关闭` (maps to `--aid=no` / `--sid=no`), followed by each stream's `DisplayTitle` (e.g., `FLAC 5.1 (默认)`, `Chinese Simplified (默认 PGSSUB)`).
       - Selected row gets `background: var(--bg-menu-item-active); border-radius: 10px;`.
   - **Line 4 — Synopsis (`margin-top: 14px`)**:
     - `Overview` clamped to 3 lines (`font-size: 13px; line-height: 1.65; color: rgba(255,255,255,0.88); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;`), click to expand full overview modal/popover if truncated.

#### C. Series Season & Episode Selector (`26`, `27`, `28`, `29` — Series Detail Only)
- **Container (`padding: 28px 44px 0`)**:
- **Season Bar (`display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px`)**:
  - **Left — Season Dropdown (`27_series_season_dropdown.png`)**:
    - Capsule trigger `[ 第 2 季      ⌄ ]` (`min-width: 136px; height: 36px; padding: 0 16px; border-radius: 9999px; background: rgba(20, 25, 32, 0.72); border: 1px solid var(--border-default); font-size: 13px;`).
    - Dropdown popover (`min-width: 136px; padding: 6px; border-radius: 14px;`) listing seasons (`第 1 季` / `本篇`, `第 2 季`, `特典`).
  - **Right — Episode Toolbar (`display: flex; align-items: center; gap: 10px`)**:
    - Count text: `共{episodes.length}集` (`12px` `rgba(255,255,255,0.75)`).
    - **View Mode Toggle Circle (`32×32px` circle, `border: 1px solid var(--border-default)`)**: Toggles between **16:9 Horizontal Cards** (shows `⊞` icon when active) and **Number Pills** (shows `◫` card-carousel icon when active).
    - **Jump-To Episode Circle (`32×32px` circle, `[ →| ]` icon)**: Opens `28_series_jump_dialog.png` (`width: 356px; border-radius: 20px; background: #161B22; padding: 22px`, title `跳至` + `✕`, capsule input `输入要跳转的集数`, centered buttons `取消` + white `确定`).

- **Mode 1 — 16:9 Episode Horizontal Scroll (`26_series_detail_hero.png`)**:
  - Horizontal scroll row (`display: flex; gap: 14px; overflow-x: auto; padding-bottom: 6px; scroll-behavior: smooth;`), auto-scrolled so the active/resume episode is in view!
  - **Episode Card (`width: 204px; flex-shrink: 0; cursor: pointer`)**:
    - Single click selects episode (updates hero `版本:` / `音频:` / `字幕:` / `继续播放` button & Media Info!); double click (or clicking active card play overlay) immediately launches playback.
    - **Thumbnail (`width: 204px; height: 115px; border-radius: 10px; overflow: hidden; position: relative; background: #181E26`)**:
      - Active/selected episode border: `border: 2px solid #F5F7FA;` (inactive: `border: 1px solid rgba(255,255,255,0.08)`).
      - Top-right watched badge: `18×18px` solid `#F5F7FA` circle with dark `✓` if `UserData.Played`.
      - Bottom progress bar: `3.5px` white bar if `PlaybackPositionTicks > 0`.
    - **Episode Title (`margin-top: 8px`)**: `{IndexNumber}. {Name}` (`13px` `#F5F7FA`, `line-clamp-2`).

- **Mode 2 — Episode Number Pills (`29_series_episode_numbers.png`)**:
  - Wrapping or horizontal flex row (`display: flex; flex-wrap: wrap; gap: 10px`):
  - **Number Pill (`min-width: 68px; height: 36px; padding: 0 18px; border-radius: 9999px; position: relative; overflow: hidden; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 500;`)**:
    - **Default (Unselected)**: `background: rgba(255,255,255,0.04); border: 1px solid var(--border-default); color: #F5F7FA;`.
    - **Selected / Current Episode**: `background: #F5F7FA; border: 1px solid #F5F7FA; color: #0E1318; font-weight: 600;`.
    - **Watched Indicator**: `13×13px` solid `#F5F7FA` circle with dark `✓` at `position: absolute; top: 5px; right: 7px;` (if pill itself is selected `#F5F7FA`, invert badge to `#0E1318` circle with white `✓`).
    - **Inner-Bottom Progress Bar**: `position: absolute; left: 12px; right: 12px; bottom: 3px; height: 2.5px; border-radius: 9999px;`: track transparent, fill `#FFFFFF` on dark pills (or `#7A828C` on the selected white pill).

#### D. Cast Row (`18_movie_detail_scrolled.png`, `29_series_episode_numbers.png`)
- **Container (`padding: 28px 44px 0`)**:
- Title `演职人员` (`17px` bold, `margin-bottom: 14px`).
- Horizontal scroll strip (`display: flex; gap: 26px; overflow-x: auto; scrollbar-width: none;`), with optional left/right floating `36×36px` glass scroll arrows on hover (`17b_movie_detail_alt.png`).
- **Person Item (`width: 88px; flex-shrink: 0; text-align: center`)**:
  - **Avatar**: `width: 80px; height: 80px; margin: 0 auto; border-radius: 9999px; overflow: hidden; background: #1B222C; border: 1px solid rgba(255,255,255,0.08);`
    - Fallback when `PrimaryImageTag` is absent (`29_series_episode_numbers.png` #4): centered `28×28px` outline user SVG (`stroke: rgba(255,255,255,0.65)`).
  - **Name (`margin-top: 8px`)**: `13px` medium `#F5F7FA` (`truncate`).
  - **Role (`margin-top: 2px`)**: `11.5px` `var(--text-secondary)` (`truncate`).

#### E. Tags, Studios, External Links & Media Info Stream Cards (`19`, `20_movie_detail_media_info.png`)
- **Chips Sections (`标签`, `工作室`, `外部链接` — `padding: 24px 44px 0`)**:
  - Outline capsules (`height: 32px; padding: 0 16px; border-radius: 9999px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-default); font-size: 12.5px; color: #F5F7FA; gap: 6px;`). External links (`IMDb`, `TheMovieDb`, `TheTVDB`, `Trakt`) prefix a `13px` `↗` external-box icon and open via Tauri shell `open()`.
- **Media Info Section (`媒体信息` — `padding: 28px 44px 48px`)**:
  - Header `媒体信息` (`17px` bold) -> Subheader `{MediaSource.Name}` (`13.5px` `#F5F7FA`, `margin-top: 8px`) -> Tech line `{Container} · {Size} · {Runtime} · {DateCreated}` (`11.5px` `var(--text-secondary)`, `margin-top: 4px`).
  - **Stream Cards Row (`margin-top: 14px; display: flex; flex-wrap: wrap; gap: 14px`)**:
    - **Stream Card**: `width: 268px; min-height: 320px; padding: 16px; border-radius: 14px; background: var(--bg-card-subtle); border: 1px solid rgba(255,255,255,0.10);`
    - **Card Top Header (`display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px`)**:
      - Left: stream icon (`🎬` Video / `🎵` Audio / `💬` Subtitle, `15px`) + `视频` / `音频` / `字幕` (`14px` semibold `#F5F7FA`).
      - Right (shown when this stream is currently selected in `音频:`/`字幕:` or is the active video stream): `[ ✓ 当前选择 ]` badge (`padding: 2px 8px; border-radius: 9999px; background: rgba(255,255,255,0.12); font-size: 10.5px; color: #F5F7FA`).
    - **Key-Value List (`font-size: 12px; line-height: 1.75; color: rgba(255,255,255,0.85)`)**:
      - **Video**: `类型`, `索引`, `显示标题`, `编码器`, `码率`, `动态范围`, `位深度`, `像素格式`, `宽度`, `高度`, `长宽比`, `帧率`, `默认`, `外部`.
      - **Audio**: `类型`, `索引`, `显示标题`, `编码器`, `声道`, `采样率`, `位深度`, `默认`, `外部`.
      - **Subtitle**: `类型`, `索引`, `显示标题`, `显示语言`, `语言`, `编码器`, `默认`, `外部`.

---

### 2.6 Settings Page (`39`, `47`, `48`, `49`, `52` — Tailored for Dual-Mode mpv MVP)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ (←) 设置                                                                        [— ❐ ✕] │
├─────────────────────┬──────────────────────────────────────────────────────────────────┤
│  通用               │  播放配置                                                        │
│  [ 常规           ] │  ┌────────────────────────────────────────────────────────────┐  │
│    网络             │  │ 默认播放模式                               [ 内置自绘 OSD ⌄ ] │  │
│                     │  ├────────────────────────────────────────────────────────────┤  │
│  播放器             │  │ 硬件解码 (hwdec)                           [ auto-safe    ⌄ ] │  │
│    默认与交互       │  ├────────────────────────────────────────────────────────────┤  │
│    播放配置         │  │ 视频输出驱动 (vo)                          [ gpu-next     ⌄ ] │  │
│    外部与插件目录   │  └────────────────────────────────────────────────────────────┘  │
│                     │  ┌────────────────────────────────────────────────────────────┐  │
│  关于               │  │ mpv 可执行文件 (mpv.exe)                     [ 选择文件 ]    │  │
│    关于客户端       │  ├────────────────────────────────────────────────────────────┤  │
│                     │  │ mpv 插件与着色器目录 (portable_config)       [ 打开目录 ]    │  │
│                     │  └────────────────────────────────────────────────────────────┘  │
└─────────────────────┴──────────────────────────────────────────────────────────────────┘
```

- **Canvas**: Solid `var(--bg-canvas)` (`#0B1118`).
- **Two-Pane Shell (`display: grid; grid-template-columns: 220px minmax(0, 1fr); height: calc(100vh - 64px)`)**:
  1. **Left Sidebar (`width: 220px; padding: 8px 18px 24px; overflow-y: auto`)**:
     - Group Label (`通用`, `播放器`, `关于`): `font-size: 11.5px; color: var(--text-muted); padding: 14px 16px 6px;`.
     - Nav Pill (`height: 38px; width: 184px; padding: 0 18px; border-radius: 9999px; display: flex; align-items: center; font-size: 13.5px; cursor: pointer;`):
       - **Active**: `background: #363D46; border: 1px solid rgba(255,255,255,0.14); color: #FFFFFF; font-weight: 500;`.
       - **Inactive**: `color: rgba(255,255,255,0.82);`, hover `background: rgba(255,255,255,0.05);`.
  2. **Right Content Pane (`padding: 6px 36px 48px 24px; overflow-y: auto; max-width: 980px`)**:
     - **Page Title**: `font-size: 22px; font-weight: 700; color: #F5F7FA; margin-bottom: 16px;`.
     - **Settings Group Card (`background: #12171E; border: 1px solid var(--border-subtle); border-radius: 16px; margin-bottom: 14px; overflow: hidden`)**:
       - **Setting Row (`min-height: 76px; padding: 16px 22px; display: flex; align-items: center; justify-content: space-between; gap: 24px`)**:
         - Internal divider between rows: `border-bottom: 1px solid var(--border-subtle)` (omit on `:last-child`).
         - Left stack: optional `18px` outline icon + `[Title: 14px medium #F5F7FA] + [Description / Current Path: 12px var(--text-secondary), margin-top: 3px]`.
         - Right control variants:
           - **Dropdown Capsule**: `width: 186px; height: 36px; padding: 0 16px; border-radius: 9999px; background: var(--bg-control); border: 1px solid var(--border-default); display: flex; align-items: center; justify-content: space-between; font-size: 13px;`.
           - **Action / File Picker Capsule (`52_settings_external_player.png`)**: `height: 36px; padding: 0 20px; border-radius: 9999px; background: var(--bg-control); border: 1px solid var(--border-default); font-size: 13px; color: #F5F7FA;` (e.g. `[ 选择文件 ]`, `[ 打开目录 ]`, `[ 检测 mpv ]`).
           - **Switch**: `42×24px` monochrome toggle (Section 1.4 #5).
           - **Slider**: `156px` white track + `40px` value label (Section 1.4 #6).

- **Required MVP Setting Groups & Exact Rows**:
  1. **`常规` (General — `39`)**:
     - `语言`: Dropdown (`简体中文` / `Auto`)
     - `App启动时打开`: Dropdown (`首页` / `上次浏览库`)
     - `忽略 SSL 证书校验`: Switch (default `ON` for self-signed NAS Emby servers)
  2. **`默认与交互` (Interaction — `47`)**:
     - `默认播放模式` (`playerMode`): Dropdown (`内置自绘 OSD 模式` [`embedded_osd`] / `原生独立 mpv 窗口模式` [`external_mpv`])
     - `快进时间`: Slider (`5s` – `60s`, step `5s`, default `10s`)
     - `快退时间`: Slider (`5s` – `60s`, step `5s`, default `10s`)
     - `长按倍速速率`: Slider (`1.5x` – `4.0x`, step `0.5x`, default `2.5x`)
  3. **`播放配置` (Playback & Engine — `48`)**:
     - `硬件解码方式` (`hwdec`): Dropdown (`auto-safe` [default], `d3d11va`, `nvdec`, `no`)
     - `视频输出驱动` (`vo`): Dropdown (`gpu-next` [default], `gpu`, `libmpv`)
     - `播放时默认全屏`: Switch (default `OFF`)
     - `播放时隐藏主界面`: Switch (default `OFF`)
     - `首选音频语言` / `首选字幕语言`: Dropdown (`默认`, `chi / 中文`, `jpn / 日语`, `eng / 英语`, `关闭`)
  4. **`外部播放器与插件` (mpv Binary & `portable_config` — `52`)**:
     - `mpv 可执行文件位置`: Subtitle shows resolved path (e.g. `已检测到: C:\...\mpv.exe` or `未选择，默认使用系统 PATH 环境变量`); right controls: `[ 重置 ]` (if custom) + `[ 选择文件 ]` (opens Tauri file dialog filtered to `mpv.exe`).
     - `portable_config 插件与着色器目录`: Subtitle shows absolute path to `portable_config/` (`放置 Lua 脚本至 scripts/、Anime4K GLSL 着色器至 shaders/、自定义 mpv.conf`); right control: `[ 打开目录 ]` (invokes Rust/opener to open folder in Windows Explorer!).
     - `加载 portable_config 配置`: Switch (default `ON` — passes `--config-dir=<portable_config>` in both `embedded_osd` and `external_mpv` modes).
     - `外部 mpv 使用系统代理`: Switch (default `ON`).

---

### 2.7 Built-in Custom OSD Player (`55` – `62`, Fullscreen Logical `2048 × 1152` / Fluid `100vw × 100vh`)

> [!NOTE]
> **Windows Tauri Overlay Compatibility Rule**: If `embedded_osd` uses a transparent WebView2 OSD surface over a child/owner `mpv` HWND, `--bg-canvas` MUST NOT be applied to `<html>` or `<body>` on the player route! Set `html.player-window, html.player-window body { background: transparent !important; }` so only the OSD gradients, menus, and controls paint pixels over the hardware-decoded video plane.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [Top-Left Stats Overlay (62, when toggled ON)]                         4.8 MB/s (Top-R)│
│  File: original.mkv?...                                                                │
│  Display: gpu-next (\\.\DISPLAY1) Context: d3d11                                       │
│  Video: H.265 / HEVC [Main 10] HW: d3d11va                                             │
│  Audio: FLAC ...                                                                       │
│                                                                      ┌───────────────┐ │
│                                                           ┌────────┐ │ 设置          │ │
│                                                           │适应屏幕│ │ 缩放模式    › │ │
│  [鬼子来了 Logo]                                          │拉伸    │ │ Anime4K     › │ │
│  2001                                                     │裁剪    │ │ 字幕设置      │ │
│                                                           └────────┘ │ 统计信息      │ │
│  ●━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ └───────────────┘ │
│  00:00:16                                                                     02:19:25 │
│  (❚❚)  🔊 ━━━━━━●━━                                      1.0x   ♪   [CC]  [═]  ⚙   ⤡   │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

#### A. Auto-Hide & Mouse / Keyboard Gesture Rules
- **Idle Auto-Hide**: After `3000ms` of no mouse movement (and when no menu/modal is open and playback is not paused), fade out the bottom control bar, bottom-left Logo/Year watermark, and cursor (`opacity: 0; cursor: none; transition: opacity 220ms ease`).
- **Always-Visible Layers (Even When Idle, if Enabled)**:
  - Top-right real-time network speed / bitrate (`4.8 MB/s`) stays subtly visible at `top: 12px; right: 16px; font-size: 11.5px; color: rgba(255,255,255,0.85); text-shadow: 0 1px 3px rgba(0,0,0,0.9), 0 0 2px #000;` `font-variant-numeric: tabular-nums`.
  - Top-left `统计信息` (`62_player_stats.png`) stays visible while toggled ON.
- **Canvas Pointer & Keyboard Shortcuts**:
  - Single-click video area: Toggle Play / Pause (`200ms` debounce or instant toggle with double-click fullscreen).
  - Double-click video area: Toggle Fullscreen ↔ Windowed (`F` / `Enter` also toggles; `Esc` exits fullscreen or closes player if windowed).
  - `Space`: Play / Pause; `←` / `→`: Seek `-seekSec` / `+seekSec`; Hold `→`: Temporary `2.5x` speed boost (`倍速播放中 2.5x` pill indicator at top-center); `↑` / `↓` or Mouse Wheel: Volume `±5%`.

#### B. Bottom-Left Media Watermark (`55_player_fullscreen.png`)
- **Position**: `position: fixed; left: 32px; bottom: 106px; z-index: 20; pointer-events: none;` (fades with OSD).
- **Content**:
  - ClearLogo image (`max-height: 56px; max-width: 200px; object-fit: contain; filter: drop-shadow(0 2px 8px rgba(0,0,0,0.75))`), fallback `20px` bold white title text (for episodes: `{SeriesTitle} · S{x}E{y}`).
  - Production Year directly below (`margin-top: 4px; font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.90); text-shadow: 0 1px 4px rgba(0,0,0,0.85)`).

#### C. Bottom Scrubber & Transport Controls (`55_player_fullscreen.png`)
- **Bottom Readability Scrim**: `position: fixed; inset: auto 0 0 0; height: 190px; background: linear-gradient(to top, rgba(0,0,0,0.80) 0%, rgba(0,0,0,0.38) 55%, transparent 100%); pointer-events: none; z-index: 15;`.
- **Timeline Scrubber (`position: fixed; left: 32px; right: 32px; bottom: 68px; z-index: 20`)**:
  - Hitbox wrapper: `height: 18px; display: flex; align-items: center; cursor: pointer;`
  - Track: `width: 100%; height: 4px; group-hover:height: 6px; border-radius: 9999px; background: rgba(255,255,255,0.30); position: relative;`
  - Cache buffer bar: `background: rgba(255,255,255,0.48); height: 100%; border-radius: 9999px;`
  - Played progress fill: `background: #FFFFFF; height: 100%; border-radius: 9999px;`
  - Thumb: `width: 14px; height: 14px; border-radius: 9999px; background: #FFFFFF; box-shadow: 0 1px 6px rgba(0,0,0,0.55);`
  - Hover preview time bubble (`62_player_stats.png` bottom-right pill): `padding: 4px 10px; border-radius: 9999px; background: rgba(18, 22, 28, 0.85); border: 1px solid var(--border-default); font-size: 11.5px; tabular-nums;` floating `10px` above cursor X.
  - **Timestamps Row (`display: flex; justify-content: space-between; margin-top: 4px; font-size: 12px; color: rgba(255,255,255,0.90); font-variant-numeric: tabular-nums`)**:
    - Left: `{currentFormatted}` (`00:00:16`)
    - Right: `{durationFormatted}` (`02:19:25` — click toggles remaining time `-02:19:09`).

- **Transport Bar (`position: fixed; left: 24px; right: 24px; bottom: 16px; height: 44px; display: flex; align-items: center; justify-content: space-between; z-index: 20`)**:
  - **Left Cluster (`display: flex; align-items: center; gap: 14px`)**:
    1. **Play / Pause Primary Circle**: `width: 42px; height: 42px; border-radius: 9999px; background: #FFFFFF; color: #0E1318; display: grid; place-items: center; box-shadow: 0 2px 10px rgba(0,0,0,0.4);` (`16px` solid `❚❚` or `▶`).
    2. *(Series Only)* **Next Episode Button (`⏭`)**: `32×32px` borderless white icon button when playing a multi-episode season.
    3. **Mute / Speaker Button**: `32×32px` borderless white icon (`18px` `🔊` / `🔇`).
    4. **Inline Volume Slider**: `width: 96px; height: 4px; border-radius: 9999px; background: rgba(255,255,255,0.30);` with `#FFFFFF` fill (`0–100%`) and `13×13px` `#FFFFFF` circular thumb.
  - **Right Cluster (`display: flex; align-items: center; gap: 18px`)**:
    - All right-cluster controls are clean, borderless `34×34px` hit targets (`border-radius: 8px`, hover `background: rgba(255,255,255,0.12)`), `#FFFFFF` icons/text:
    1. **Speed (`1.0x`)**: `font-size: 13.5px; font-weight: 600; padding: 0 6px;` -> opens upward popover (`0.5x`, `0.75x`, `1.0x`, `1.25x`, `1.5x`, `2.0x`, `2.5x`, `3.0x`).
    2. **Audio Track (`♪`)**: `18px` eighth-note icon -> opens upward track list (`关闭` + audio streams from `track-list`).
    3. **Primary Subtitle (`CC`)**: `18px` solid white rounded-rect `CC` icon -> opens upward subtitle list (`关闭` + subtitle streams + `加载外部字幕...`).
    4. **Secondary Subtitle (`[═]`)**: `18px` caption-lines badge icon -> opens secondary subtitle (`--secondary-sid`) selector (optional in MVP).
    5. **Settings (`⚙`)**: `18px` gear icon -> toggles `56_player_settings_menu.png`.
    6. **Fullscreen / Exit (`⤡` / `⛶`)**: `18px` four-corner fullscreen icon (`⤡` inward corners when fullscreen, `⛶` outward corners when windowed).
    7. *(Windowed Mode Only)*: When not in fullscreen, show a subtle top-left `(← 退出播放)` button and top-right `[— ❐ ✕]` capsule on mouse hover so the user can always return to Detail or close the player cleanly.

#### D. Player Settings Menu & Left-Cascading Submenus (`56`, `57`, `58`, `59`)
- **Main Settings Popup (`56_player_settings_menu.png`)**:
  - Position: `position: fixed; right: 24px; bottom: 72px; width: 148px; padding: 8px; border-radius: 14px; z-index: 30;`.
  - Surface: `background: var(--glass-player-menu); backdrop-filter: var(--blur-popover); border: 1px solid var(--border-default); box-shadow: var(--shadow-popover);`.
  - Header: `设置` (`13px` bold `#F5F7FA`, `padding: 6px 10px 8px`).
  - Menu Rows (`height: 34px; padding: 0 10px; border-radius: 9px; font-size: 12.5px; color: #F5F7FA; display: flex; align-items: center; justify-content: space-between; cursor: pointer;`):
    1. `缩放模式  ›` — hover/click opens **Zoom Submenu (`57_player_zoom_submenu.png`)** at `right: calc(100% + 8px); top: 34px; width: 108px;`:
       - `适应屏幕` (`panscan=0`, `video-aspect-override=-1`) [default selected]
       - `拉伸` (`keepaspect=no`)
       - `裁剪` (`panscan=1.0`)
    2. `Anime4K  ›` — hover/click opens **Anime4K Submenu (`58_player_anime4k_submenu.png`)** at `right: calc(100% + 8px); bottom: 0; width: 164px; max-height: 490px; overflow-y: auto;`:
       - `关闭` (clears `glsl-shaders`)
       - **HQ Group**: `Mode A (HQ)`, `Mode B (HQ)`, `Mode C (HQ)`, `Mode A+A (HQ)`, `Mode B+B (HQ)`, `Mode C+A (HQ)`
       - `8px` vertical spacer / `1px` subtle divider
       - **Fast Group**: `Mode A (Fast)`, `Mode B (Fast)`, `Mode C (Fast)`, `Mode A+A (Fast)`, `Mode B+B (Fast)`, `Mode C+A (Fast)`
       - *(Maps directly to shader chains inside `portable_config/shaders/` via mpv IPC `change-list glsl-shaders set ...`; disable with tooltip `请先放入 Anime4K 着色器至 portable_config/shaders` if `.glsl` files are absent).*
    3. `字幕设置` — opens centered modal (`59_player_subtitle_settings_1.png`, `width: 360px; border-radius: 20px; background: #161B22; padding: 22px`):
       - Header: `字幕设置` + `[ (1)  2 ]` page switch pill + circular `✕`.
       - Controls: `字幕同步` (`[-]` `[ 0.0s ]` `[+]` capsule stepper -> `sub-delay`), `字幕大小` (`sub-font-size`, default `55`), `字幕位置` (`sub-pos`, default `100`), footer white `[ 确定 ]` pill.
    4. `统计信息` — toggles the top-left Kernel Stats Overlay (`62_player_stats.png`).

#### E. Player Kernel Stats Overlay (`62_player_stats.png`)
- **Position**: `position: fixed; top: 20px; left: 24px; max-width: 75vw; z-index: 25; pointer-events: none;`.
- **Visual Style**: **No background box!** Uses crisp white sans-serif text (`14px`, `line-height: 1.42`) with high-contrast black multi-pass text shadow/stroke so every character pops cleanly over bright B&W or HDR frames:
  ```css
  .mpv-stats-overlay {
    color: #FFFFFF;
    font-size: 14px;
    line-height: 1.42;
    text-shadow:
      -1px -1px 0 rgba(0, 0, 0, 0.92),
       1px -1px 0 rgba(0, 0, 0, 0.92),
      -1px  1px 0 rgba(0, 0, 0, 0.92),
       1px  1px 0 rgba(0, 0, 0, 0.92),
       0    2px 6px rgba(0, 0, 0, 0.85);
  }
  ```
- **4 Grouped Blocks (`margin-bottom: 10px`, indented child lines `padding-left: 14px`)**:
  1. **File & Cache**:
     - **File:** `{filename_or_stream_path}`
     - `Size: {sizeGiB}   Format/Protocol: {demuxer}`
     - `Total Cache: {demuxer-cache-state.fw-bytes} ({cache-duration} sec)`
  2. **Display & Timing**:
     - **Display:** `{current-vo} ({display-names})   Context: {gpu-api}`
     - `A-V: {avsync}   Refresh Rate: {display-fps} Hz`
     - `Dropped Frames: {frame-drop-count} (decoder)  {vo-drop-frame-count} (output)`
     - `Resolution: {osd-width} x {osd-height}   Format: {video-out-params.pixelformat}   Primaries: {primaries}   Transfer: {gamma}`
  3. **Video Stream**:
     - **Video:** `{video-codec}   HW: {hwdec-current}`
     - `Frame Rate: {container-fps} fps   Resolution: {width} x {height}`
     - `Format: {pixelformat}   Colormatrix: {colormatrix}   Bitrate: {video-bitrate}`
  4. **Audio Stream**:
     - **Audio:** `{audio-codec}   AO: {current-ao}`
     - `Device: {audio-device}   AO Volume: {volume}%   Channels: {audio-params.channel-count}`
     - `Sample Rate: {samplerate} Hz   Bitrate: {audio-bitrate}`

---

## 3. Responsive Scaling & Scrollbar Polish

1. **Logical `1280 × 776` Scaling Rules**:
   - Never hardcode pixel widths on poster grid cards; always use `grid-template-columns: repeat(7, minmax(0, 1fr))` with `aspect-ratio: 2 / 3` so the 7-column poster wall matches `08_movies_library_grid.png` 1:1 at `1280px` and scales smoothly up to `1920px` / `2560px` desktop monitors.
   - Keep Detail Hero left column fixed at `224px` (`grid-template-columns: 224px minmax(0, 1fr)`) and Settings left nav fixed at `220px` (`184px` pill width).
2. **Custom Subtle Scrollbars**:
   - Horizontal carousels (`继续观看`, `选集`, `演职人员`): hide native scrollbar (`scrollbar-width: none; ::-webkit-scrollbar { display: none; }`) and support vertical-wheel-to-horizontal scroll (`onWheel` delta mapping when scrollable horizontally) + drag/arrow scroll.
   - Vertical page & dropdown scrollbars: `width: 6px; background: transparent;`, thumb `background: rgba(255, 255, 255, 0.16); border-radius: 9999px;`, hover `rgba(255, 255, 255, 0.30)`.
3. **Skeleton & Image Loading States**:
   - Every `2:3` poster and `16:9` thumbnail renders a `#181E26` shimmer placeholder (`animate-pulse`) before image `onLoad`, fading the `<img>` in over `180ms` (`opacity-0` -> `opacity-100`) to avoid jarring white flashes on dark canvas.
