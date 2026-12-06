#Requires -Version 5.1
<#
.SYNOPSIS
    One-Click Portable Packager for Embyv (Emby + mpv Desktop Media Client, Windows x64).
.DESCRIPTION
    1. Builds the Vite + TypeScript frontend (`npm run build`) unless `-SkipFrontend` is passed.
    2. Automatically imports Visual Studio MSVC `vcvars64.bat` when `cl.exe` / `link.exe` are not on PATH.
    3. Builds the Rust Tauri binary (`--release` by default, or debug with `-DebugBuild`, or reuses existing binary with `-SkipCargoBuild`).
    4. Stages a self-contained portable directory at `dist-portable/Embyv-Portable/` containing:
       - `Embyv.exe`
       - `portable.mode` (activates `./data/` portable storage)
       - `data/`
       - `portable_config/` (all 14 official bloc97/Anime4K v4.0.1 GLSL shaders, Lua hooks, `mpv.conf`, `input.conf`)
       - `mpv/` (bundles local `./mpv/*` if present + `放入mpv说明.txt`)
    5. Compresses `dist-portable/Embyv-Portable-win-x64.zip` via built-in `C:\Windows\System32\tar.exe`.
#>
[CmdletBinding()]
param(
    [switch]$DebugBuild,
    [switch]$SkipFrontend,
    [switch]$SkipCargoBuild
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    Write-Host "==> [1/5] Preparing workspace in $RepoRoot" -ForegroundColor Cyan

    if (-not $SkipFrontend) {
        Write-Host "==> [2/5] Building React + TypeScript frontend (npm run build)..." -ForegroundColor Cyan
        npm run build
        if ($LASTEXITCODE -ne 0) {
            throw "Frontend build (npm run build) failed with exit code $LASTEXITCODE."
        }
    } else {
        Write-Host "==> [2/5] Skipping frontend build (-SkipFrontend)." -ForegroundColor Yellow
    }

    $DistIndex = Join-Path $RepoRoot "dist\index.html"
    if (-not (Test-Path $DistIndex)) {
        throw "Frontend dist bundle missing at $DistIndex. Run 'npm run build' (or omit -SkipFrontend) before building custom-protocol binary."
    }

    function Import-MsvcEnvironment {
        if (Get-Command link.exe -ErrorAction SilentlyContinue) {
            return
        }

        $vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
        $vcvars = $null

        if (Test-Path $vswhere) {
            $installPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Select-Object -First 1
            if ($installPath) {
                $candidate = Join-Path $installPath "VC\Auxiliary\Build\vcvars64.bat"
                if (Test-Path $candidate) {
                    $vcvars = $candidate
                }
            }
        }

        if (-not $vcvars) {
            $fallbacks = @(
                "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat",
                "C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat",
                "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat",
                "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat",
                "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat",
                "C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
            )
            foreach ($item in $fallbacks) {
                if (Test-Path $item) {
                    $vcvars = $item
                    break
                }
            }
        }

        if ($vcvars) {
            Write-Host "    Importing MSVC toolchain from: $vcvars" -ForegroundColor DarkGray
            $envLines = cmd.exe /c "`"$vcvars`" >nul && set"
            foreach ($line in $envLines) {
                if ($line -match "^([^=]+)=(.*)$") {
                    [System.Environment]::SetEnvironmentVariable($matches[1], $matches[2], "Process")
                }
            }
        }
    }

    function Get-PeSubsystem {
        param([Parameter(Mandatory = $true)][string]$BinaryPath)
        $fs = [System.IO.File]::OpenRead($BinaryPath)
        try {
            $buf = New-Object byte[] 4096
            $read = $fs.Read($buf, 0, $buf.Length)
            if ($read -lt 256) {
                throw "Binary too small to contain valid PE header: $BinaryPath"
            }
            $mz = [System.BitConverter]::ToUInt16($buf, 0)
            if ($mz -ne 0x5A4D) {
                throw "Invalid DOS MZ magic (0x$($mz.ToString('X4'))) in $BinaryPath"
            }
            $peOffset = [System.BitConverter]::ToInt32($buf, 0x3C)
            if ($peOffset -lt 0 -or ($peOffset + 94) -gt $read) {
                throw "PE header offset ($peOffset) out of bounds in $BinaryPath"
            }
            $peSig = [System.BitConverter]::ToUInt32($buf, $peOffset)
            if ($peSig -ne 0x00004550) {
                throw "Invalid PE signature (0x$($peSig.ToString('X8'))) in $BinaryPath"
            }
            # OptionalHeader starts at peOffset + 24; Subsystem (UInt16) is at OptionalHeader + 68
            return [System.BitConverter]::ToUInt16($buf, $peOffset + 24 + 68)
        } finally {
            $fs.Dispose()
        }
    }

    $ProfileDir = if ($DebugBuild) { "debug" } else { "release" }

    if (-not $SkipCargoBuild) {
        Import-MsvcEnvironment
        Write-Host "==> [3/5] Building Rust Tauri binary ($ProfileDir, --features custom-protocol)..." -ForegroundColor Cyan
        if ($DebugBuild) {
            cargo build --offline --features custom-protocol --manifest-path src-tauri/Cargo.toml
        } else {
            cargo build --release --offline --features custom-protocol --manifest-path src-tauri/Cargo.toml
        }
        if ($LASTEXITCODE -ne 0) {
            throw "Rust cargo build ($ProfileDir) failed with exit code $LASTEXITCODE."
        }
    } else {
        Write-Host "==> [3/5] Skipping cargo build (-SkipCargoBuild)." -ForegroundColor Yellow
    }

    $ExePath = Join-Path $RepoRoot "src-tauri\target\$ProfileDir\Embyv.exe"
    if (-not (Test-Path $ExePath)) {
        throw "Compiled executable not found at $ExePath (refusing to fall back across profiles)."
    }

    $PeSubsystem = Get-PeSubsystem -BinaryPath $ExePath
    $SubsystemLabel = switch ($PeSubsystem) {
        2 { "WINDOWS_GUI (no console window)" }
        3 { "WINDOWS_CUI (console window)" }
        default { "UNKNOWN ($PeSubsystem)" }
    }
    Write-Host "    Verified PE Subsystem for Embyv.exe ($ProfileDir): $PeSubsystem ($SubsystemLabel)" -ForegroundColor Cyan
    if ((-not $DebugBuild) -and ($PeSubsystem -ne 2)) {
        throw "Release binary $ExePath has PE Subsystem=$PeSubsystem ($SubsystemLabel); expected 2 (IMAGE_SUBSYSTEM_WINDOWS_GUI)!"
    }

    Write-Host "==> [4/5] Staging portable bundle in dist-portable/Embyv-Portable/..." -ForegroundColor Cyan
    $DistRoot = Join-Path $RepoRoot "dist-portable"
    $StageDir = Join-Path $DistRoot "Embyv-Portable"
    $ZipOutput = Join-Path $DistRoot "Embyv-Portable-win-x64.zip"

    # Remove legacy pre-rebrand staging artifacts if present
    $LegacyDir = Join-Path $DistRoot "EmbyMpvClient-Portable"
    $LegacyZip = Join-Path $DistRoot "EmbyMpvClient-Portable-win-x64.zip"
    if (Test-Path $LegacyDir) { Remove-Item -Recurse -Force $LegacyDir }
    if (Test-Path $LegacyZip) { Remove-Item -Force $LegacyZip }

    if (Test-Path $StageDir) {
        Remove-Item -Recurse -Force $StageDir
    }
    New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $StageDir "data") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $StageDir "mpv") | Out-Null

    # 1. Main executable & portable.mode marker
    Copy-Item -Force $ExePath (Join-Path $StageDir "Embyv.exe")
    $PortableMarkerText = "portable=true`r`n# 便携模式标记文件：存在此文件时，所有账号、设置与缓存均保存在同级 ./data/ 目录中。`r`n"
    [System.IO.File]::WriteAllText((Join-Path $StageDir "portable.mode"), $PortableMarkerText, [System.Text.UTF8Encoding]::new($false))

    # 2. Copy portable_config/ (shaders, scripts, script-opts, mpv.conf, input.conf)
    $SourcePortableCfg = Join-Path $RepoRoot "portable_config"
    if (Test-Path $SourcePortableCfg) {
        Copy-Item -Recurse -Force $SourcePortableCfg (Join-Path $StageDir "portable_config")
    }

    # 3. Copy local ./mpv/* if present + write Chinese mpv guide
    $SourceMpvDir = Join-Path $RepoRoot "mpv"
    if (Test-Path $SourceMpvDir) {
        Get-ChildItem -Path $SourceMpvDir -Force | Copy-Item -Recurse -Force -Destination (Join-Path $StageDir "mpv")
    }
    $MpvGuideText = @"
【Embyv · mpv 播放内核放置说明】

方式一（推荐 · 客户端内一键自动下载）：
直接双击运行上一级目录的 Embyv.exe，进入「设置 -> mpv 内核与插件」，点击「一键自动下载并配置 mpv 内核」，程序将自动下载并解压至此目录。

方式二（手动放入便携版 mpv）：
将下载好的 Windows 64位 mpv 解压包内的全部文件（确保包含 mpv.exe）直接放入本 ./mpv/ 文件夹内，使路径为：
  Embyv-Portable/mpv/mpv.exe
Embyv 启动时会自动识别并优先使用本目录下的 mpv.exe。
"@
    [System.IO.File]::WriteAllText((Join-Path $StageDir "mpv\放入mpv说明.txt"), $MpvGuideText, [System.Text.UTF8Encoding]::new($false))

    if (Test-Path (Join-Path $RepoRoot "README.md")) {
        Copy-Item -Force (Join-Path $RepoRoot "README.md") (Join-Path $StageDir "README.md")
    }

    Write-Host "==> [5/5] Creating ZIP archive: $ZipOutput" -ForegroundColor Cyan
    if (Test-Path $ZipOutput) {
        Remove-Item -Force $ZipOutput
    }
    $TarExe = "$env:SystemRoot\System32\tar.exe"
    if (-not (Test-Path $TarExe)) {
        $TarExe = "tar.exe"
    }
    & $TarExe -a -c -f $ZipOutput -C $DistRoot "Embyv-Portable"
    if ($LASTEXITCODE -ne 0) {
        throw "tar.exe archive packaging failed with exit code $LASTEXITCODE."
    }

    $ZipSizeMb = [Math]::Round(((Get-Item $ZipOutput).Length / 1MB), 2)
    Write-Host "Done! Portable package ready ($ZipSizeMb MB): $ZipOutput" -ForegroundColor Green
} finally {
    Pop-Location
}
