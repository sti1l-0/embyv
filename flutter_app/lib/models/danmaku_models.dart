import 'package:flutter/material.dart';

enum DanmakuMode { scroll, top, bottom }

class DanmakuComment {
  final double timeSeconds;
  final DanmakuMode mode;
  final Color color;
  final String text;

  const DanmakuComment({
    required this.timeSeconds,
    required this.mode,
    required this.color,
    required this.text,
  });
}

class DanmakuLoadResult {
  final bool matched;
  final String sourceLabel;
  final String? matchedTitle;
  final List<DanmakuComment> comments;

  const DanmakuLoadResult({
    required this.matched,
    required this.sourceLabel,
    this.matchedTitle,
    this.comments = const [],
  });
}
