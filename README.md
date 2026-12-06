# Embyv — Emby + mpv 桌面影视媒体库客户端 (v0.2.1)

**Embyv** 是基于 **Tauri v2 (Rust) + React 18 + TypeScript + Tailwind CSS v4** 构建的轻量、极简 Windows 深色主题桌面端 Emby 媒体库播放客户端。客户端专注于自建 NAS / 家庭媒体库的高画质直连消费体验，完整打通 **Emby 媒体库全链路浏览与断点续播**、**内置自绘透明 OSD `mpv` 硬解播放与剧集预挂载**、**免配置 Bilibili + 弹弹Play 多源实时 Canvas 弹幕引擎**、**官方 `bloc97/Anime4K v4.0.1` CNN 实时超分**、**进度条 Trickplay / BIF 缩略图预览**、**全局老板键与系统托盘**，以及 **一键自动下载 `mpv` 与便携绿色打包生态**。

---

## 1. 核心特性

### 1.1 Emby 媒体库全链路浏览与发现
- **自签证书与局域网直连友好**：自动探测 `/emby` 路径前缀与连通性测试，默认兼容家庭 NAS 自签名 HTTPS 证书（`ignoreSsl`）及系统/手动 HTTP 代理，原子化持久化多服务器会话（`servers.json` / `settings.json`）。
- **无边框深色玻璃拟态界面**：逻辑画布 `1280 × 776`，毛玻璃胶囊顶栏与栈式历史回退。
  - **首页聚合**：媒体库四联竖幅镜像倒影入口卡、`继续观看` 实时进度横滑条、最新电影与剧集海报墙、收藏视图。
  - **媒体库浏览与实时搜索**：7 列 `2:3` 网格 / 6 列 `16:9` 列表双视图、12 种排序字段（升降序）、多维筛选面板与 300ms 防抖搜索。
  - **影片与剧集详情页**：全幅剧照渐隐背景、ClearLogo 标题、多版本（`MediaSource`）/ 音轨 / 内外挂字幕轨独立记忆选择、分季选集（`16:9` 缩略图卡与数字胶囊双模式 + 跳集弹窗）与流媒体参数卡组。
  - **演职人员详情页 & 合集库 / 合集详情页**：点击详情页演员圆头像直达演职人员生平与参演电影/剧集作品墙（含 IMDb / TMDB 外链）；支持 `[ 合集 | 收藏 ]` 双页签合集库与 BoxSet 合集详情海报墙。

### 1.2 一体化自绘透明 OSD `mpv` 播放引擎与剧集播放列表预挂载
- **Win32 Owned Overlay Pair 无缝硬件加速架构（自动挂载 `--config-dir=<portable_config>`）**：
  - 采用无边框硬件加速 `mpv` 视频渲染窗口 + DWM DirectComposition 逐像素透明 `player-osd` WebView2 覆盖层的双窗联动方案，通过 Windows Named Pipe JSON IPC 低延迟双向通信，彻底兼顾原生 `mpv` 极限解码画质与现代深色毛玻璃交互体验。
  - 零遮挡呈现自绘进度条、章节标记气泡、音轨/主副字幕切换、2 页实时字幕样式与延迟微调、倍速（含长按 `→` 临时倍速）、画面比例缩放、内置 **14 款 Anime4K GLSL 实时超分着色器**（6 档 HQ + 6 档 Fast 一键热切换）与内核渲染统计浮层。
  - 起播瞬间预先注入媒体元数据至播放状态机后再唤醒 `player-osd`，确保远程高码率流缓冲首帧前即可零竞态触发弹幕自动匹配与剧照信息展示。
- **剧集播放列表预挂载（`seriesLoadCount`）与逐集进度同步**：
  - 起播剧集时按设置中的「剧集加载数量」（默认 `5` 集）在后台异步解析并追加同季后续剧集至 `mpv` 播放列表。
  - 无论在播放器内点击 `⏮` / `⏭` 切集、使用快捷键切集，还是单集自然播完（EOF）无缝连播下一集，Rust 监管协程均实时监听 `playlist-pos` 切换，自动为上一集上报 `Sessions/Playing/Stopped` 并为新集建立 `Sessions/Playing` 与每 10 秒 `Progress` 回传，前端剧集详情页同步高亮最新集数与已看状态。

### 1.3 免配置 Bilibili 弹幕引擎 + 弹弹Play 多源实时弹幕系统
- **开箱即用的内置 Bilibili 免配置弹幕源**：
  - 无需注册账号或填写任何密钥，起播或切集时客户端自动协商匿名 `buvid3`/`buvid4` 指纹与 WBI 动态签名，联合检索 **B站番剧/影视（PGC）** 与 **B站投稿视频（UGC）**，结合清洗后的剧名与标准 `SxxExx` 集数精准匹配并自动解压（Raw Deflate / Zlib / Gzip）拉取 XML 弹幕池。
- **可选弹弹Play 官方签名接口 / 自建 `danmu_api` 代理 + 本地 XML 导入**：
  - 支持在「设置 → 弹幕」选填弹弹Play 开放平台 `AppId` 与 `AppSecret`（自动注入 `X-AppId` / `X-Timestamp` / `X-Signature` SHA-256 签名头）或配置自建免签 `danmu_api` 聚合接口地址。
  - 播放器内置弹幕搜索面板支持按关键词手动检索并切换词条（清晰展示 `B站番剧` / `B站视频` / `弹弹Play` 来源角标），同时支持一键导入本地 Bilibili 标准 `.xml` 弹幕文件。
- **常驻高帧率 `<canvas>` 弹幕渲染与「发送预览测试弹幕」**：
  - 采用 HiDPI 自适应 HTML5 `<canvas>` 弹幕层常驻挂载于透明 OSD 窗口（控制栏 3 秒闲置自动隐藏后弹幕依然全程可见，开关切换零丢帧恢复），支持滚动 / 顶部 / 底部防重叠轨道分配、字体、字号、行间距、不透明度、弹幕速度、随播放倍速缩放与 `±0.5s` 实时偏移微调。
  - 底部控制栏 `弹` 按钮实时显示加载状态点与弹幕条数角标，匹配成功或未命中均提供清晰 HUD 提示；弹幕设置弹窗内置 **「发送预览测试弹幕」** 按钮，可随时向当前画面注入多条测试弹幕，直观预览并跨窗口实时调校显示效果。

### 1.4 进度条缩略图预览（Trickplay / Roku `.bif` / 章节回退）
- 在内置 OSD 进度条悬停拖拽时，弹出 `16:9` 毛玻璃预览浮层，由 Rust 内存缓存驱动三级极速解析：
  1. **Emby 4.8+ Trickplay 雪碧图**：自动解析多分辨率瓦片表并精确裁剪 `(tileIndex, spriteX, spriteY)`；
  2. **Roku `.bif` 二进制索引帧**：自动探测并解析 `index.bif` 帧偏移表，按时间戳二分查找提取对应 JPEG 画面帧；
  3. **章节缩略图回退**：回退展示对应章节封面图与章节标题气泡。

### 1.5 自定义快捷键录制、全局老板键与系统托盘
- **自定义播放器快捷键**：支持在「设置 → 默认与交互」中交互式录制 10 项播放控制按键（播放/暂停、快退/快进、长按倍速、音量加减、全屏、静音、弹幕开关、统计信息），自动处理按键冲突互换与一键恢复默认。
- **全局 Win32 老板键（Boss Key）**：基于原生 `RegisterHotKey` 系统级全局热键（如 `Ctrl+Alt+H`），即使焦点在其他软件中按下老板键，也能瞬间**暂停 `mpv` 播放并同时隐藏 `mpv` 视频窗口、OSD 窗口与客户端主界面**；再次按下即可原样恢复窗口（保持暂停态以防误出声）。
- **最小化到系统托盘**：开启「关闭时最小化到托盘」后，点击右上角关闭按钮或触发窗口关闭事件将隐藏至系统托盘图标，支持左键单击秒回主界面及右键托盘菜单（显示 Embyv / 暂停继续 / 老板键切换 / 退出 Embyv）。

### 1.6 一键自动下载 `mpv` 向导、便携绿色模式与一键打包
- **客户端内一键下载配置 `mpv`**：若本机尚未安装 `mpv.exe`，可在播放提示弹窗或「设置 → mpv 内核与插件」点击 **「一键自动下载并配置 mpv 内核」**，自动拉取 Windows `x86_64` 构建包、实时推送下载/解压进度并自动绑定路径。
- **绿色便携模式（`portable.mode`）**：支持在设置内一键切换便携模式；当程序同级存在 `portable.mode` 标记文件时，所有服务器凭据、设置、日志与弹幕缓存均保存在程序目录 `./data/` 下，真正实现拷入 U 盘或移动硬盘即插即用。

---

## 2. 环境准备、快速启动与便携版打包

### 2.1 前置依赖
1. **Node.js** `>= 20` 与 `npm`
2. **Rust 工具链**（`rustup` Windows MSVC `x86_64-pc-windows-msvc`）+ **Visual Studio C++ Build Tools** + **WebView2 Runtime**（Windows 10/11 内置）
3. **`mpv.exe`**（可选预装：未安装时可直接在客户端内一键自动下载，或放入 `./mpv/mpv.exe`，亦会自动探测 `PATH`、Scoop、WinGet、Chocolatey 与 `Program Files`）

### 2.2 常用开发与打包命令

在仓库根目录下打开终端（Windows PowerShell 5.1+）：

```powershell
# 1. 安装前端与 Tauri CLI 依赖
npm install

# 2. 启动桌面开发模式（热重载前端 + 编译拉起 Tauri v2 窗口）
npm run tauri dev

# 3. 检查前后端类型与运行全部 Rust 单元测试（Emby / Trickplay / BIF / 弹幕 / mpv / 热键）
npm run typecheck
cargo test --manifest-path src-tauri/Cargo.toml

# 4. 一键打包开箱即用的 Embyv Windows 绿色便携版（自动编译并生成目录与 ZIP 压缩包）
npm run package:portable
# 产物位置：
# - 便携目录：dist-portable/Embyv-Portable/（含 Embyv.exe、portable.mode、data/、portable_config/、mpv/）
# - 便携压缩包：dist-portable/Embyv-Portable-win-x64.zip

# 5. 构建标准 Tauri 安装包（NSIS / MSI）
npm run tauri build
```

---

## 3. `portable_config/` 插件与内置 Anime4K 着色器说明

仓库根目录及便携包均内置完整的 [`portable_config/`](./portable_config) 配置目录（客户端内可通过 **「设置 → mpv 内核与插件 → 打开 portable_config 目录」** 一键定位）：

```text
portable_config/
├── mpv.conf                      # 视频硬解 (hwdec=auto-safe)、gpu-next 渲染、流媒体缓存与默认字幕配置
├── input.conf                    # 底层辅助快捷键绑定（< / > 切集、Ctrl+1..6 / Ctrl+Shift+1..6 Anime4K 热键）
├── scripts/                      # 存放 .lua / .js 扩展脚本（内置 emby_client_hook.lua 状态与事件挂钩）
├── script-opts/                  # 存放脚本同名 .conf 配置文件（内置 stats.conf）
├── shaders/                      # 内置全部 14 款 Anime4K_*.glsl 着色器与 cas_light_sharpen.glsl
└── README.md                     # 详细插件与着色器安装说明
```

- **开箱即用官方 `bloc97/Anime4K v4.0.1` CNN 实时超分**：`portable_config/shaders/` 已随附并自动释放全套 14 个官方训练权重 `Anime4K_*.glsl` CNN 着色器文件（含 `Clamp_Highlights`、`Restore_CNN_VL/M/S`、`Restore_CNN_Soft_VL/M/S`、`Upscale_CNN_x2_VL/M/S`、`Upscale_Denoise_CNN_x2_VL/M`、`AutoDownscalePre_x2/x4` 及 `LICENSE-Anime4K.txt`）。
  - 在播放器内点击右下角 **`⚙ 设置 → Anime4K`**（或在「设置 → 默认与交互」预设默认档位）即可在 **关闭 / 6 档 HQ / 6 档 Fast** 间实时热切换并自动记忆；按 `I` 打开统计信息可实时查看已挂载的 `.glsl` 着色器列表。
- **扩展自定义 Lua / JS 插件与着色器**：将无界面增强类 `.lua` / `.js` 脚本放入 `portable_config/scripts/`、对应配置放入 `portable_config/script-opts/`，或将自定义 `.glsl` 放入 `portable_config/shaders/`，下次起播自动由 `mpv` 内核加载。

---

## 4. 项目架构与目录速览

详细架构、像素级设计规范与协议细节请参阅 [`ARCHITECTURE.md`](./ARCHITECTURE.md)、[`DESIGN_SPEC_MVP.md`](./DESIGN_SPEC_MVP.md)、[`DESIGN_SPEC_ITER2.md`](./DESIGN_SPEC_ITER2.md) 与 [`PROTOCOL_AND_MPV_SPEC.md`](./PROTOCOL_AND_MPV_SPEC.md)。

```text
desktop-media-client-ui-spec/
├── scripts/
│   └── package-portable.ps1      # 一键绿色便携目录与 ZIP 自动打包脚本 (npm run package:portable)
├── src/                          # React 18 + TypeScript + Tailwind CSS v4 前端
│   ├── types/                    # 与 Rust 1:1 对齐的共享契约 (emby / player / danmaku / settings / navigation)
│   ├── services/                 # 57 个 Tauri IPC 命令与事件封装 (configApi / embyApi / mpvApi / danmakuApi / systemApi)
│   ├── stores/AppStore.tsx       # 栈式路由历史、激活服务器、全局设置与播放会话上下文
│   ├── components/
│   │   ├── shell/                # 无边框毛玻璃顶栏 AppTitleBar (含托盘最小化拦截)、服务器面板与添加弹窗
│   │   └── media/                # 海报卡、继续观看卡、四联镜像媒体库卡、内置一键下载 mpv 引导弹窗
│   ├── pages/
│   │   ├── Home/ & Library/      # 首页聚合行、收藏页、媒体库分类网格、12 项排序与多维筛选
│   │   ├── Search/               # 防抖实时搜索与清晰度/码率角标结果墙
│   │   ├── Detail/               # 电影详情页与剧集选集详情页 (含播放列表预挂载与切集进度实时联动)
│   │   ├── Person/               # 演职人员详情页 (肖像、简介、参演电影/剧集墙、IMDb/TMDB 外链)
│   │   ├── Collections/          # 合集库 ([合集|收藏] 双页签) 与合集详情页
│   │   ├── Player/               # 内置透明 OSD 播放器 (常驻 Canvas 弹幕引擎、测试弹幕/多源搜索/XML 弹窗、Trickplay 预览、Anime4K)
│   │   └── Settings/             # 快捷键录制器与老板键、B站免配置+弹弹Play弹幕设置、mpv 内核一键下载向导、portable.mode 管理
│   └── App.tsx                   # 主窗口栈式路由分发 + `?window=player` 独立透明 OSD 窗口入口
├── src-tauri/                    # Tauri v2 Rust 后端
│   ├── Cargo.toml                # tauri(tray-icon), reqwest(rustls-tls), quick-xml, flate2, windows-sys, sha2, base64
│   └── src/
│       ├── config/               # settings.json (含跨窗口实时同步)、portable.mode、mpv 探测与 GitHub Release 自动下载器
│       ├── emby/                 # Emby REST 客户端、演职人员/合集查询、Trickplay 雪碧图与 Roku .bif 帧提取、进度同步
│       ├── mpv/                  # 内置 OSD mpv 监管、剧集播放列表预挂载与逐集上报、Win32 Owned Overlay 同步、Named Pipe IPC
│       ├── danmaku/              # Bilibili 免配置 WBI 番剧/视频弹幕源、弹弹Play X-Signature 签名客户端、XML/Deflate 解析器
│       ├── system/               # 系统托盘菜单 (TrayIconBuilder)、关闭最小化拦截、Win32 RegisterHotKey 全局老板键线程
│       └── lib.rs / state.rs     # 全局状态组装与全部 57 个 Tauri IPC 命令注册入口
└── portable_config/              # 专供 mpv 内核挂载的便携配置、Lua 脚本与 14 款 Anime4K GLSL 着色器目录
```
