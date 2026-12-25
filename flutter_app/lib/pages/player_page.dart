import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';
import 'package:window_manager/window_manager.dart';

import '../models/danmaku_models.dart';
import '../models/emby_models.dart';
import '../services/danmaku_service.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/danmaku_overlay.dart';

class PlayerPage extends StatefulWidget {
  final AppState appState;
  final EmbyItem initialItem;
  final List<EmbyItem> playlist;
  final int initialIndex;

  const PlayerPage({
    super.key,
    required this.appState,
    required this.initialItem,
    this.playlist = const [],
    this.initialIndex = 0,
  });

  @override
  State<PlayerPage> createState() => _PlayerPageState();
}

class _PlayerPageState extends State<PlayerPage> {
  static const List<double> _speedPresets = [
    0.5,
    0.75,
    1.0,
    1.25,
    1.5,
    2.0,
    3.0,
  ];

  late final Player _player;
  late final VideoController _controller;
  final FocusNode _focusNode = FocusNode(debugLabel: 'PlayerFocus');

  late List<EmbyItem> _playlist;
  late int _currentIndex;
  late EmbyItem _currentItem;
  ResolvedPlayback? _resolvedPlayback;

  // Player stream states
  bool _isLoadingMedia = true;
  String? _errorMessage;
  bool _isPlaying = false;
  bool _isBuffering = false;
  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;
  Duration _buffer = Duration.zero;
  double _rate = 1.0;
  double _volume = 100.0;
  double _volumeBeforeMute = 100.0;
  bool _isMuted = false;
  late Tracks _tracks;
  late Track _activeTrack;
  int? _videoWidth;
  int? _videoHeight;
  BoxFit _videoFit = BoxFit.contain;
  bool _isFullscreen = false;

  // Seeking state
  bool _isDraggingSeek = false;
  double _dragSeekMs = 0.0;

  // OSD & HUD state
  bool _osdVisible = true;
  Timer? _osdHideTimer;
  String? _hudText;
  IconData? _hudIcon;
  Timer? _hudTimer;

  // Hold ArrowRight / Long-press speed boost
  bool _rightKeyDown = false;
  bool _rightKeyBoostActive = false;
  Timer? _rightKeyHoldTimer;
  bool _touchBoostActive = false;
  double _speedBeforeBoost = 1.0;

  // Stats overlay
  bool _showStats = false;
  Timer? _statsTimer;
  String _statsFps = '--';
  String _statsHwdecActive = '--';

  // Danmaku state
  List<DanmakuComment> _danmakuComments = const [];
  String _danmakuSourceLabel = '';
  bool _isLoadingDanmaku = false;

  // Reporting & subscriptions
  Timer? _progressReportTimer;
  final List<StreamSubscription<dynamic>> _subs = [];
  bool _disposed = false;
  bool _didResumeSeek = false;
  String? _activeExternalSubUrl;

  bool get _isDesktop =>
      Platform.isWindows || Platform.isLinux || Platform.isMacOS;

  PlayerSettingsModel get _settings => widget.appState.playerSettings;

  bool get _hasPrev => _playlist.length > 1 && _currentIndex > 0;

  bool get _hasNext =>
      _playlist.length > 1 && _currentIndex < _playlist.length - 1;

  @override
  void initState() {
    super.initState();
    _playlist = widget.playlist.isNotEmpty
        ? List<EmbyItem>.from(widget.playlist)
        : <EmbyItem>[widget.initialItem];
    _currentIndex = widget.initialIndex.clamp(0, _playlist.length - 1);
    _currentItem = _playlist[_currentIndex];

    _player = Player(
      configuration: const PlayerConfiguration(
        bufferSize: 64 * 1024 * 1024,
      ),
    );
    _tracks = _player.state.tracks;
    _activeTrack = _player.state.track;
    _controller = VideoController(
      _player,
      configuration: VideoControllerConfiguration(
        enableHardwareAcceleration: _settings.hwdec != 'no',
      ),
    );

    _configureNativePlayer();
    _bindPlayerStreams();
    _syncInitialFullscreenState();
    _resetOsdTimer();
    _loadCurrentItem();
  }

  Future<void> _configureNativePlayer() async {
    final platform = _player.platform;
    if (platform is NativePlayer) {
      try {
        await platform.setProperty('hwdec', _settings.hwdec);
        await platform.setProperty('volume-max', '150');
        await platform.setProperty('cache', 'yes');
        await platform.setProperty('demuxer-max-bytes', '128MiB');
        await platform.setProperty('demuxer-max-back-bytes', '32MiB');
      } catch (_) {
        // Ignore if backend rejects a specific property.
      }
    }
  }

  Future<void> _syncInitialFullscreenState() async {
    if (_isDesktop) {
      try {
        final full = await windowManager.isFullScreen();
        if (mounted) {
          setState(() => _isFullscreen = full);
        }
      } catch (_) {}
    }
  }

  void _bindPlayerStreams() {
    _subs.add(
      _player.stream.playing.listen((playing) {
        if (!mounted) return;
        final changed = _isPlaying != playing;
        setState(() => _isPlaying = playing);
        if (changed) {
          _reportProgress(eventName: playing ? 'Unpause' : 'Pause');
          if (playing) {
            _resetOsdTimer();
          } else {
            _osdHideTimer?.cancel();
          }
        }
      }),
    );

    _subs.add(
      _player.stream.position.listen((pos) {
        if (!mounted || _isDraggingSeek) return;
        setState(() => _position = pos);
      }),
    );

    _subs.add(
      _player.stream.duration.listen((dur) {
        if (!mounted) return;
        setState(() => _duration = dur);
        _tryInitialResumeSeek(dur);
      }),
    );

    _subs.add(
      _player.stream.buffer.listen((buf) {
        if (!mounted) return;
        setState(() => _buffer = buf);
      }),
    );

    _subs.add(
      _player.stream.buffering.listen((buffering) {
        if (!mounted) return;
        setState(() => _isBuffering = buffering);
      }),
    );

    _subs.add(
      _player.stream.rate.listen((rate) {
        if (!mounted) return;
        setState(() => _rate = rate);
      }),
    );

    _subs.add(
      _player.stream.volume.listen((vol) {
        if (!mounted) return;
        setState(() {
          _volume = vol;
          _isMuted = vol <= 0.01;
        });
      }),
    );

    _subs.add(
      _player.stream.tracks.listen((tracks) {
        if (!mounted) return;
        setState(() => _tracks = tracks);
      }),
    );

    _subs.add(
      _player.stream.track.listen((track) {
        if (!mounted) return;
        setState(() => _activeTrack = track);
      }),
    );

    _subs.add(
      _player.stream.width.listen((w) {
        if (!mounted) return;
        setState(() => _videoWidth = w);
      }),
    );

    _subs.add(
      _player.stream.height.listen((h) {
        if (!mounted) return;
        setState(() => _videoHeight = h);
      }),
    );

    _subs.add(
      _player.stream.completed.listen((completed) {
        if (!mounted || !completed) return;
        if (_hasNext) {
          _switchToIndex(_currentIndex + 1);
        }
      }),
    );

    _subs.add(
      _player.stream.error.listen((err) {
        if (!mounted || err.trim().isEmpty) return;
        setState(() {
          _errorMessage = err;
          _isLoadingMedia = false;
        });
      }),
    );
  }

  Future<void> _loadCurrentItem() async {
    final api = widget.appState.api;
    if (api == null) {
      setState(() {
        _isLoadingMedia = false;
        _errorMessage = '未连接到 Emby 服务器';
      });
      return;
    }

    // Report stopped for previous playback if switching episodes.
    await _reportStopped();
    _progressReportTimer?.cancel();

    if (!mounted) return;
    setState(() {
      _isLoadingMedia = true;
      _errorMessage = null;
      _resolvedPlayback = null;
      _position = Duration.zero;
      _duration = _currentItem.duration;
      _buffer = Duration.zero;
      _didResumeSeek = false;
      _activeExternalSubUrl = null;
      _danmakuComments = const [];
      _danmakuSourceLabel = '';
    });

    try {
      // Fetch full item details (chapters, media sources, resume ticks).
      EmbyItem detailed = _currentItem;
      try {
        detailed = await api.getItemDetail(_currentItem.id);
      } catch (_) {}

      final playback = await api.getPlaybackInfo(detailed);
      if (!mounted || _disposed) return;

      setState(() {
        _currentItem = detailed;
        _resolvedPlayback = playback;
      });

      await _player.open(
        Media(playback.streamUrl, httpHeaders: playback.headers),
        play: true,
      );

      if (!mounted || _disposed) return;
      setState(() => _isLoadingMedia = false);

      _tryInitialResumeSeek(_duration);

      // Report playback started.
      unawaited(
        api
            .reportPlaying(
              itemId: detailed.id,
              mediaSourceId: playback.mediaSource.id,
              playSessionId: playback.playSessionId,
              position: detailed.resumePosition,
            )
            .catchError((_) {}),
      );

      // Periodic 10-second progress reporting.
      _progressReportTimer = Timer.periodic(
        const Duration(seconds: 10),
        (_) => _reportProgress(eventName: 'TimeUpdate'),
      );

      // Background auto-match Bilibili danmaku without blocking playback.
      unawaited(_autoLoadDanmaku(detailed));
    } catch (e) {
      if (!mounted || _disposed) return;
      setState(() {
        _isLoadingMedia = false;
        _errorMessage = '加载视频失败: $e';
      });
    }
  }

  void _tryInitialResumeSeek(Duration mediaDuration) {
    if (_didResumeSeek) return;
    final resume = _currentItem.resumePosition;
    if (resume < const Duration(seconds: 5)) {
      _didResumeSeek = true;
      return;
    }
    final effectiveDuration =
        mediaDuration > Duration.zero ? mediaDuration : _currentItem.duration;
    if (effectiveDuration > const Duration(seconds: 30) &&
        resume < effectiveDuration - const Duration(seconds: 15)) {
      _didResumeSeek = true;
      _player.seek(resume);
      _showHud('已续播至 ${_formatDuration(resume)}', Icons.history_rounded);
    } else if (mediaDuration > Duration.zero) {
      _didResumeSeek = true;
    }
  }

  Future<void> _autoLoadDanmaku(EmbyItem item) async {
    if (_isLoadingDanmaku) return;
    _isLoadingDanmaku = true;
    try {
      final queryTitle = (item.seriesName?.trim().isNotEmpty == true)
          ? item.seriesName!.trim()
          : item.name.trim();
      final result = await DanmakuService.autoMatchBilibili(
        title: queryTitle,
        seasonNumber: item.parentIndexNumber,
        episodeNumber: item.indexNumber,
      );
      if (!mounted || _disposed || item.id != _currentItem.id) return;
      if (result.matched && result.comments.isNotEmpty) {
        setState(() {
          _danmakuComments = result.comments;
          _danmakuSourceLabel =
              '${result.sourceLabel} (${result.comments.length})';
        });
        _showHud(
          '已匹配弹幕 ${result.comments.length} 条',
          Icons.subtitles_rounded,
        );
      }
    } catch (_) {
      // Graceful fallback.
    } finally {
      _isLoadingDanmaku = false;
    }
  }

  Future<void> _importLocalDanmakuXml() async {
    try {
      final picked = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['xml'],
        dialogTitle: '选择 Bilibili XML 弹幕文件',
      );
      final path = picked?.files.single.path;
      if (path == null || path.isEmpty) return;

      final result = await DanmakuService.loadLocalXml(path);
      if (!mounted) return;
      if (result.matched && result.comments.isNotEmpty) {
        setState(() {
          _danmakuComments = result.comments;
          _danmakuSourceLabel =
              '${result.matchedTitle ?? result.sourceLabel} (${result.comments.length})';
        });
        if (!_settings.danmakuEnabled) {
          await widget.appState.updatePlayerSettings(
            _settings.copyWith(danmakuEnabled: true),
          );
        }
        _showHud(
          '已导入 ${result.comments.length} 条弹幕',
          Icons.check_circle_outline_rounded,
        );
      } else {
        _showHud('未解析到有效弹幕', Icons.error_outline_rounded);
      }
    } catch (_) {
      if (mounted) {
        _showHud('导入弹幕失败', Icons.error_outline_rounded);
      }
    }
  }

  Future<void> _loadPreviewDanmaku() async {
    final baseSec = _position.inMilliseconds / 1000.0;
    final preview = DanmakuService.generatePreviewComments(baseSec);
    if (!_settings.danmakuEnabled) {
      await widget.appState.updatePlayerSettings(
        _settings.copyWith(danmakuEnabled: true),
      );
    }
    if (!mounted) return;
    setState(() {
      _danmakuComments = preview;
      _danmakuSourceLabel = '测试弹幕 (${preview.length})';
    });
    _showHud('已加载测试弹幕 (${preview.length}条)', Icons.auto_awesome_rounded);
  }

  Future<void> _toggleDanmaku() async {
    final next = !_settings.danmakuEnabled;
    await widget.appState.updatePlayerSettings(
      _settings.copyWith(danmakuEnabled: next),
    );
    if (mounted) {
      setState(() {});
      _showHud(
        next ? '弹幕已开启' : '弹幕已关闭',
        next ? Icons.comment_rounded : Icons.comments_disabled_rounded,
      );
    }
  }

  Future<void> _reportProgress({required String eventName}) async {
    final api = widget.appState.api;
    final pb = _resolvedPlayback;
    if (api == null || pb == null) return;
    try {
      await api.reportProgress(
        itemId: pb.item.id,
        mediaSourceId: pb.mediaSource.id,
        playSessionId: pb.playSessionId,
        position: _position,
        isPaused: !_isPlaying,
        isMuted: _isMuted,
        volumeLevel: _volume.round().clamp(0, 100),
        eventName: eventName,
      );
    } catch (_) {}
  }

  Future<void> _reportStopped() async {
    final api = widget.appState.api;
    final pb = _resolvedPlayback;
    if (api == null || pb == null) return;
    try {
      await api.reportStopped(
        itemId: pb.item.id,
        mediaSourceId: pb.mediaSource.id,
        playSessionId: pb.playSessionId,
        position: _position,
      );
    } catch (_) {}
  }

  void _switchToIndex(int index) {
    if (index < 0 || index >= _playlist.length || index == _currentIndex) {
      return;
    }
    setState(() {
      _currentIndex = index;
      _currentItem = _playlist[index];
    });
    _loadCurrentItem();
  }

  // ---------------------------------------------------------------------------
  // OSD, HUD, Stats, Fullscreen
  // ---------------------------------------------------------------------------

  void _wakeOsd() {
    if (!_osdVisible) {
      setState(() => _osdVisible = true);
    }
    _resetOsdTimer();
  }

  void _toggleOsd() {
    setState(() => _osdVisible = !_osdVisible);
    if (_osdVisible) {
      _resetOsdTimer();
    } else {
      _osdHideTimer?.cancel();
    }
  }

  void _resetOsdTimer() {
    _osdHideTimer?.cancel();
    if (!_isPlaying) return;
    _osdHideTimer = Timer(const Duration(seconds: 3), () {
      if (mounted && _isPlaying && !_isDraggingSeek) {
        setState(() => _osdVisible = false);
      }
    });
  }

  void _showHud(String text, IconData icon, {bool persistent = false}) {
    _hudTimer?.cancel();
    setState(() {
      _hudText = text;
      _hudIcon = icon;
    });
    if (!persistent) {
      _hudTimer = Timer(const Duration(milliseconds: 1100), () {
        if (mounted) {
          setState(() {
            _hudText = null;
            _hudIcon = null;
          });
        }
      });
    }
  }

  void _clearHud() {
    _hudTimer?.cancel();
    if (mounted && _hudText != null) {
      setState(() {
        _hudText = null;
        _hudIcon = null;
      });
    }
  }

  void _toggleStats() {
    setState(() => _showStats = !_showStats);
    _statsTimer?.cancel();
    if (_showStats) {
      _refreshStats();
      _statsTimer = Timer.periodic(
        const Duration(seconds: 1),
        (_) => _refreshStats(),
      );
    }
  }

  Future<void> _refreshStats() async {
    final platform = _player.platform;
    if (platform is! NativePlayer) return;
    try {
      final fpsRaw = await platform.getProperty('estimated-vf-fps');
      final hwRaw = await platform.getProperty('hwdec-current');
      final fpsVal = double.tryParse(fpsRaw);
      if (!mounted) return;
      setState(() {
        _statsFps = fpsVal != null ? fpsVal.toStringAsFixed(1) : '--';
        _statsHwdecActive =
            hwRaw.trim().isNotEmpty ? hwRaw.trim() : _settings.hwdec;
      });
    } catch (_) {}
  }

  Future<void> _toggleFullscreen() async {
    final next = !_isFullscreen;
    await _setFullscreen(next);
  }

  Future<void> _setFullscreen(bool enable) async {
    if (_isDesktop) {
      try {
        await windowManager.setFullScreen(enable);
      } catch (_) {}
    } else {
      await SystemChrome.setEnabledSystemUIMode(
        enable ? SystemUiMode.immersiveSticky : SystemUiMode.edgeToEdge,
      );
    }
    if (mounted) {
      setState(() => _isFullscreen = enable);
    }
  }

  void _cycleAspectRatio() {
    final BoxFit next;
    final String label;
    if (_videoFit == BoxFit.contain) {
      next = BoxFit.cover;
      label = '画面比例: 填充裁切';
    } else if (_videoFit == BoxFit.cover) {
      next = BoxFit.fill;
      label = '画面比例: 拉伸铺满';
    } else {
      next = BoxFit.contain;
      label = '画面比例: 适应画面';
    }
    setState(() => _videoFit = next);
    _showHud(label, Icons.aspect_ratio_rounded);
  }

  // ---------------------------------------------------------------------------
  // Playback Controls
  // ---------------------------------------------------------------------------

  Future<void> _seekRelative(int deltaSeconds) async {
    final targetMs = (_position.inMilliseconds + deltaSeconds * 1000)
        .clamp(0, _duration.inMilliseconds > 0 ? _duration.inMilliseconds : 0);
    final target = Duration(milliseconds: targetMs);
    await _player.seek(target);
    final sign = deltaSeconds >= 0 ? '+' : '';
    _showHud(
      '$sign${deltaSeconds}s (${_formatDuration(target)})',
      deltaSeconds >= 0
          ? Icons.fast_forward_rounded
          : Icons.fast_rewind_rounded,
    );
  }

  Future<void> _adjustVolume(double delta) async {
    final next = (_volume + delta).clamp(0.0, 150.0);
    await _player.setVolume(next);
    if (next > 0.01) {
      _volumeBeforeMute = next;
    }
    _showHud(
      '音量 ${next.round()}%',
      next <= 0.01 ? Icons.volume_off_rounded : Icons.volume_up_rounded,
    );
  }

  Future<void> _toggleMute() async {
    if (_isMuted || _volume <= 0.01) {
      final restore = _volumeBeforeMute > 1.0 ? _volumeBeforeMute : 100.0;
      await _player.setVolume(restore);
      _showHud('取消静音 (${restore.round()}%)', Icons.volume_up_rounded);
    } else {
      _volumeBeforeMute = _volume;
      await _player.setVolume(0.0);
      _showHud('已静音', Icons.volume_off_rounded);
    }
  }

  Future<void> _setSpeed(double speed) async {
    final clamped = speed.clamp(0.25, 4.0);
    await _player.setRate(clamped);
    _showHud('${_formatSpeed(clamped)} 倍速', Icons.speed_rounded);
  }

  Future<void> _stepSpeed(int direction) async {
    var idx = _speedPresets.indexWhere((s) => (s - _rate).abs() < 0.05);
    if (idx < 0) {
      idx = _speedPresets.indexWhere((s) => s >= _rate);
      if (idx < 0) idx = _speedPresets.length - 1;
    }
    final nextIdx = (idx + direction).clamp(0, _speedPresets.length - 1);
    await _setSpeed(_speedPresets[nextIdx]);
  }

  // ---------------------------------------------------------------------------
  // Keyboard & Pointer Handlers
  // ---------------------------------------------------------------------------

  KeyEventResult _handleKeyEvent(FocusNode node, KeyEvent event) {
    final key = event.logicalKey;
    final shiftPressed = HardwareKeyboard.instance.isShiftPressed;

    // Handle ArrowRight hold-to-boost (>240ms) vs short tap seek.
    if (key == LogicalKeyboardKey.arrowRight) {
      if (event is KeyDownEvent) {
        if (shiftPressed) {
          _seekRelative(30);
          return KeyEventResult.handled;
        }
        if (!_rightKeyDown) {
          _rightKeyDown = true;
          _rightKeyBoostActive = false;
          _rightKeyHoldTimer?.cancel();
          _rightKeyHoldTimer = Timer(const Duration(milliseconds: 240), () {
            if (_rightKeyDown && mounted) {
              _speedBeforeBoost = _rate;
              _rightKeyBoostActive = true;
              final boost = _settings.longPressSpeed;
              _player.setRate(boost);
              _showHud(
                '${_formatSpeed(boost)} 快进中',
                Icons.fast_forward_rounded,
                persistent: true,
              );
            }
          });
        }
        return KeyEventResult.handled;
      } else if (event is KeyRepeatEvent) {
        if (shiftPressed) {
          _seekRelative(30);
        }
        return KeyEventResult.handled;
      } else if (event is KeyUpEvent) {
        _rightKeyHoldTimer?.cancel();
        if (_rightKeyBoostActive) {
          _rightKeyBoostActive = false;
          _player.setRate(_speedBeforeBoost);
          _clearHud();
        } else if (_rightKeyDown && !shiftPressed) {
          _seekRelative(_settings.seekStepSeconds);
        }
        _rightKeyDown = false;
        return KeyEventResult.handled;
      }
    }

    if (event is KeyRepeatEvent) {
      if (key == LogicalKeyboardKey.arrowLeft) {
        _seekRelative(shiftPressed ? -30 : -_settings.seekStepSeconds);
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.arrowUp) {
        _adjustVolume(5);
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.arrowDown) {
        _adjustVolume(-5);
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }

    if (event is! KeyDownEvent) return KeyEventResult.ignored;

    if (key == LogicalKeyboardKey.space) {
      _player.playOrPause();
      _wakeOsd();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowLeft) {
      _seekRelative(shiftPressed ? -30 : -_settings.seekStepSeconds);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowUp) {
      _adjustVolume(5);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowDown) {
      _adjustVolume(-5);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyF || key == LogicalKeyboardKey.enter) {
      _toggleFullscreen();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.escape) {
      if (_isFullscreen) {
        _setFullscreen(false);
      } else {
        Navigator.of(context).maybePop();
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyM) {
      _toggleMute();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyD) {
      _toggleDanmaku();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyI) {
      _toggleStats();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.bracketLeft) {
      _stepSpeed(-1);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.bracketRight) {
      _stepSpeed(1);
      return KeyEventResult.handled;
    }

    return KeyEventResult.ignored;
  }

  void _handlePointerSignal(PointerSignalEvent event) {
    if (event is PointerScrollEvent) {
      final delta = event.scrollDelta.dy < 0 ? 5.0 : -5.0;
      _adjustVolume(delta);
    }
  }

  void _handleLongPressStart(LongPressStartDetails _) {
    _speedBeforeBoost = _rate;
    _touchBoostActive = true;
    final boost = _settings.longPressSpeed;
    _player.setRate(boost);
    _showHud(
      '${_formatSpeed(boost)} 倍速中',
      Icons.fast_forward_rounded,
      persistent: true,
    );
  }

  void _handleLongPressEnd(LongPressEndDetails _) {
    if (_touchBoostActive) {
      _touchBoostActive = false;
      _player.setRate(_speedBeforeBoost);
      _clearHud();
    }
  }

  // ---------------------------------------------------------------------------
  // Menus & Dialogs (Danmaku / Audio / Subtitle / Speed)
  // ---------------------------------------------------------------------------

  void _openDanmakuSheet() {
    _osdHideTimer?.cancel();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: EmbyvTheme.bgElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final s = widget.appState.playerSettings;

            Future<void> updateSettings(PlayerSettingsModel next) async {
              await widget.appState.updatePlayerSettings(next);
              setSheetState(() {});
              if (mounted) setState(() {});
            }

            return SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(
                          Icons.comment_rounded,
                          color: EmbyvTheme.textPrimary,
                          size: 20,
                        ),
                        const SizedBox(width: 8),
                        const Text(
                          '弹幕设置',
                          style: TextStyle(
                            color: EmbyvTheme.textPrimary,
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const Spacer(),
                        if (_danmakuSourceLabel.isNotEmpty)
                          Text(
                            _danmakuSourceLabel,
                            style: const TextStyle(
                              color: EmbyvTheme.textSecondary,
                              fontSize: 12,
                            ),
                          ),
                        const SizedBox(width: 12),
                        Switch(
                          value: s.danmakuEnabled,
                          activeTrackColor: EmbyvTheme.accentEmby,
                          onChanged: (v) =>
                              updateSettings(s.copyWith(danmakuEnabled: v)),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 10,
                      runSpacing: 8,
                      children: [
                        FilledButton.tonalIcon(
                          onPressed: () {
                            Navigator.of(ctx).pop();
                            _importLocalDanmakuXml();
                          },
                          icon: const Icon(Icons.upload_file_rounded, size: 18),
                          label: const Text('导入 XML 弹幕'),
                        ),
                        FilledButton.tonalIcon(
                          onPressed: () {
                            Navigator.of(ctx).pop();
                            _loadPreviewDanmaku();
                          },
                          icon: const Icon(Icons.auto_awesome_rounded, size: 18),
                          label: const Text('测试弹幕'),
                        ),
                        FilledButton.tonalIcon(
                          onPressed: () {
                            Navigator.of(ctx).pop();
                            _autoLoadDanmaku(_currentItem);
                          },
                          icon: const Icon(Icons.cloud_download_rounded, size: 18),
                          label: const Text('自动匹配 Bilibili'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    _buildSliderRow(
                      label: '不透明度',
                      valueText: '${(s.danmakuOpacity * 100).round()}%',
                      value: s.danmakuOpacity.clamp(0.2, 1.0),
                      min: 0.2,
                      max: 1.0,
                      onChanged: (v) =>
                          updateSettings(s.copyWith(danmakuOpacity: v)),
                    ),
                    _buildSliderRow(
                      label: '字体大小',
                      valueText: '${s.danmakuFontSize.round()}px',
                      value: s.danmakuFontSize.clamp(14.0, 38.0),
                      min: 14.0,
                      max: 38.0,
                      onChanged: (v) =>
                          updateSettings(s.copyWith(danmakuFontSize: v)),
                    ),
                    _buildSliderRow(
                      label: '弹幕速度',
                      valueText: '${s.danmakuSpeed.toStringAsFixed(1)}x',
                      value: s.danmakuSpeed.clamp(0.5, 2.0),
                      min: 0.5,
                      max: 2.0,
                      onChanged: (v) =>
                          updateSettings(s.copyWith(danmakuSpeed: v)),
                    ),
                    _buildSliderRow(
                      label: '显示区域',
                      valueText: '${(s.danmakuArea * 100).round()}%',
                      value: s.danmakuArea.clamp(0.25, 1.0),
                      min: 0.25,
                      max: 1.0,
                      onChanged: (v) =>
                          updateSettings(s.copyWith(danmakuArea: v)),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    ).whenComplete(() {
      _focusNode.requestFocus();
      _resetOsdTimer();
    });
  }

  Widget _buildSliderRow({
    required String label,
    required String valueText,
    required double value,
    required double min,
    required double max,
    required ValueChanged<double> onChanged,
  }) {
    return Row(
      children: [
        SizedBox(
          width: 72,
          child: Text(
            label,
            style: const TextStyle(
              color: EmbyvTheme.textSecondary,
              fontSize: 13,
            ),
          ),
        ),
        Expanded(
          child: Slider(
            value: value,
            min: min,
            max: max,
            activeColor: EmbyvTheme.accentEmby,
            inactiveColor: EmbyvTheme.bgControl,
            onChanged: onChanged,
          ),
        ),
        SizedBox(
          width: 48,
          child: Text(
            valueText,
            textAlign: TextAlign.right,
            style: const TextStyle(
              color: EmbyvTheme.textPrimary,
              fontSize: 12,
            ),
          ),
        ),
      ],
    );
  }

  void _openAudioTrackMenu() {
    final audioTracks = _tracks.audio
        .where((t) => t.id != 'auto' && t.id != 'no')
        .toList();
    _osdHideTimer?.cancel();

    showModalBottomSheet<void>(
      context: context,
      backgroundColor: EmbyvTheme.bgElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.symmetric(vertical: 12),
            children: [
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                child: Text(
                  '选择音轨',
                  style: TextStyle(
                    color: EmbyvTheme.textPrimary,
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              if (audioTracks.isEmpty)
                const ListTile(
                  title: Text(
                    '默认音轨',
                    style: TextStyle(color: EmbyvTheme.textSecondary),
                  ),
                ),
              for (final track in audioTracks)
                ListTile(
                  leading: Icon(
                    _activeTrack.audio.id == track.id
                        ? Icons.radio_button_checked_rounded
                        : Icons.radio_button_unchecked_rounded,
                    color: _activeTrack.audio.id == track.id
                        ? EmbyvTheme.accentEmby
                        : EmbyvTheme.textMuted,
                    size: 20,
                  ),
                  title: Text(
                    _formatAudioTrackLabel(track),
                    style: const TextStyle(color: EmbyvTheme.textPrimary),
                  ),
                  onTap: () {
                    _player.setAudioTrack(track);
                    Navigator.of(ctx).pop();
                    _showHud(
                      '音轨: ${_formatAudioTrackLabel(track)}',
                      Icons.audiotrack_rounded,
                    );
                  },
                ),
            ],
          ),
        );
      },
    ).whenComplete(() {
      _focusNode.requestFocus();
      _resetOsdTimer();
    });
  }

  void _openSubtitleTrackMenu() {
    final embeddedSubs = _tracks.subtitle
        .where((t) => t.id != 'auto' && t.id != 'no')
        .toList();
    final externalSubs = _resolvedPlayback?.externalSubtitles ?? const [];
    _osdHideTimer?.cancel();

    showModalBottomSheet<void>(
      context: context,
      backgroundColor: EmbyvTheme.bgElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) {
        final isOff =
            _activeTrack.subtitle.id == 'no' && _activeExternalSubUrl == null;
        return SafeArea(
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.symmetric(vertical: 12),
            children: [
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                child: Text(
                  '选择字幕',
                  style: TextStyle(
                    color: EmbyvTheme.textPrimary,
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              ListTile(
                leading: Icon(
                  isOff
                      ? Icons.radio_button_checked_rounded
                      : Icons.radio_button_unchecked_rounded,
                  color:
                      isOff ? EmbyvTheme.accentEmby : EmbyvTheme.textMuted,
                  size: 20,
                ),
                title: const Text(
                  '关闭字幕',
                  style: TextStyle(color: EmbyvTheme.textPrimary),
                ),
                onTap: () {
                  _activeExternalSubUrl = null;
                  _player.setSubtitleTrack(SubtitleTrack.no());
                  Navigator.of(ctx).pop();
                  _showHud('字幕已关闭', Icons.subtitles_off_rounded);
                },
              ),
              for (final track in embeddedSubs)
                ListTile(
                  leading: Icon(
                    _activeExternalSubUrl == null &&
                            _activeTrack.subtitle.id == track.id
                        ? Icons.radio_button_checked_rounded
                        : Icons.radio_button_unchecked_rounded,
                    color: _activeExternalSubUrl == null &&
                            _activeTrack.subtitle.id == track.id
                        ? EmbyvTheme.accentEmby
                        : EmbyvTheme.textMuted,
                    size: 20,
                  ),
                  title: Text(
                    _formatSubtitleTrackLabel(track),
                    style: const TextStyle(color: EmbyvTheme.textPrimary),
                  ),
                  onTap: () {
                    _activeExternalSubUrl = null;
                    _player.setSubtitleTrack(track);
                    Navigator.of(ctx).pop();
                    _showHud(
                      '字幕: ${_formatSubtitleTrackLabel(track)}',
                      Icons.subtitles_rounded,
                    );
                  },
                ),
              for (final ext in externalSubs)
                if (ext.deliveryUrl != null && ext.deliveryUrl!.isNotEmpty)
                  ListTile(
                    leading: Icon(
                      _activeExternalSubUrl == ext.deliveryUrl
                          ? Icons.radio_button_checked_rounded
                          : Icons.radio_button_unchecked_rounded,
                      color: _activeExternalSubUrl == ext.deliveryUrl
                          ? EmbyvTheme.accentEmby
                          : EmbyvTheme.textMuted,
                      size: 20,
                    ),
                    title: Text(
                      '外挂 · ${ext.displayTitle ?? ext.title ?? ext.language ?? 'Subtitle ${ext.index}'}',
                      style: const TextStyle(color: EmbyvTheme.textPrimary),
                    ),
                    onTap: () {
                      final url = ext.deliveryUrl!;
                      _activeExternalSubUrl = url;
                      _player.setSubtitleTrack(
                        SubtitleTrack.uri(
                          url,
                          title: ext.displayTitle ?? ext.title,
                          language: ext.language,
                        ),
                      );
                      Navigator.of(ctx).pop();
                      _showHud(
                        '外挂字幕: ${ext.displayTitle ?? ext.language ?? '已切换'}',
                        Icons.subtitles_rounded,
                      );
                    },
                  ),
            ],
          ),
        );
      },
    ).whenComplete(() {
      _focusNode.requestFocus();
      _resetOsdTimer();
    });
  }

  String _formatAudioTrackLabel(AudioTrack track) {
    final parts = <String>[
      if (track.title != null && track.title!.trim().isNotEmpty)
        track.title!.trim(),
      if (track.language != null && track.language!.trim().isNotEmpty)
        track.language!.trim().toUpperCase(),
      if (track.codec != null && track.codec!.trim().isNotEmpty)
        track.codec!.trim().toUpperCase(),
    ];
    return parts.isNotEmpty ? parts.join(' · ') : '音轨 #${track.id}';
  }

  String _formatSubtitleTrackLabel(SubtitleTrack track) {
    final parts = <String>[
      if (track.title != null && track.title!.trim().isNotEmpty)
        track.title!.trim(),
      if (track.language != null && track.language!.trim().isNotEmpty)
        track.language!.trim().toUpperCase(),
    ];
    return parts.isNotEmpty ? parts.join(' · ') : '内封字幕 #${track.id}';
  }

  String _formatDuration(Duration d) {
    final totalSeconds = d.inSeconds < 0 ? 0 : d.inSeconds;
    final hours = totalSeconds ~/ 3600;
    final minutes = (totalSeconds % 3600) ~/ 60;
    final seconds = totalSeconds % 60;
    final mm = minutes.toString().padLeft(2, '0');
    final ss = seconds.toString().padLeft(2, '0');
    if (hours > 0) {
      return '$hours:$mm:$ss';
    }
    return '$mm:$ss';
  }

  String _formatSpeed(double speed) {
    if ((speed - speed.roundToDouble()).abs() < 0.01) {
      return '${speed.toStringAsFixed(1)}x';
    }
    return '${speed.toStringAsFixed(2).replaceAll(RegExp(r'0+$'), '')}x';
  }

  String get _headerTitle {
    if (_currentItem.seriesName != null &&
        _currentItem.seriesName!.trim().isNotEmpty) {
      return '${_currentItem.seriesName} · ${_currentItem.episodeLabel}';
    }
    return _currentItem.episodeLabel;
  }

  @override
  void dispose() {
    _disposed = true;
    _osdHideTimer?.cancel();
    _hudTimer?.cancel();
    _rightKeyHoldTimer?.cancel();
    _statsTimer?.cancel();
    _progressReportTimer?.cancel();
    for (final sub in _subs) {
      sub.cancel();
    }
    _subs.clear();

    unawaited(_reportStopped());

    if (_isFullscreen) {
      if (_isDesktop) {
        unawaited(windowManager.setFullScreen(false).catchError((_) {}));
      } else {
        unawaited(
          SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge)
              .catchError((_) {}),
        );
      }
    }

    _focusNode.dispose();
    unawaited(_player.dispose());
    super.dispose();
  }

  // ---------------------------------------------------------------------------
  // Build
  // ---------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final settings = _settings;

    return Scaffold(
      backgroundColor: Colors.black,
      body: Focus(
        focusNode: _focusNode,
        autofocus: true,
        onKeyEvent: _handleKeyEvent,
        child: Listener(
          onPointerSignal: _handlePointerSignal,
          onPointerHover: (_) => _wakeOsd(),
          child: MouseRegion(
            cursor: _osdVisible
                ? SystemMouseCursors.basic
                : SystemMouseCursors.none,
            child: Stack(
              fit: StackFit.expand,
              children: [
                // 1) Hardware-accelerated libmpv Video surface
                Video(
                  controller: _controller,
                  controls: NoVideoControls,
                  fit: _videoFit,
                  fill: Colors.black,
                ),

                // 2) Same-canvas GPU Danmaku Overlay
                DanmakuOverlay(
                  comments: _danmakuComments,
                  position: _position,
                  isPlaying: _isPlaying && !_isBuffering,
                  playbackSpeed: _rate,
                  enabled: settings.danmakuEnabled,
                  opacity: settings.danmakuOpacity,
                  fontSize: settings.danmakuFontSize,
                  speedMultiplier: settings.danmakuSpeed,
                  displayArea: settings.danmakuArea,
                ),

                // 3) Full-viewport gesture layer
                GestureDetector(
                  behavior: HitTestBehavior.translucent,
                  onTap: () {
                    _focusNode.requestFocus();
                    if (_isDesktop) {
                      _player.playOrPause();
                      _wakeOsd();
                    } else {
                      _toggleOsd();
                    }
                  },
                  onDoubleTap: () {
                    if (_isDesktop) {
                      _toggleFullscreen();
                    } else {
                      _player.playOrPause();
                      _wakeOsd();
                    }
                  },
                  onLongPressStart: _handleLongPressStart,
                  onLongPressEnd: _handleLongPressEnd,
                  child: const SizedBox.expand(),
                ),

                // 4) Loading / Buffering / Error indicator
                if (_isLoadingMedia || _isBuffering)
                  const IgnorePointer(
                    child: Center(
                      child: SizedBox(
                        width: 42,
                        height: 42,
                        child: CircularProgressIndicator(
                          strokeWidth: 3,
                          color: EmbyvTheme.accentEmby,
                        ),
                      ),
                    ),
                  ),

                if (_errorMessage != null)
                  Center(
                    child: Container(
                      constraints: const BoxConstraints(maxWidth: 420),
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: const Color(0xE6141920),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: EmbyvTheme.borderDefault),
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.error_outline_rounded,
                            color: EmbyvTheme.accentDanger,
                            size: 36,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            _errorMessage!,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              color: EmbyvTheme.textPrimary,
                              fontSize: 13.5,
                            ),
                          ),
                          const SizedBox(height: 14),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              OutlinedButton(
                                onPressed: () => Navigator.of(context).pop(),
                                child: const Text('返回'),
                              ),
                              const SizedBox(width: 12),
                              FilledButton(
                                onPressed: _loadCurrentItem,
                                style: FilledButton.styleFrom(
                                  backgroundColor: EmbyvTheme.accentEmby,
                                  foregroundColor: Colors.white,
                                ),
                                child: const Text('重试'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),

                // 5) Lightweight Stats Overlay (toggle with 'I')
                if (_showStats) _buildStatsOverlay(),

                // 6) Transient HUD Pill (volume / seek / boost / status)
                if (_hudText != null) _buildHudPill(),

                // 7) Auto-hiding Dark OSD (NO BackdropFilter)
                IgnorePointer(
                  ignoring: !_osdVisible,
                  child: AnimatedOpacity(
                    opacity: _osdVisible ? 1.0 : 0.0,
                    duration: const Duration(milliseconds: 180),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        _buildTopBar(),
                        _buildBottomBar(),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildStatsOverlay() {
    final res = (_videoWidth != null && _videoHeight != null)
        ? '${_videoWidth}x$_videoHeight'
        : '--';
    final cacheSec = (_buffer - _position).inSeconds.clamp(0, 9999);
    return Positioned(
      top: 68,
      left: 20,
      child: IgnorePointer(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: const Color(0xCC0D1219),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: EmbyvTheme.borderDefault),
          ),
          child: DefaultTextStyle(
            style: const TextStyle(
              color: EmbyvTheme.textPrimary,
              fontSize: 12,
              fontFamily: 'monospace',
              height: 1.45,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Resolution : $res'),
                Text('HWDec      : $_statsHwdecActive (${_settings.hwdec})'),
                Text('FPS        : $_statsFps'),
                Text('Cache      : +${cacheSec}s'),
                Text('Speed      : ${_formatSpeed(_rate)}'),
                Text(
                  'Danmaku    : ${_settings.danmakuEnabled ? "${_danmakuComments.length} items" : "OFF"}',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildHudPill() {
    return Positioned(
      top: 76,
      left: 0,
      right: 0,
      child: IgnorePointer(
        child: Center(
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
            decoration: BoxDecoration(
              color: const Color(0xD911161D),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: EmbyvTheme.borderDefault),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (_hudIcon != null) ...[
                  Icon(_hudIcon, color: EmbyvTheme.accentEmby, size: 18),
                  const SizedBox(width: 8),
                ],
                Text(
                  _hudText!,
                  style: const TextStyle(
                    color: EmbyvTheme.textPrimary,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTopBar() {
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            Color(0xD9000000),
            Color(0x66000000),
            Color(0x00000000),
          ],
        ),
      ),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 22),
          child: Row(
            children: [
              IconButton(
                tooltip: '返回 (Esc)',
                icon: const Icon(
                  Icons.arrow_back_rounded,
                  color: EmbyvTheme.textPrimary,
                ),
                onPressed: () {
                  if (_isFullscreen) {
                    _setFullscreen(false);
                  } else {
                    Navigator.of(context).pop();
                  }
                },
              ),
              const SizedBox(width: 4),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      _headerTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: EmbyvTheme.textPrimary,
                        fontSize: 15.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (_playlist.length > 1)
                      Text(
                        '第 ${_currentIndex + 1} / ${_playlist.length} 集',
                        style: const TextStyle(
                          color: EmbyvTheme.textSecondary,
                          fontSize: 11.5,
                        ),
                      ),
                  ],
                ),
              ),
              if (_danmakuSourceLabel.isNotEmpty)
                Container(
                  margin: const EdgeInsets.only(right: 8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0x99181E26),
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: EmbyvTheme.borderSubtle),
                  ),
                  child: Text(
                    _danmakuSourceLabel,
                    style: const TextStyle(
                      color: EmbyvTheme.textSecondary,
                      fontSize: 11.5,
                    ),
                  ),
                ),
              IconButton(
                tooltip: '播放统计 (I)',
                icon: Icon(
                  Icons.info_outline_rounded,
                  color: _showStats
                      ? EmbyvTheme.accentEmby
                      : EmbyvTheme.textPrimary,
                  size: 21,
                ),
                onPressed: _toggleStats,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBottomBar() {
    final totalMs = _duration.inMilliseconds > 0
        ? _duration.inMilliseconds.toDouble()
        : 1.0;
    final currentMs = _isDraggingSeek
        ? _dragSeekMs
        : _position.inMilliseconds.toDouble().clamp(0.0, totalMs);
    final bufferFrac =
        (_buffer.inMilliseconds / totalMs).clamp(0.0, 1.0);
    final playedFrac = (currentMs / totalMs).clamp(0.0, 1.0);

    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.bottomCenter,
          end: Alignment.topCenter,
          colors: [
            Color(0xE6000000),
            Color(0x88000000),
            Color(0x00000000),
          ],
        ),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 20, 16, 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Interactive Seekbar with buffer progress & chapter ticks
              _buildSeekBar(
                totalMs: totalMs,
                playedFrac: playedFrac,
                bufferFrac: bufferFrac,
              ),
              const SizedBox(height: 6),
              // Transport controls row
              LayoutBuilder(
                builder: (context, constraints) {
                  final isWide = constraints.maxWidth >= 640;
                  return Row(
                    children: [
                      if (_hasPrev)
                        IconButton(
                          tooltip: '上一集',
                          icon: const Icon(
                            Icons.skip_previous_rounded,
                            color: EmbyvTheme.textPrimary,
                          ),
                          onPressed: () => _switchToIndex(_currentIndex - 1),
                        ),
                      IconButton(
                        tooltip: _isPlaying ? '暂停 (Space)' : '播放 (Space)',
                        icon: Icon(
                          _isPlaying
                              ? Icons.pause_rounded
                              : Icons.play_arrow_rounded,
                          color: EmbyvTheme.textPrimary,
                          size: 28,
                        ),
                        onPressed: () {
                          _player.playOrPause();
                          _resetOsdTimer();
                        },
                      ),
                      if (_hasNext)
                        IconButton(
                          tooltip: '下一集',
                          icon: const Icon(
                            Icons.skip_next_rounded,
                            color: EmbyvTheme.textPrimary,
                          ),
                          onPressed: () => _switchToIndex(_currentIndex + 1),
                        ),
                      const SizedBox(width: 4),
                      Text(
                        '${_formatDuration(Duration(milliseconds: currentMs.round()))} / ${_formatDuration(_duration)}',
                        style: const TextStyle(
                          color: EmbyvTheme.textPrimary,
                          fontSize: 12.5,
                          fontFeatures: [FontFeature.tabularFigures()],
                        ),
                      ),
                      if (isWide) ...[
                        const SizedBox(width: 10),
                        IconButton(
                          tooltip: '静音 (M)',
                          icon: Icon(
                            _isMuted || _volume <= 0.01
                                ? Icons.volume_off_rounded
                                : (_volume < 50
                                    ? Icons.volume_down_rounded
                                    : Icons.volume_up_rounded),
                            color: EmbyvTheme.textPrimary,
                            size: 20,
                          ),
                          onPressed: _toggleMute,
                        ),
                        SizedBox(
                          width: 92,
                          child: SliderTheme(
                            data: SliderTheme.of(context).copyWith(
                              trackHeight: 3,
                              thumbShape: const RoundSliderThumbShape(
                                enabledThumbRadius: 6,
                              ),
                              overlayShape: const RoundSliderOverlayShape(
                                overlayRadius: 12,
                              ),
                            ),
                            child: Slider(
                              value: _volume.clamp(0.0, 150.0),
                              min: 0.0,
                              max: 150.0,
                              activeColor: EmbyvTheme.textPrimary,
                              inactiveColor: const Color(0x44FFFFFF),
                              onChanged: (v) {
                                _player.setVolume(v);
                                if (v > 0.01) _volumeBeforeMute = v;
                                _resetOsdTimer();
                              },
                            ),
                          ),
                        ),
                      ],
                      const Spacer(),
                      // Speed selector
                      PopupMenuButton<double>(
                        tooltip: '播放倍速 ([ / ])',
                        color: EmbyvTheme.bgElevated,
                        onSelected: (v) {
                          _setSpeed(v);
                          _resetOsdTimer();
                        },
                        itemBuilder: (_) => _speedPresets
                            .map(
                              (s) => PopupMenuItem<double>(
                                value: s,
                                child: Text(
                                  _formatSpeed(s),
                                  style: TextStyle(
                                    color: (s - _rate).abs() < 0.05
                                        ? EmbyvTheme.accentEmby
                                        : EmbyvTheme.textPrimary,
                                    fontWeight: (s - _rate).abs() < 0.05
                                        ? FontWeight.w700
                                        : FontWeight.w400,
                                  ),
                                ),
                              ),
                            )
                            .toList(),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 6,
                          ),
                          child: Text(
                            _formatSpeed(_rate),
                            style: const TextStyle(
                              color: EmbyvTheme.textPrimary,
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                      // Danmaku button
                      IconButton(
                        tooltip: '弹幕设置 (D 快捷开关)',
                        icon: Icon(
                          _settings.danmakuEnabled
                              ? Icons.comment_rounded
                              : Icons.comments_disabled_rounded,
                          color: _settings.danmakuEnabled
                              ? EmbyvTheme.accentEmby
                              : EmbyvTheme.textSecondary,
                          size: 20,
                        ),
                        onPressed: _openDanmakuSheet,
                      ),
                      // Audio track selector
                      IconButton(
                        tooltip: '音轨',
                        icon: const Icon(
                          Icons.audiotrack_rounded,
                          color: EmbyvTheme.textPrimary,
                          size: 20,
                        ),
                        onPressed: _openAudioTrackMenu,
                      ),
                      // Subtitle track selector
                      IconButton(
                        tooltip: '字幕',
                        icon: const Icon(
                          Icons.subtitles_rounded,
                          color: EmbyvTheme.textPrimary,
                          size: 20,
                        ),
                        onPressed: _openSubtitleTrackMenu,
                      ),
                      // Aspect ratio
                      IconButton(
                        tooltip: '画面比例',
                        icon: const Icon(
                          Icons.aspect_ratio_rounded,
                          color: EmbyvTheme.textPrimary,
                          size: 20,
                        ),
                        onPressed: _cycleAspectRatio,
                      ),
                      // Fullscreen toggle
                      IconButton(
                        tooltip: _isFullscreen ? '退出全屏 (F)' : '全屏 (F)',
                        icon: Icon(
                          _isFullscreen
                              ? Icons.fullscreen_exit_rounded
                              : Icons.fullscreen_rounded,
                          color: EmbyvTheme.textPrimary,
                          size: 23,
                        ),
                        onPressed: _toggleFullscreen,
                      ),
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSeekBar({
    required double totalMs,
    required double playedFrac,
    required double bufferFrac,
  }) {
    final chapters = _currentItem.chapters;

    return LayoutBuilder(
      builder: (context, constraints) {
        final barWidth = constraints.maxWidth.clamp(1.0, double.infinity);

        void updateDrag(double localDx) {
          final frac = (localDx / barWidth).clamp(0.0, 1.0);
          setState(() {
            _isDraggingSeek = true;
            _dragSeekMs = frac * totalMs;
          });
          _osdHideTimer?.cancel();
        }

        void commitSeek() {
          final target = Duration(milliseconds: _dragSeekMs.round());
          setState(() {
            _isDraggingSeek = false;
            _position = target;
          });
          _player.seek(target);
          _resetOsdTimer();
        }

        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: (details) {
            updateDrag(details.localPosition.dx);
            commitSeek();
          },
          onHorizontalDragStart: (details) =>
              updateDrag(details.localPosition.dx),
          onHorizontalDragUpdate: (details) =>
              updateDrag(details.localPosition.dx),
          onHorizontalDragEnd: (_) => commitSeek(),
          child: SizedBox(
            height: 26,
            child: Stack(
              alignment: Alignment.centerLeft,
              children: [
                // Track background
                Container(
                  height: _isDraggingSeek ? 6 : 4,
                  width: barWidth,
                  decoration: BoxDecoration(
                    color: const Color(0x40FFFFFF),
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                // Buffered progress
                Container(
                  height: _isDraggingSeek ? 6 : 4,
                  width: barWidth * bufferFrac,
                  decoration: BoxDecoration(
                    color: const Color(0x70FFFFFF),
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                // Played progress
                Container(
                  height: _isDraggingSeek ? 6 : 4,
                  width: barWidth * playedFrac,
                  decoration: BoxDecoration(
                    color: EmbyvTheme.accentEmby,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                // Chapter tick markers
                if (chapters.isNotEmpty && _duration.inMilliseconds > 0)
                  for (final ch in chapters)
                    if (ch.start > Duration.zero && ch.start < _duration)
                      Positioned(
                        left: (barWidth *
                                (ch.start.inMilliseconds / totalMs)
                                    .clamp(0.0, 1.0)) -
                            1,
                        child: Container(
                          width: 2,
                          height: 8,
                          color: const Color(0xCCFFFFFF),
                        ),
                      ),
                // Thumb
                Positioned(
                  left: (barWidth * playedFrac - 7).clamp(0.0, barWidth - 14),
                  child: Container(
                    width: 14,
                    height: 14,
                    decoration: const BoxDecoration(
                      color: Colors.white,
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
