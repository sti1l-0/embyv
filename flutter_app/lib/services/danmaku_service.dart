import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:xml/xml.dart';

import '../models/danmaku_models.dart';

class DanmakuService {
  static const Map<String, String> _bilibiliHeaders = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
            '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Referer': 'https://www.bilibili.com/',
    'Accept': 'application/json, text/xml, */*',
  };

  /// Parses Bilibili-compatible XML (`<d p="time,mode,size,color,...">text</d>`).
  static List<DanmakuComment> parseBilibiliXml(String xmlContent) {
    if (xmlContent.trim().isEmpty) return const [];

    try {
      final document = XmlDocument.parse(xmlContent);
      final comments = <DanmakuComment>[];

      for (final element in document.findAllElements('d')) {
        final pAttr = element.getAttribute('p');
        if (pAttr == null || pAttr.isEmpty) continue;

        final parts = pAttr.split(',');
        if (parts.length < 4) continue;

        final timeSeconds = double.tryParse(parts[0].trim());
        if (timeSeconds == null || timeSeconds.isNaN || timeSeconds < 0) {
          continue;
        }

        final rawText = element.innerText.replaceAll(RegExp(r'[\r\n]+'), ' ').trim();
        if (rawText.isEmpty) continue;

        final modeCode = int.tryParse(parts[1].trim()) ?? 1;
        final DanmakuMode mode;
        switch (modeCode) {
          case 4:
            mode = DanmakuMode.bottom;
            break;
          case 5:
            mode = DanmakuMode.top;
            break;
          default:
            mode = DanmakuMode.scroll;
            break;
        }

        final colorInt = int.tryParse(parts[3].trim());
        final Color color = colorInt != null
            ? Color(0xFF000000 | (colorInt & 0x00FFFFFF))
            : Colors.white;

        comments.add(
          DanmakuComment(
            timeSeconds: timeSeconds,
            mode: mode,
            color: color,
            text: rawText,
          ),
        );
      }

      comments.sort((a, b) => a.timeSeconds.compareTo(b.timeSeconds));
      return comments;
    } catch (_) {
      return const [];
    }
  }

  /// Loads and parses a local Bilibili XML file.
  static Future<DanmakuLoadResult> loadLocalXml(String filePath) async {
    try {
      final file = File(filePath);
      if (!await file.exists()) {
        return const DanmakuLoadResult(
          matched: false,
          sourceLabel: '本地 XML',
        );
      }

      final bytes = await file.readAsBytes();
      final content = _decodeXmlBytes(bytes);
      final comments = parseBilibiliXml(content);
      final fileName = file.uri.pathSegments.isNotEmpty
          ? file.uri.pathSegments.last
          : filePath;

      return DanmakuLoadResult(
        matched: comments.isNotEmpty,
        sourceLabel: '本地 XML',
        matchedTitle: fileName,
        comments: comments,
      );
    } catch (_) {
      return const DanmakuLoadResult(
        matched: false,
        sourceLabel: '本地 XML',
      );
    }
  }

  /// Attempts lightweight auto-matching against Bilibili public search/bangumi APIs.
  /// Always falls back gracefully to an empty [DanmakuLoadResult] without throwing.
  static Future<DanmakuLoadResult> autoMatchBilibili({
    required String title,
    int? seasonNumber,
    int? episodeNumber,
  }) async {
    final cleanedTitle = title.trim();
    if (cleanedTitle.isEmpty) {
      return const DanmakuLoadResult(
        matched: false,
        sourceLabel: 'Bilibili',
      );
    }

    final client = http.Client();
    try {
      final query = (seasonNumber != null && seasonNumber > 1)
          ? '$cleanedTitle 第$seasonNumber季'
          : cleanedTitle;

      // 1) Try Bangumi search first.
      final bangumiResult = await _tryMatchBangumi(
        client: client,
        query: query,
        episodeNumber: episodeNumber,
      );
      if (bangumiResult != null && bangumiResult.matched) {
        return bangumiResult;
      }

      // 2) Fallback to regular video search if bangumi did not match.
      final videoResult = await _tryMatchVideo(
        client: client,
        query: cleanedTitle,
        episodeNumber: episodeNumber,
      );
      if (videoResult != null && videoResult.matched) {
        return videoResult;
      }

      return const DanmakuLoadResult(
        matched: false,
        sourceLabel: 'Bilibili',
      );
    } catch (_) {
      return const DanmakuLoadResult(
        matched: false,
        sourceLabel: 'Bilibili',
      );
    } finally {
      client.close();
    }
  }

  static Future<DanmakuLoadResult?> _tryMatchBangumi({
    required http.Client client,
    required String query,
    int? episodeNumber,
  }) async {
    final searchUri = Uri.https(
      'api.bilibili.com',
      '/x/web-interface/search/type',
      {
        'search_type': 'media_bangumi',
        'keyword': query,
      },
    );

    final searchRes = await client
        .get(searchUri, headers: _bilibiliHeaders)
        .timeout(const Duration(seconds: 6));
    if (searchRes.statusCode != 200) return null;

    final searchJson = jsonDecode(searchRes.body) as Map<String, dynamic>?;
    final data = searchJson?['data'] as Map<String, dynamic>?;
    final results = data?['result'] as List<dynamic>?;
    if (results == null || results.isEmpty) return null;

    final first = results.first as Map<String, dynamic>;
    final seasonId = first['season_id']?.toString();
    final matchedTitle = _stripHtmlTags(first['title']?.toString() ?? query);
    if (seasonId == null || seasonId.isEmpty) return null;

    final seasonUri = Uri.https(
      'api.bilibili.com',
      '/pgc/view/web/season',
      {'season_id': seasonId},
    );
    final seasonRes = await client
        .get(seasonUri, headers: _bilibiliHeaders)
        .timeout(const Duration(seconds: 6));
    if (seasonRes.statusCode != 200) return null;

    final seasonJson = jsonDecode(seasonRes.body) as Map<String, dynamic>?;
    final seasonData = seasonJson?['result'] as Map<String, dynamic>?;
    final episodes = seasonData?['episodes'] as List<dynamic>?;
    if (episodes == null || episodes.isEmpty) return null;

    final targetIndex =
        ((episodeNumber ?? 1) - 1).clamp(0, episodes.length - 1);
    final ep = episodes[targetIndex] as Map<String, dynamic>;
    final cid = ep['cid']?.toString();
    if (cid == null || cid.isEmpty) return null;

    final comments = await _fetchCidXml(client, cid);
    if (comments.isEmpty) return null;

    return DanmakuLoadResult(
      matched: true,
      sourceLabel: 'Bilibili 番剧',
      matchedTitle: matchedTitle,
      comments: comments,
    );
  }

  static Future<DanmakuLoadResult?> _tryMatchVideo({
    required http.Client client,
    required String query,
    int? episodeNumber,
  }) async {
    final searchUri = Uri.https(
      'api.bilibili.com',
      '/x/web-interface/search/type',
      {
        'search_type': 'video',
        'keyword': query,
      },
    );

    final searchRes = await client
        .get(searchUri, headers: _bilibiliHeaders)
        .timeout(const Duration(seconds: 6));
    if (searchRes.statusCode != 200) return null;

    final searchJson = jsonDecode(searchRes.body) as Map<String, dynamic>?;
    final data = searchJson?['data'] as Map<String, dynamic>?;
    final results = data?['result'] as List<dynamic>?;
    if (results == null || results.isEmpty) return null;

    final first = results.first as Map<String, dynamic>;
    final bvid = first['bvid']?.toString();
    final matchedTitle = _stripHtmlTags(first['title']?.toString() ?? query);
    if (bvid == null || bvid.isEmpty) return null;

    final pageListUri = Uri.https(
      'api.bilibili.com',
      '/x/player/pagelist',
      {'bvid': bvid},
    );
    final pageRes = await client
        .get(pageListUri, headers: _bilibiliHeaders)
        .timeout(const Duration(seconds: 6));
    if (pageRes.statusCode != 200) return null;

    final pageJson = jsonDecode(pageRes.body) as Map<String, dynamic>?;
    final pages = pageJson?['data'] as List<dynamic>?;
    if (pages == null || pages.isEmpty) return null;

    final targetIndex = ((episodeNumber ?? 1) - 1).clamp(0, pages.length - 1);
    final page = pages[targetIndex] as Map<String, dynamic>;
    final cid = page['cid']?.toString();
    if (cid == null || cid.isEmpty) return null;

    final comments = await _fetchCidXml(client, cid);
    if (comments.isEmpty) return null;

    return DanmakuLoadResult(
      matched: true,
      sourceLabel: 'Bilibili 视频',
      matchedTitle: matchedTitle,
      comments: comments,
    );
  }

  static Future<List<DanmakuComment>> _fetchCidXml(
    http.Client client,
    String cid,
  ) async {
    final xmlUri = Uri.parse('https://comment.bilibili.com/$cid.xml');
    final res = await client
        .get(xmlUri, headers: _bilibiliHeaders)
        .timeout(const Duration(seconds: 8));
    if (res.statusCode != 200 || res.bodyBytes.isEmpty) return const [];

    final xmlContent = _decodeXmlBytes(res.bodyBytes);
    return parseBilibiliXml(xmlContent);
  }

  static String _decodeXmlBytes(List<int> bytes) {
    // Try direct UTF-8 first.
    try {
      final text = utf8.decode(bytes);
      if (text.contains('<i') || text.contains('<d ')) {
        return text;
      }
    } catch (_) {
      // May be raw deflate or zlib compressed.
    }

    // Try raw deflate (Bilibili comment.bilibili.com frequently returns raw deflate).
    try {
      final inflated = ZLibDecoder(raw: true).convert(bytes);
      return utf8.decode(inflated, allowMalformed: true);
    } catch (_) {}

    // Try standard zlib/gzip.
    try {
      final inflated = ZLibDecoder().convert(bytes);
      return utf8.decode(inflated, allowMalformed: true);
    } catch (_) {}

    return utf8.decode(bytes, allowMalformed: true);
  }

  static String _stripHtmlTags(String input) {
    return input.replaceAll(RegExp(r'<[^>]*>'), '').trim();
  }

  /// Generates sample danmaku comments starting near [baseSeconds] for instant testing.
  static List<DanmakuComment> generatePreviewComments(double baseSeconds) {
    final start = baseSeconds < 0 ? 0.0 : baseSeconds;
    const samples = <(double, DanmakuMode, Color, String)>[
      (0.3, DanmakuMode.top, Color(0xFF52B54B), 'Embyv 弹幕引擎已就绪 · 同屏 GPU 渲染'),
      (0.7, DanmakuMode.scroll, Colors.white, '前方高能预警！'),
      (1.2, DanmakuMode.scroll, Color(0xFFFFE066), '这画质太清晰了，硬解稳稳的'),
      (1.8, DanmakuMode.scroll, Colors.white, '233333333333'),
      (2.4, DanmakuMode.scroll, Color(0xFF66D9EF), '打卡签到，暗黑影院模式真舒服'),
      (3.0, DanmakuMode.bottom, Color(0xFFF5B82E), '按 D 键可快速开关弹幕 · 长按右方向键倍速播放'),
      (3.6, DanmakuMode.scroll, Colors.white, '这个转场绝了'),
      (4.1, DanmakuMode.scroll, Color(0xFFFF8FAB), '名场面即将到来'),
      (4.8, DanmakuMode.scroll, Colors.white, 'BGM 一响起鸡皮疙瘩起来了'),
      (5.5, DanmakuMode.scroll, Color(0xFF8CE99A), '帧率丝滑，完全不卡顿'),
      (6.2, DanmakuMode.top, Color(0xFF74C0FC), '高能名场面护体'),
      (7.0, DanmakuMode.scroll, Colors.white, '这段我能再看十遍'),
      (7.8, DanmakuMode.scroll, Color(0xFFFFD43B), '细节拉满，注意左上角'),
      (8.6, DanmakuMode.scroll, Colors.white, '好好好，直接封神'),
      (9.4, DanmakuMode.scroll, Color(0xFFB197FC), '配乐和镜头语言绝配'),
      (10.2, DanmakuMode.scroll, Colors.white, '弹幕护体弹幕护体'),
      (11.1, DanmakuMode.bottom, Colors.white, '支持导入本地 Bilibili XML 弹幕文件'),
      (12.0, DanmakuMode.scroll, Color(0xFF63E6BE), '下次一定（不是）'),
      (13.0, DanmakuMode.scroll, Colors.white, '这也太帅了吧！'),
      (14.2, DanmakuMode.scroll, Color(0xFFFFA8A8), '完结撒花？（还在看呢）'),
      (15.5, DanmakuMode.scroll, Colors.white, '三连支持一下'),
      (17.0, DanmakuMode.scroll, Color(0xFFFFE066), '这一段建议 0.75x 逐帧欣赏'),
    ];

    return samples
        .map(
          (s) => DanmakuComment(
            timeSeconds: start + s.$1,
            mode: s.$2,
            color: s.$3,
            text: s.$4,
          ),
        )
        .toList();
  }
}
