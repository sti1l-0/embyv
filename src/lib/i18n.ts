/**
 * Lightweight, non-invasive runtime i18n engine for Embyv (`zh-CN`, `zh-TW`, `en-US`).
 *
 * Uses `WeakMap`-backed original text snapshots + a scoped `MutationObserver` so switching
 * `settings.general.language` immediately translates UI chrome across both desktop and mobile
 * without requiring restarts or invasive rewrites of existing components, while preserving
 * user media titles, subtitles, and danmaku (`data-no-i18n="true"`).
 */

import type { AppLanguage } from "@/types";

export type ResolvedLocale = "zh-CN" | "zh-TW" | "en-US";

export function resolveEffectiveLocale(language: AppLanguage): ResolvedLocale {
  if (language === "zh-CN" || language === "zh-TW" || language === "en-US") {
    return language;
  }
  if (typeof navigator !== "undefined") {
    const raw = (navigator.language || "").toLowerCase();
    if (raw.startsWith("zh-tw") || raw.startsWith("zh-hk") || raw.startsWith("zh-mo") || raw.includes("hant")) {
      return "zh-TW";
    }
    if (raw.startsWith("zh")) {
      return "zh-CN";
    }
    if (raw.length > 0) {
      return "en-US";
    }
  }
  return "zh-CN";
}

/** Exact UI string dictionary: Simplified Chinese -> English */
const ZH_TO_EN: Record<string, string> = {
  // Navigation & Title Bar
  "首页": "Home",
  "收藏": "Favorites",
  "设置": "Settings",
  "搜索": "Search",
  "刷新": "Refresh",
  "返回": "Back",
  "合集": "Collections",
  "全部": "All",
  "继续观看": "Continue Watching",
  "类型": "Genres",
  "标签": "Tags",
  "文件夹": "Folders",
  "媒体库": "Libraries",
  "我的媒体库": "My Libraries",
  "最近添加": "Recently Added",
  "最新发布": "Latest Releases",
  "电影": "Movies",
  "剧集": "TV Shows",
  "电视剧": "TV Shows",
  "动漫": "Anime",
  "纪录片": "Documentaries",
  "音乐": "Music",
  "播放列表": "Playlists",
  "添加服务器": "Add Server",
  "切换服务器": "Switch Server",
  "服务器管理": "Manage Servers",
  "管理服务器": "Manage Servers",
  "未连接服务器": "No Server Connected",

  // Detail & Media Actions
  "播放": "Play",
  "继续播放": "Resume",
  "重新播放": "Play from Beginning",
  "暂停": "Pause",
  "已暂停": "Paused",
  "已播放": "Watched",
  "标记为已看": "Mark as Watched",
  "标记为未看": "Mark as Unwatched",
  "取消收藏": "Remove Favorite",
  "加入收藏": "Add to Favorites",
  "选集": "Episodes",
  "分集": "Episodes",
  "剧集列表": "Episodes",
  "季": "Season",
  "演职员": "Cast & Crew",
  "演员与剧组": "Cast & Crew",
  "更多类似": "More Like This",
  "相关推荐": "Similar Items",
  "章节": "Chapters",
  "简介": "Overview",
  "剧情简介": "Overview",
  "媒体信息": "Media Info",
  "媒体播放信息": "Playback Info",
  "音频": "Audio",
  "音轨": "Audio Track",
  "字幕": "Subtitles",
  "关闭字幕": "Subtitles Off",
  "字幕已关闭": "Subtitles Off",
  "视频源": "Video Source",
  "版本": "Version",
  "暂无简介": "No overview available",
  "加载中...": "Loading...",
  "正在加载...": "Loading...",
  "正在启动...": "Starting...",
  "没有找到相关内容": "No results found",
  "搜索电影、剧集、演员...": "Search movies, shows, actors...",

  // Settings Sidebar Groups & Sections
  "通用": "General",
  "常规": "General",
  "网络": "Network",
  "播放器": "Player",
  "默认与交互": "Defaults & Controls",
  "播放配置": "Playback",
  "播放缓存": "Playback Cache",
  "字幕样式": "Subtitle Style",
  "mpv 内核与插件": "mpv Engine & Plugins",
  "弹幕": "Danmaku",
  "关于": "About",

  // Settings: General
  "语言": "Language",
  "应用界面显示语言": "Application interface language",
  "设置客户端界面显示语言": "Set client interface display language",
  "跟随系统": "Follow System",
  "自动": "Auto",
  "主题模式": "Theme Mode",
  "切换深色、明亮或跟随系统外观主题": "Switch between dark, light, or system appearance theme",
  "外观主题": "Appearance",
  "外观": "Appearance",
  "切换深色或浅色界面主题": "Switch between dark and light theme",
  "深色模式": "Dark",
  "浅色模式": "Light",
  "深色": "Dark",
  "浅色": "Light",
  "明亮": "Light",
  "App启动时打开": "Open on Startup",
  "启动客户端后默认进入的视图": "Default view when launching the client",
  "启动页面": "Startup Page",
  "打开应用后默认进入的页面": "Default page when launching the app",
  "上次浏览页面": "Last Visited",
  "上次浏览库": "Last Visited Library",
  "关闭时最小化到托盘": "Minimize to Tray on Close",
  "点击关闭按钮时隐藏至系统托盘而非退出程序": "Hide to system tray instead of quitting when closing",
  "关闭主界面时将程序最小化到系统托盘（左键托盘图标恢复主界面，右键托盘菜单可控制播放或彻底退出）": "Minimize to system tray when closing main window (left-click to restore, right-click for controls or exit)",
  "恢复默认设置": "Reset All Settings",
  "将界面、网络、播放、弹幕与快捷键参数还原为初始默认值（保留已登录的 Emby 服务器）": "Restore UI, network, playback, danmaku, and shortcut settings to defaults (keeps signed-in Emby servers)",

  // Settings: Library
  "首页海报墙数据源": "Home Hero Banner Source",
  "控制首页顶部沉浸式轮播海报墙的内容来源，或关闭海报墙": "Control the source of the home hero carousel banner, or disable it",
  "首页主推横幅来源": "Home Hero Banner Source",
  "智能混排": "Smart Mix",
  "混合推荐": "Mixed",
  "最近入库": "Latest",
  "高分精选": "Top Rated",
  "随机推荐": "Random",
  "随机发现": "Random",
  "我的收藏": "Favorites",
  "关闭": "Off",
  "关闭 (默认)": "Off (Default)",
  "隐藏媒体库": "Hide Libraries",
  "开启后首页将不再显示顶部媒体库入口行": "Hide the top libraries row on the home page",
  "隐藏首页媒体库栏": "Hide Home Libraries Row",
  "隐藏继续观看": "Hide Continue Watching",
  "开启后首页不再显示继续观看横向列表": "Hide the Continue Watching row on the home page",
  "隐藏首页「继续观看」": "Hide Continue Watching",
  "详情页标题样式": "Detail Page Title Style",
  "设置媒体详情页中片名和 ClearLogo 的显示方式": "Configure how title text and ClearLogo are displayed on detail pages",
  "仅 Logo": "Logo Only",
  "Logo + 文字": "Logo & Text",
  "仅文字": "Text Only",
  "单集详情页背景图": "Episode Detail Backdrop",
  "设置优先显示整剧剧照或当前集缩略图": "Choose whether to prioritize series backdrop or episode thumbnail",
  "剧集分集背景图": "Episode Backdrop Style",
  "优先整剧": "Series First",
  "优先当前集": "Episode First",
  "优先剧集背景": "Series First",
  "优先单集截帧": "Episode First",
  "进度条与详情页章节": "Scrubber & Detail Chapters",
  "控制播放器时间轴上的章节刻度点显示方式": "Control how chapter markers appear on the timeline and detail pages",
  "显示章节信息": "Show Chapters",
  "总是显示": "Always",
  "始终显示": "Always",
  "悬浮显示": "On Hover",
  "悬停显示": "On Hover",
  "隐藏": "Hidden",
  "已记忆的媒体音轨/字幕偏好": "Remembered Track Preferences",
  "清除全部记忆": "Clear All",

  // Settings: Network
  "忽略 SSL 证书校验": "Ignore SSL Certificate Errors",
  "忽略 SSL 证书错误": "Ignore SSL Certificate Errors",
  "允许连接使用自签名 HTTPS 证书的家庭 NAS / 局域网 Emby 服务器（即时作用于请求与 mpv 流）": "Allow self-signed HTTPS certificates on local NAS / LAN Emby servers",
  "允许连接使用自签名证书的内网 NAS / Emby 服务器": "Allow self-signed HTTPS certificates on local NAS / Emby servers",
  "网络代理": "Network Proxy",
  "配置 Emby API 请求、在线弹幕检索与 mpv 流媒体播放使用的代理模式": "Configure proxy mode for Emby API, danmaku search, and media streaming",
  "代理模式": "Proxy Mode",
  "系统代理": "System Proxy",
  "直连": "Direct",
  "直连 (不走代理)": "Direct (No Proxy)",
  "手动代理": "Manual Proxy",
  "手动配置 HTTP 代理": "Manual HTTP Proxy",
  "HTTP 代理地址": "HTTP Proxy Address",
  "代理地址": "Proxy Address",

  // Settings: Interaction & Playback
  "快进时间": "Seek Forward Step",
  "快退时间": "Seek Backward Step",
  "按下快进快捷键时的单次快进秒数": "Seconds to jump forward when seeking",
  "按下快退快捷键时的单次快退秒数": "Seconds to jump backward when seeking",
  "双击屏幕右侧或点击快进按钮时的单次快进秒数": "Seconds to jump forward on right double-tap or forward button",
  "双击屏幕左侧或点击快退按钮时的单次快退秒数": "Seconds to jump backward on left double-tap or rewind button",
  "倍速播放速率": "Long-Press Boost Speed",
  "长按倍速键时的临时加速倍速速率": "Temporary playback speed while holding boost key",
  "长按播放画面时的临时加速倍速速率": "Temporary playback speed while long-pressing the video",
  "长按播放画面时的临时加速倍速速率（移动端最高支持 2.0x 流畅播放）": "Temporary speed on long-press (up to 2.0x smooth playback on mobile)",
  "剧集加载数量": "Episode Queue Count",
  "播放剧集时自动加入播放队列的后续集数，支持控制条上一集/下一集或播完自动连播并逐集回传 Emby 进度": "Number of upcoming episodes queued for next/prev switching and auto-play with Emby progress sync",
  "播放剧集时自动向 mpv 队列预挂载后续集数，支持控制条 ⏮ / ⏭ 或 < / > 键无缝切集并逐集回传 Emby 进度": "Number of upcoming episodes pre-mounted in mpv playlist for seamless switching and Emby progress sync",
  "标记为已观看进度阈值": "Watched Progress Threshold",
  "播放达到该百分比后自动向 Emby 标记本片/本集已看完": "Automatically mark item as watched on Emby after reaching this percentage",
  "跳过片头与前情提要": "Skip Intro & Recap",
  "进入片头或前情提要区间时的交互方式（提示模式下可点击右下角悬浮按钮或按 S 键一键跳过）": "Action when entering intro or recap segments (tap floating button or press S in prompt mode)",
  "跳过片尾与演职员表": "Skip Outro & Credits",
  "进入片尾区间时提示跳过（若有下集预挂载则直接切至下一集；若有片尾彩蛋/预告则跳至片尾结束处）": "Action when entering outro/credits (jumps to next episode if available, otherwise skips to end of credits)",
  "弹窗提示跳过": "Prompt to Skip",
  "自动跳过": "Auto Skip",
  "公开数据库辅助匹配 (IntroDB / AniSkip)": "Online Skip DB Fallback (IntroDB / AniSkip)",
  "当 Emby 服务器或视频内置章节未提供片头/片尾标记时，自动按 IMDb / TMDB 匹配社区时间轴数据库": "Query IntroDB / AniSkip by IMDb/TMDB when Emby or chapters have no intro/outro markers",
  "启用全局老板键 (Boss Key)": "Enable Global Boss Key",
  "老板键全局快捷键": "Boss Key Shortcut",
  "播放器快捷键自定义": "Player Keyboard Shortcuts",
  "硬件解码方式 (hwdec)": "Hardware Decoding (hwdec)",
  "硬件解码方式": "Hardware Decoding",
  "视频输出驱动 (vo)": "Video Output Driver (vo)",
  "视频输出驱动": "Video Output Driver",
  "D3D11 渲染 GPU": "D3D11 Render GPU",
  "优先独立显卡": "Prefer Discrete GPU",
  "优先核芯显卡": "Prefer Integrated GPU",
  "默认画面缩放模式": "Default Video Fit Mode",
  "启动播放时的初始画面比例裁剪方式": "Initial video aspect ratio / fit mode on playback start",
  "适应屏幕": "Fit Screen",
  "适应窗口": "Fit",
  "裁剪": "Crop / Fill",
  "填充裁切": "Fill",
  "拉伸铺满": "Stretch",
  "默认画面增强 (Anime4K)": "Default Upscaler (Anime4K)",
  "播放时默认全屏": "Start in Fullscreen",
  "播放时隐藏主界面": "Hide Main Window on Play",
  "最大音量上限（软件增益）": "Max Volume Limit (Boost)",
  "最大音量上限": "Max Volume Limit",
  "首选音频语言": "Preferred Audio Language",
  "多音轨片源优先自动选中的音频语言": "Preferred audio language for multi-track videos",
  "首选字幕语言": "Preferred Subtitle Language",
  "多字幕片源优先自动选中的主字幕语言": "Preferred primary subtitle language for multi-subtitle videos",
  "次字幕开关": "Secondary Subtitles",
  "启用双语次字幕轨道支持": "Enable dual-language secondary subtitle track",
  "首选次字幕语言": "Secondary Subtitle Language",
  "开启次字幕时默认匹配的语言": "Preferred language for secondary subtitle track",
  "中文 (chi / zho)": "Chinese (chi / zho)",
  "日语 (jpn)": "Japanese (jpn)",
  "英语 (eng)": "English (eng)",
  "韩语 (kor)": "Korean (kor)",
  "默认": "Default",
  "启用双语字幕": "Enable Secondary Subtitles",
  "次选字幕语言": "Secondary Subtitle Language",
  "预加载下一集": "Preload Next Episode",
  "剧集播放时提前解析后续集流地址并追加至播放队列，实现无缝连播": "Resolve upcoming episodes in advance for seamless continuous playback",
  "最大缓存大小 (MB)": "Max Cache Size (MB)",
  "最大缓存时长 (秒)": "Max Cache Duration (s)",
  "应用缓存目录": "App Cache Directory",

  // Settings: Subtitle & Danmaku
  "字幕字体": "Subtitle Font",
  "设置 mpv 渲染 SRT / VTT / Strip-ASS 字幕时的默认字体": "Default font for SRT / VTT / plain subtitles",
  "字幕大小": "Subtitle Size",
  "字幕位置": "Subtitle Position",
  "100 为画面底部基准线，数值越小越靠上": "100 is bottom baseline; smaller values move subtitles higher",
  "字幕位置 (次字幕)": "Secondary Subtitle Position",
  "顶部或次字幕垂直偏移百分比": "Vertical offset percentage for top/secondary subtitles",
  "字幕描边": "Subtitle Outline",
  "字幕阴影偏移": "Subtitle Shadow Offset",
  "字幕缩放": "Subtitle Scale",
  "字幕颜色": "Subtitle Color",
  "字幕描边颜色": "Subtitle Outline Color",
  "字幕阴影颜色": "Subtitle Shadow Color",
  "字体": "Font Family",
  "字号": "Font Size",
  "字幕字号": "Subtitle Font Size",
  "垂直位置": "Vertical Position",
  "描边大小": "Outline Size",
  "阴影偏移": "Shadow Offset",
  "缩放比例": "Scale",
  "粗体": "Bold",
  "主文字颜色": "Text Color",
  "描边颜色": "Outline Color",
  "阴影颜色": "Shadow Color",
  "开启弹幕": "Enable Danmaku",
  "内置已默认启用 Bilibili 免配置弹幕源（自动匹配番剧、电影、剧集与视频），亦支持导入本地 XML 与配置弹弹Play接口": "Built-in zero-config Bilibili danmaku enabled by default; also supports local XML and DandanPlay API",
  "启用弹幕": "Enable Danmaku",
  "默认开启弹幕": "Enable Danmaku by Default",
  "滚动弹幕最大行数": "Max Scrolling Rows",
  "顶部弹幕最大行数": "Max Top Rows",
  "底部弹幕最大行数": "Max Bottom Rows",
  "弹幕缩放": "Danmaku Scale",
  "弹幕行间距": "Danmaku Line Gap",
  "弹幕透明度": "Danmaku Opacity",
  "弹幕字号": "Danmaku Font Size",
  "弹幕滚动速度": "Danmaku Scroll Speed",
  "弹幕速度": "Danmaku Speed",
  "弹幕速度同步播放倍速": "Sync Danmaku with Playback Speed",
  "开启后，弹幕滚动速度会乘以当前视频播放倍速": "Multiply danmaku scroll speed by current video playback speed",
  "弹幕显示区域": "Danmaku Display Area",
  "限制弹幕占用的画面纵向比例": "Limit vertical screen area occupied by danmaku",
  "1/4屏": "1/4 Screen",
  "半屏": "Half Screen",
  "3/4屏": "3/4 Screen",
  "全屏": "Full Screen",
  "防挡底部字幕": "Avoid Bottom Subtitles",
  "为底部字幕区域保留安全留白，避免弹幕遮挡字幕": "Reserve safe margin at bottom so danmaku does not cover subtitles",
  "文字描边样式": "Text Outline Style",
  "标准描边": "Standard Stroke",
  "粗描边": "Heavy Stroke",
  "投影": "Drop Shadow",
  "无": "None",
  "同屏最大弹幕数": "Max On-Screen Danmaku",
  "设为 0 表示不限制同屏数量": "Set to 0 for unlimited on-screen danmaku",
  "合并短时重复弹幕": "Merge Duplicate Danmaku",
  "2.5 秒内相同内容的弹幕自动合并显示为「文本 ×N」": "Merge identical comments within 2.5s into 'text ×N'",
  "按类型屏蔽弹幕": "Block Danmaku by Type",
  "勾选后将在所有视频中自动屏蔽对应类型的弹幕": "Automatically hide selected danmaku types across all videos",
  "滚动": "Scroll",
  "顶部": "Top",
  "底部": "Bottom",
  "彩色": "Colored",
  "关键词 / 正则屏蔽词": "Keyword / Regex Blocklist",
  "支持普通关键词与 /正则/ 语法，点击右侧按钮打开屏蔽词列表管理": "Supports plain keywords and /regex/ rules",
  "内置 Bilibili 免配置弹幕源（默认开启）": "Built-in Bilibili Danmaku Source (Default On)",
  "弹弹Play / danmu_api 接口地址": "DandanPlay / danmu_api Base URL",
  "弹弹Play AppId (选填)": "DandanPlay AppId (Optional)",
  "弹弹Play AppSecret (选填)": "DandanPlay AppSecret (Optional)",
  "本地设置存储文件": "Local Settings File",
  "运行日志目录": "Logs Directory",
  "时间偏移": "Time Offset",
  "防字幕遮挡": "Avoid Subtitle Overlap",
  "合并重复弹幕": "Merge Duplicate Danmaku",
  "屏蔽滚动弹幕": "Block Scrolling Danmaku",
  "屏蔽顶部弹幕": "Block Top Danmaku",
  "屏蔽底部弹幕": "Block Bottom Danmaku",
  "屏蔽彩色弹幕": "Block Colored Danmaku",
  "弹幕跟随播放倍速": "Sync Danmaku with Playback Speed",
  "重置为默认": "Reset to Defaults",
  "恢复默认": "Reset to Defaults",
  "打开目录": "Open Folder",
  "管理屏蔽词": "Manage Blocklist",
  "确认": "Confirm",
  "取消": "Cancel",
  "保存": "Save",
  "删除": "Delete",

  // Mobile Player OSD & HUD
  "适应": "Fit",
  "填充": "Fill",
  "拉伸": "Stretch",
  "还原画面": "Reset View",
  "画面已还原": "View Reset",
  "已静音": "Muted",
  "已取消静音": "Unmuted",
  "静音": "Mute",
  "取消静音": "Unmute",
  "上一集": "Previous",
  "下一集": "Next",
  "弹幕已关闭": "Danmaku Off",
  "当前视频无可用文本字幕轨": "No text subtitle tracks available",
  "跳过片头": "Skip Intro",
  "跳过片尾": "Skip Outro",
  "跳过前情提要": "Skip Recap",
  "跳过下集预告": "Skip Preview",
  "跳过片尾 · 下一集": "Skip Outro · Next",
  "检测中": "Detecting",
};

/** High-frequency Simplified -> Traditional Chinese character map for UI labels */
const SC_CHARS =
  "万与专业丛东丝丢两严丧个丰临为丽举么义乌乐乔习乡书买乱争于亏云亚产亩亲亵亿仅从仑仓仪们价众优伙会伞伟传伤伦伪伫体余佣佥侠侣侥侦侧侨侩侪侬侮侯侵便促俄俊俏俐俑俗俘保信修俯俱俾倍倒倔倘候倚借倡倦倩倪债值倾假伟偏做停健偶偷偿傀傅储催傲傻像僚僧僵僻儿允元兄充兆先光克免兑党兰关兴养兽内冈册写军农冠冢冬冯冰冲决况冷净凄准凉凌减凑凛几凡凤凭凯击函凿划刘则刚创删别利刮到制刷券刹刺刻剂剐剑剥剧剩剪副割剽劝办功加务劣动助努劫励劲劳势勃勇勉勋匀包化北匣汇匮匹区医华协单卖卢卫却卷厂厅历厉压厌厕厢厦厨去县参双发变叙叠口古另只叫召叮可台史右叶号司叹吁吃各合吉吊同名后吐向吓吕吗君吝吞吟吠否吧含听启吴吵吸吹吻吼呀呆呈告员呜呢周味呵呼命和咏咨咬咱咳咸咽哀品哄哆哇哈响哎哑哗哟哥哦哨哩哪哭哮哲哺哼唁唆唇唉唐唤唬售唯唱唾啃啄商啊问启哑啪啡啤啥啦啪喂善喇喊喔喘喜喝喧喻丧乔单营";
const TC_CHARS =
  "萬與專業叢東絲丟兩嚴喪個豐臨為麗舉麼義烏樂喬習鄉書買亂爭於虧雲亞產畝親褻億僅從侖倉儀們價眾優夥會傘偉傳傷倫偽佇體餘傭僉俠侶僥偵側僑儈儕儂侮侯侵便促俄俊俏俐俑俗俘保信修俯俱俾倍倒倔倘候倚借倡倦倩倪債值傾假偉偏做停健偶偷償傀傅儲催傲傻像僚僧僵僻兒允元兄充兆先光克免兌黨蘭關興養獸內岡冊寫軍農冠塚冬馮冰衝決況冷淨淒準涼凌減湊凜幾凡鳳憑凱擊函鑿劃劉則剛創刪別利刮到制刷券剎刺刻劑剮劍剝劇剩剪副割剽勸辦功加務劣動助努劫勵勁勞勢勃勇勉勳勻包化北匣匯匱匹區醫華協單賣盧衛卻卷廠廳歷厲壓厭廁廂廈廚去縣參雙發變敘疊口古另只叫召叮可台史右葉號司嘆籲吃各合吉吊同名後吐向嚇呂嗎君吝吞吟吠否吧含聽啟吳吵吸吹吻吼呀呆呈告員嗚呢周味呵呼命和詠咨咬咱咳咸咽哀品哄哆哇哈響哎啞嘩喲哥哦哨哩哪哭哮哲哺哼唁唆唇唉唐喚唬售唯唱唾啃啄商啊問啟啞啪啡啤啥啦啪喂善喇喊喔喘喜喝喧喻喪喬單營";

const EXTRA_SC =
  "设语简体繁视频轨幕弹剧库网络缓存样式标题页显示隐藏默认交互键盘进退速度暂停静闭开启关跳过头尾选项务连接错误证书统计信息缩图标栏记录续观看历史搜索签类夹适应满窗亮调节复原确认删编辑添切换刷新总边阴粗细颜色透明蔽滚顶底区域延迟偏移预载数量阈值达动标记完问题帮助于核插件硬解码驱浅随系统托退出程序导入获失败成功演员职介推荐评级时长秒钟无可用当前仅悬";
const EXTRA_TC =
  "設語簡體繁視頻軌幕彈劇庫網絡緩存樣式標題頁顯示隱藏默認交互鍵盤進退速度暫停靜閉開啟關跳過頭尾選項務連接錯誤證書統計信息縮圖標欄記錄續觀看歷史搜索籤類夾適應滿窗亮調節復原確認刪編輯添切換刷新總邊陰粗細顏色透明蔽滾頂底區域延遲偏移預載數量閾值達動標記完問題幫助於核插件硬解碼驅淺隨系統托退出程序導入獲失敗成功演員職介推薦評級時長秒鐘無可用當前僅懸";

const SC_TO_TC_MAP = new Map<string, string>();
for (let i = 0; i < Math.min(SC_CHARS.length, TC_CHARS.length); i++) {
  if (SC_CHARS[i] !== TC_CHARS[i]) {
    SC_TO_TC_MAP.set(SC_CHARS[i], TC_CHARS[i]);
  }
}
for (let i = 0; i < Math.min(EXTRA_SC.length, EXTRA_TC.length); i++) {
  if (EXTRA_SC[i] !== EXTRA_TC[i]) {
    SC_TO_TC_MAP.set(EXTRA_SC[i], EXTRA_TC[i]);
  }
}

function toTraditionalChinese(text: string): string {
  let out = "";
  let changed = false;
  for (const ch of text) {
    const mapped = SC_TO_TC_MAP.get(ch);
    if (mapped) {
      out += mapped;
      changed = true;
    } else {
      out += ch;
    }
  }
  return changed ? out : text;
}

export function translateText(raw: string, locale: ResolvedLocale): string {
  if (locale === "zh-CN" || !raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  if (locale === "zh-TW") {
    return toTraditionalChinese(raw);
  }

  // English (`en-US`): exact match first
  const exact = ZH_TO_EN[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }

  // Pattern matches for dynamic HUD / labels
  const boostMatch = trimmed.match(/^(\d+(?:\.\d+)?)x\s*倍速播放中$/);
  if (boostMatch) return `${boostMatch[1]}x Speed Boost`;

  const speedMatch = trimmed.match(/^倍速\s*(\d+(?:\.\d+)?)x$/);
  if (speedMatch) return `Speed ${speedMatch[1]}x`;

  const brightMatch = trimmed.match(/^系统亮度\s*(\d+)%$/);
  if (brightMatch) return `Brightness ${brightMatch[1]}%`;

  const volMatch = trimmed.match(/^系统音量\s*(\d+)%$/);
  if (volMatch) return `Volume ${volMatch[1]}%`;

  const epListMatch = trimmed.match(/^选集\s*\((\d+\/\d+)\)$/);
  if (epListMatch) return `Episodes (${epListMatch[1]})`;

  const fitMatch = trimmed.match(/^画面模式：(适应|填充|拉伸)$/);
  if (fitMatch) return `Fit Mode: ${ZH_TO_EN[fitMatch[1]] ?? fitMatch[1]}`;

  const subMatch = trimmed.match(/^字幕：(.+)$/);
  if (subMatch) return `Subtitle: ${subMatch[1]}`;

  const skipMatch = trimmed.match(/^已(?:自动)?跳过(.+?)(?:\s*→\s*(.+))?$/);
  if (skipMatch) return `Skipped ${ZH_TO_EN[skipMatch[1]] ?? skipMatch[1]}`;

  return raw;
}

// WeakMap caches preserve original Chinese text so switching back to zh-CN is 100% lossless
const originalTextMap = new WeakMap<Text, { original: string; lastRendered: string }>();
const originalAttrMap = new WeakMap<Element, Record<string, { original: string; lastRendered: string }>>();

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "VIDEO", "AUDIO", "CANVAS", "CODE", "PRE"]);
const TRANSLATED_ATTRS = ["placeholder", "title", "aria-label"] as const;

function shouldSkipElement(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (cur.getAttribute("data-no-i18n") === "true") return true;
    cur = cur.parentElement;
  }
  return false;
}

function processTextNode(node: Text, locale: ResolvedLocale) {
  if (!node.parentElement || shouldSkipElement(node.parentElement)) return;
  const current = node.nodeValue ?? "";
  const entry = originalTextMap.get(node);

  let original: string;
  if (!entry) {
    if (!/[\u4e00-\u9fff]/.test(current)) return;
    original = current;
  } else if (current !== entry.lastRendered) {
    // React updated the underlying text content
    original = current;
  } else {
    original = entry.original;
  }

  const next = translateText(original, locale);
  originalTextMap.set(node, { original, lastRendered: next });
  if (node.nodeValue !== next) {
    node.nodeValue = next;
  }
}

function processElementAttrs(el: Element, locale: ResolvedLocale) {
  if (shouldSkipElement(el)) return;
  let map = originalAttrMap.get(el);
  for (const attr of TRANSLATED_ATTRS) {
    const val = el.getAttribute(attr);
    if (!val) continue;
    const entry = map?.[attr];
    let original: string;
    if (!entry) {
      if (!/[\u4e00-\u9fff]/.test(val)) continue;
      original = val;
    } else if (val !== entry.lastRendered) {
      original = val;
    } else {
      original = entry.original;
    }
    const next = translateText(original, locale);
    if (!map) {
      map = {};
      originalAttrMap.set(el, map);
    }
    map[attr] = { original, lastRendered: next };
    if (val !== next) {
      el.setAttribute(attr, next);
    }
  }
}

function walkSubtree(root: Node, locale: ResolvedLocale) {
  if (root.nodeType === Node.TEXT_NODE) {
    processTextNode(root as Text, locale);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  if (shouldSkipElement(el)) return;
  processElementAttrs(el, locale);

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let cur: Node | null = walker.nextNode();
  while (cur) {
    if (cur.nodeType === Node.TEXT_NODE) {
      processTextNode(cur as Text, locale);
    } else if (cur.nodeType === Node.ELEMENT_NODE) {
      processElementAttrs(cur as Element, locale);
    }
    cur = walker.nextNode();
  }
}

let activeObserver: MutationObserver | null = null;
let currentLocale: ResolvedLocale = "zh-CN";
let isApplying = false;

export function applyAppLanguage(language: AppLanguage): ResolvedLocale {
  const nextLocale = resolveEffectiveLocale(language);
  currentLocale = nextLocale;

  if (typeof document === "undefined") return nextLocale;
  document.documentElement.lang = nextLocale;

  isApplying = true;
  try {
    if (document.body) {
      walkSubtree(document.body, nextLocale);
    }
  } finally {
    isApplying = false;
  }

  if (activeObserver) {
    activeObserver.disconnect();
    activeObserver = null;
  }

  // Only keep observer running when non-zh-CN locale is active (zero overhead in default zh-CN)
  if (nextLocale !== "zh-CN" && document.body) {
    activeObserver = new MutationObserver((mutations) => {
      if (isApplying) return;
      isApplying = true;
      try {
        for (const m of mutations) {
          if (m.type === "characterData" && m.target.nodeType === Node.TEXT_NODE) {
            processTextNode(m.target as Text, currentLocale);
          } else if (m.type === "childList") {
            m.addedNodes.forEach((n) => walkSubtree(n, currentLocale));
          } else if (m.type === "attributes" && m.target.nodeType === Node.ELEMENT_NODE) {
            processElementAttrs(m.target as Element, currentLocale);
          }
        }
      } finally {
        isApplying = false;
      }
    });
    activeObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATED_ATTRS],
    });
  }

  return nextLocale;
}
