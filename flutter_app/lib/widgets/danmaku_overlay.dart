import 'dart:collection';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../models/danmaku_models.dart';

class DanmakuOverlay extends StatefulWidget {
  final List<DanmakuComment> comments;
  final Duration position;
  final bool isPlaying;
  final double playbackSpeed;
  final bool enabled;
  final double opacity;
  final double fontSize;
  final double speedMultiplier;
  final double displayArea;

  const DanmakuOverlay({
    super.key,
    required this.comments,
    required this.position,
    required this.isPlaying,
    required this.playbackSpeed,
    required this.enabled,
    required this.opacity,
    required this.fontSize,
    required this.speedMultiplier,
    required this.displayArea,
  });

  @override
  State<DanmakuOverlay> createState() => _DanmakuOverlayState();
}

class _DanmakuOverlayState extends State<DanmakuOverlay>
    with SingleTickerProviderStateMixin {
  static const int _maxCacheEntries = 256;
  static const int _maxActiveItems = 120;

  late final Ticker _ticker;
  final _DanmakuRepaintNotifier _repaint = _DanmakuRepaintNotifier();
  final Stopwatch _clock = Stopwatch();

  final List<_ActiveDanmaku> _active = <_ActiveDanmaku>[];
  final LinkedHashMap<(String, Color, int, int), _CachedTextLayout>
      _layoutCache =
      LinkedHashMap<(String, Color, int, int), _CachedTextLayout>();

  // Track occupancy end times (in video seconds) for collision avoidance.
  final Map<int, double> _scrollTrackClearAt = <int, double>{};
  final Map<int, double> _topTrackClearAt = <int, double>{};
  final Map<int, double> _bottomTrackClearAt = <int, double>{};

  double _anchorPosSec = 0.0;
  double _currentSec = 0.0;
  int _nextIndex = 0;
  Size _viewportSize = Size.zero;

  bool get _shouldTick =>
      widget.enabled && widget.isPlaying && widget.comments.isNotEmpty;

  @override
  void initState() {
    super.initState();
    _anchorPosSec = widget.position.inMicroseconds / 1000000.0;
    _currentSec = _anchorPosSec;
    _nextIndex = _findStartIndex(widget.comments, _currentSec);
    _ticker = createTicker(_onTick);
    _syncTickerState();
  }

  @override
  void didUpdateWidget(covariant DanmakuOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);

    final commentsChanged = !identical(oldWidget.comments, widget.comments) ||
        oldWidget.comments.length != widget.comments.length;

    final styleChanged =
        (oldWidget.fontSize - widget.fontSize).abs() > 0.01 ||
            (oldWidget.opacity - widget.opacity).abs() > 0.01;

    if (styleChanged) {
      _layoutCache.clear();
    }

    final newPosSec = widget.position.inMicroseconds / 1000000.0;

    if (commentsChanged) {
      _resetTimeline(newPosSec);
    } else if ((newPosSec - _currentSec).abs() > 1.25) {
      // User seeked significantly: clear active items and jump index.
      _resetTimeline(newPosSec);
    } else if (oldWidget.position != widget.position) {
      // Normal playback progress update: re-anchor clock cleanly.
      _anchorPosSec = newPosSec;
      _clock.reset();
      if (_shouldTick && !_clock.isRunning) {
        _clock.start();
      }
      if (!widget.isPlaying) {
        _currentSec = newPosSec;
      }
    }

    if (!widget.enabled && oldWidget.enabled) {
      _clearActive();
    } else if (widget.enabled && !oldWidget.enabled) {
      _resetTimeline(newPosSec);
    }

    _syncTickerState();

    // If paused or style changed while visible, trigger a single repaint without running Ticker.
    if (widget.enabled &&
        widget.comments.isNotEmpty &&
        !_shouldTick &&
        (styleChanged ||
            commentsChanged ||
            oldWidget.displayArea != widget.displayArea ||
            oldWidget.enabled != widget.enabled)) {
      _repaint.bump();
    }
  }

  void _resetTimeline(double posSec) {
    _clearActive();
    _anchorPosSec = posSec;
    _currentSec = posSec;
    _clock.reset();
    if (_shouldTick) {
      _clock.start();
    }
    _nextIndex = _findStartIndex(widget.comments, posSec);
  }

  void _clearActive() {
    _active.clear();
    _scrollTrackClearAt.clear();
    _topTrackClearAt.clear();
    _bottomTrackClearAt.clear();
  }

  void _syncTickerState() {
    if (_shouldTick) {
      _anchorPosSec = _currentSec;
      _clock.reset();
      _clock.start();
      if (!_ticker.isActive) {
        _ticker.start();
      }
    } else {
      if (_ticker.isActive) {
        _ticker.stop();
      }
      if (_clock.isRunning) {
        _clock.stop();
      }
    }
  }

  void _onTick(Duration _) {
    if (!_shouldTick) {
      _syncTickerState();
      return;
    }

    final elapsedSec = _clock.elapsedMicroseconds / 1000000.0;
    _currentSec = _anchorPosSec + elapsedSec * widget.playbackSpeed;

    _advanceSimulation(_currentSec);
    _repaint.bump();
  }

  void _advanceSimulation(double nowSec) {
    final width = _viewportSize.width;
    final height = _viewportSize.height;
    if (width <= 1 || height <= 1) return;

    // 1) Remove expired items.
    _active.removeWhere((item) => nowSec >= item.endSec || nowSec < item.startSec - 0.5);

    // 2) Spawn comments whose timestamp <= nowSec.
    final comments = widget.comments;
    if (_nextIndex >= comments.length) return;

    final speedMult = widget.speedMultiplier.clamp(0.4, 2.5);
    final scrollDuration = 8.5 / speedMult;
    final fixedDuration = 4.0 / speedMult.clamp(0.6, 2.0);
    final lineHeight = widget.fontSize * 1.32;
    final usableHeight = (height * widget.displayArea.clamp(0.15, 1.0))
        .clamp(lineHeight, height);
    final trackCount = math.max(1, (usableHeight / lineHeight).floor());

    while (_nextIndex < comments.length &&
        comments[_nextIndex].timeSeconds <= nowSec) {
      final comment = comments[_nextIndex];
      _nextIndex++;

      // Skip comments that are already way in the past.
      if (nowSec - comment.timeSeconds > 1.0) continue;
      if (_active.length >= _maxActiveItems) continue;

      final layout = _getOrCreateLayout(comment);
      final textWidth = layout.width;

      if (comment.mode == DanmakuMode.scroll) {
        final track = _allocateScrollTrack(
          trackCount: trackCount,
          nowSec: comment.timeSeconds,
          viewportWidth: width,
          textWidth: textWidth,
          duration: scrollDuration,
        );
        if (track == null) continue;

        final y = 8.0 + track * lineHeight;
        _active.add(
          _ActiveDanmaku(
            comment: comment,
            layout: layout,
            startSec: comment.timeSeconds,
            endSec: comment.timeSeconds + scrollDuration,
            y: y,
            mode: DanmakuMode.scroll,
          ),
        );
      } else if (comment.mode == DanmakuMode.top) {
        final track = _allocateFixedTrack(
          trackMap: _topTrackClearAt,
          trackCount: trackCount,
          nowSec: comment.timeSeconds,
          duration: fixedDuration,
          fromBottom: false,
        );
        if (track == null) continue;

        final y = 8.0 + track * lineHeight;
        _active.add(
          _ActiveDanmaku(
            comment: comment,
            layout: layout,
            startSec: comment.timeSeconds,
            endSec: comment.timeSeconds + fixedDuration,
            y: y,
            mode: DanmakuMode.top,
          ),
        );
      } else {
        final track = _allocateFixedTrack(
          trackMap: _bottomTrackClearAt,
          trackCount: trackCount,
          nowSec: comment.timeSeconds,
          duration: fixedDuration,
          fromBottom: true,
        );
        if (track == null) continue;

        final y = math.max(
          8.0,
          usableHeight - (trackCount - track) * lineHeight,
        );
        _active.add(
          _ActiveDanmaku(
            comment: comment,
            layout: layout,
            startSec: comment.timeSeconds,
            endSec: comment.timeSeconds + fixedDuration,
            y: y,
            mode: DanmakuMode.bottom,
          ),
        );
      }
    }
  }

  int? _allocateScrollTrack({
    required int trackCount,
    required double nowSec,
    required double viewportWidth,
    required double textWidth,
    required double duration,
  }) {
    // Time required for this comment's tail to enter the screen completely.
    final speed = (viewportWidth + textWidth) / duration;
    final enterDuration = (textWidth + 36.0) / math.max(1.0, speed);

    int? bestTrack;
    double earliestClear = double.infinity;

    for (var i = 0; i < trackCount; i++) {
      final clearAt = _scrollTrackClearAt[i] ?? -1.0;
      if (clearAt <= nowSec) {
        _scrollTrackClearAt[i] = nowSec + enterDuration;
        return i;
      }
      if (clearAt < earliestClear) {
        earliestClear = clearAt;
        bestTrack = i;
      }
    }

    // If all tracks are busy, reuse the least-busy track only if overlap is mild.
    if (bestTrack != null && earliestClear - nowSec < 0.8) {
      _scrollTrackClearAt[bestTrack] = nowSec + enterDuration;
      return bestTrack;
    }
    return null;
  }

  int? _allocateFixedTrack({
    required Map<int, double> trackMap,
    required int trackCount,
    required double nowSec,
    required double duration,
    required bool fromBottom,
  }) {
    for (var step = 0; step < trackCount; step++) {
      final track = fromBottom ? (trackCount - 1 - step) : step;
      final clearAt = trackMap[track] ?? -1.0;
      if (clearAt <= nowSec) {
        trackMap[track] = nowSec + duration;
        return track;
      }
    }
    return null;
  }

  _CachedTextLayout _getOrCreateLayout(DanmakuComment comment) {
    final opacityQuantized =
        (widget.opacity.clamp(0.1, 1.0) * 100).round();
    final fontQuantized = (widget.fontSize * 10).round();
    final key = (
      comment.text,
      comment.color,
      fontQuantized,
      opacityQuantized,
    );

    final existing = _layoutCache.remove(key);
    if (existing != null) {
      _layoutCache[key] = existing;
      return existing;
    }

    final alpha = widget.opacity.clamp(0.1, 1.0);
    final fillAlphaByte = (alpha * 255).round().clamp(0, 255);
    final strokeAlphaByte = (alpha * 0.88 * 255).round().clamp(0, 255);
    final strokePaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = (widget.fontSize * 0.11).clamp(1.6, 3.2)
      ..strokeJoin = StrokeJoin.round
      ..color = Colors.black.withAlpha(strokeAlphaByte);

    final strokePainter = TextPainter(
      text: TextSpan(
        text: comment.text,
        style: TextStyle(
          fontSize: widget.fontSize,
          fontWeight: FontWeight.w600,
          foreground: strokePaint,
          height: 1.15,
        ),
      ),
      textDirection: TextDirection.ltr,
      maxLines: 1,
    )..layout();

    final fillPainter = TextPainter(
      text: TextSpan(
        text: comment.text,
        style: TextStyle(
          fontSize: widget.fontSize,
          fontWeight: FontWeight.w600,
          color: comment.color.withAlpha(fillAlphaByte),
          height: 1.15,
        ),
      ),
      textDirection: TextDirection.ltr,
      maxLines: 1,
    )..layout();

    final cached = _CachedTextLayout(
      strokePainter: strokePainter,
      fillPainter: fillPainter,
      width: fillPainter.width,
      height: fillPainter.height,
    );

    if (_layoutCache.length >= _maxCacheEntries) {
      _layoutCache.remove(_layoutCache.keys.first);
    }
    _layoutCache[key] = cached;
    return cached;
  }

  int _findStartIndex(List<DanmakuComment> list, double targetSec) {
    var low = 0;
    var high = list.length;
    while (low < high) {
      final mid = (low + high) >> 1;
      if (list[mid].timeSeconds < targetSec) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }

  @override
  void dispose() {
    _ticker.dispose();
    _clock.stop();
    _repaint.dispose();
    _layoutCache.clear();
    _active.clear();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.enabled || widget.comments.isEmpty) {
      return const SizedBox.shrink();
    }

    return IgnorePointer(
      child: RepaintBoundary(
        child: LayoutBuilder(
          builder: (context, constraints) {
            _viewportSize = Size(
              constraints.maxWidth.isFinite ? constraints.maxWidth : 0,
              constraints.maxHeight.isFinite ? constraints.maxHeight : 0,
            );
            return CustomPaint(
              size: _viewportSize,
              painter: _DanmakuPainter(
                repaint: _repaint,
                activeItems: _active,
                currentSecGetter: () => _currentSec,
              ),
            );
          },
        ),
      ),
    );
  }
}

class _DanmakuRepaintNotifier extends ChangeNotifier {
  void bump() => notifyListeners();
}

class _CachedTextLayout {
  final TextPainter strokePainter;
  final TextPainter fillPainter;
  final double width;
  final double height;

  const _CachedTextLayout({
    required this.strokePainter,
    required this.fillPainter,
    required this.width,
    required this.height,
  });
}

class _ActiveDanmaku {
  final DanmakuComment comment;
  final _CachedTextLayout layout;
  final double startSec;
  final double endSec;
  final double y;
  final DanmakuMode mode;

  const _ActiveDanmaku({
    required this.comment,
    required this.layout,
    required this.startSec,
    required this.endSec,
    required this.y,
    required this.mode,
  });
}

class _DanmakuPainter extends CustomPainter {
  final List<_ActiveDanmaku> activeItems;
  final double Function() currentSecGetter;

  _DanmakuPainter({
    required Listenable repaint,
    required this.activeItems,
    required this.currentSecGetter,
  }) : super(repaint: repaint);

  @override
  void paint(Canvas canvas, Size size) {
    if (activeItems.isEmpty || size.width <= 0 || size.height <= 0) return;

    final nowSec = currentSecGetter();
    canvas.save();
    canvas.clipRect(Offset.zero & size);

    for (final item in activeItems) {
      final duration = item.endSec - item.startSec;
      if (duration <= 0) continue;
      final progress = (nowSec - item.startSec) / duration;
      if (progress < 0.0 || progress > 1.0) continue;

      final double x;
      if (item.mode == DanmakuMode.scroll) {
        x = size.width - progress * (size.width + item.layout.width);
      } else {
        x = (size.width - item.layout.width) * 0.5;
      }

      final offset = Offset(x, item.y);
      item.layout.strokePainter.paint(canvas, offset);
      item.layout.fillPainter.paint(canvas, offset);
    }

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _DanmakuPainter oldDelegate) => false;
}
