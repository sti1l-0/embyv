# `portable_config` 便携插件与着色器配置说明

本目录是客户端专用的 **mpv 独立配置目录**（通过启动参数 `--config-dir=<本目录绝对路径>` 挂载）。客户端采用底层原生硬件加速 `mpv`（`gpu-next` / `d3d11`）渲染视频画面、顶层透明自绘 OSD 承载交互与高帧率弹幕的架构，本目录下的 `mpv.conf`、后台增强类 Lua/JS 脚本与 GLSL 着色器均会自动加载，且不会污染系统 `%APPDATA%\mpv` 全局配置。

---

## 1. 目录结构

```text
portable_config/
├── mpv.conf          # 核心解码、视频输出 (gpu-next / d3d11)、网络缓存与默认字幕参数
├── input.conf        # 脚本绑定映射配置（播放器快捷键可在客户端设置界面直接录制修改）
├── scripts/          # 存放后台增强类 .lua 或 .js 脚本，启动 mpv 时自动加载
├── script-opts/      # 存放各脚本对应的 .conf 配置文件（文件名与脚本标识一致）
├── shaders/          # 已内置全套 14 个 Anime4K_*.glsl 着色器，也可自行替换或新增
└── README.md         # 本说明文档
```

---

## 2. 开箱即用的官方 Anime4K v4.0.1 CNN 实时超分与线条还原

客户端已在 `portable_config/shaders/` 中**完整预置官方 `bloc97/Anime4K` v4.0.1（MIT 协议）全部 14 个训练卷积神经网络（CNN）着色器**（涵盖深度残差线条去模糊精修 `Restore_CNN_VL/M/S`、柔和抗振铃还原 `Restore_CNN_Soft_VL/M/S`、降噪超分卷积 `Upscale_Denoise_CNN_x2_VL/M`、亚像素 2x 深度超分 `Upscale_CNN_x2_VL/M/S`、自动预缩放 `AutoDownscalePre_x2/x4`、高光抗振铃抑制 `Clamp_Highlights` 及 `LICENSE-Anime4K.txt`），配合 `mpv.conf` 内置的高精度缩放基线（`spline36` / `mitchell` / `linear-downscaling`），在 **1080p 原生 1x 播放** 与 **2K/4K 放大播放** 下均能呈现平滑锐利、无锯齿的画面：

- **实时切换档位**：播放时点击右下角 **`⚙ 设置 → Anime4K`**，即可在 **6 档 HQ + 6 档 Fast**（`Mode A / B / C / A+A / B+B / C+A`）之间毫秒级热切换，所选档位会自动记忆并跨剧集持久化；也可在 **「设置 → 播放配置 → 默认画面增强 (Anime4K)」** 中预设默认档位。
- **状态核验**：按 `I` 键或开启 **`⚙ 设置 → 统计信息`**，即可在左上角诊断浮层查看当前 mpv 实际挂载生效的 `.glsl` 着色器列表。
- **自定义替换**：如果您希望使用特定版本的第三方 `Anime4K_*.glsl` 或 `FSRCNNX` 着色器，直接覆盖 `portable_config/shaders/` 下同名文件即可（客户端不会覆盖您已存在的文件）。

---

## 3. 如何安装 Lua / JS 扩展脚本

1. 下载所需的后台增强类 mpv 脚本（例如自动动态刷新率切换、音频响度标准化、自动色域校准等）。
2. 将单文件脚本（`.lua` / `.js`）或包含 `main.lua` 的插件子文件夹放入 `portable_config/scripts/`。
3. 若插件附带配置文件，请放入 `portable_config/script-opts/`。
4. 下次点击播放即可自动生效（注：播放器界面由客户端自绘透明 OSD 接管，请勿放入 `uosc` 等会绘制第二套控制条的全屏 UI 脚本）。
