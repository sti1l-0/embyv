import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

import '../models/emby_models.dart';

class EmbyApi {
  static const String _clientName = 'Embyv';
  static const String _deviceName = 'Flutter';
  static const String _clientVersion = '0.4.0';
  static const Duration _defaultTimeout = Duration(seconds: 15);

  final EmbyServerAccount account;
  final http.Client _client;

  EmbyApi(this.account) : _client = _createClient(account.ignoreSsl);

  static http.Client _createClient(bool ignoreSsl) {
    if (kIsWeb) {
      return http.Client();
    }
    final ioHttp = HttpClient()
      ..connectionTimeout = const Duration(seconds: 12);
    if (ignoreSsl) {
      ioHttp.badCertificateCallback = (_, __, ___) => true;
    }
    return IOClient(ioHttp);
  }

  static String _buildAuthHeader({
    required String deviceId,
    String? token,
  }) {
    final buffer = StringBuffer(
      'MediaBrowser Client="$_clientName", Device="$_deviceName", '
      'DeviceId="$deviceId", Version="$_clientVersion"',
    );
    if (token != null && token.isNotEmpty) {
      buffer.write(', Token="$token"');
    }
    return buffer.toString();
  }

  static ({String serverUrl, String? explicitPrefix}) _normalizeHost(
    String rawHost,
  ) {
    var host = rawHost.trim();
    if (host.isEmpty) {
      throw const FormatException('服务器地址不能为空');
    }
    if (!host.startsWith('http://') && !host.startsWith('https://')) {
      host = 'http://$host';
    }
    host = host.replaceAll(RegExp(r'/+$'), '');

    String? explicitPrefix;
    if (host.toLowerCase().endsWith('/emby')) {
      host = host.substring(0, host.length - 5);
      explicitPrefix = '/emby';
    }

    final uri = Uri.tryParse(host);
    if (uri == null || !uri.hasAuthority || uri.host.isEmpty) {
      throw FormatException('无效的服务器地址: $rawHost');
    }
    return (serverUrl: host, explicitPrefix: explicitPrefix);
  }

  static String _generateDeviceId() {
    final rand = Random();
    final suffix = List.generate(
      8,
      (_) => rand.nextInt(16).toRadixString(16),
    ).join();
    return 'embyv-flutter-${DateTime.now().millisecondsSinceEpoch}-$suffix';
  }

  static Future<EmbyServerAccount> authenticate({
    required String host,
    String? displayName,
    required String username,
    String password = '',
    bool ignoreSsl = true,
  }) async {
    final normalized = _normalizeHost(host);
    final serverUrl = normalized.serverUrl;
    final client = _createClient(ignoreSsl);

    try {
      final candidatePrefixes = normalized.explicitPrefix != null
          ? [normalized.explicitPrefix!, '']
          : ['/emby', ''];

      String? resolvedPrefix;
      String? probedServerName;
      String? serverSystemId;
      Object? lastProbeError;

      for (final prefix in candidatePrefixes) {
        final probeUri = Uri.parse('$serverUrl$prefix/System/Info/Public');
        try {
          final resp = await client
              .get(probeUri, headers: {'Accept': 'application/json'})
              .timeout(const Duration(seconds: 10));
          if (resp.statusCode >= 200 && resp.statusCode < 300) {
            final body = jsonDecode(resp.body);
            if (body is Map<String, dynamic>) {
              resolvedPrefix = prefix;
              probedServerName = body['ServerName']?.toString();
              serverSystemId = body['Id']?.toString();
              break;
            }
          }
          lastProbeError = 'HTTP ${resp.statusCode}';
        } catch (e) {
          lastProbeError = e;
        }
      }

      if (resolvedPrefix == null) {
        throw Exception('无法连接到 Emby/Jellyfin 服务器 ($serverUrl): $lastProbeError');
      }

      final deviceId = _generateDeviceId();
      final authHeader = _buildAuthHeader(deviceId: deviceId);
      final authUri =
          Uri.parse('$serverUrl$resolvedPrefix/Users/AuthenticateByName');

      final authResp = await client
          .post(
            authUri,
            headers: {
              'Accept': 'application/json',
              'Content-Type': 'application/json',
              'X-Emby-Authorization': authHeader,
              'Authorization': authHeader,
            },
            body: jsonEncode({
              'Username': username.trim(),
              'Pw': password,
            }),
          )
          .timeout(_defaultTimeout);

      if (authResp.statusCode < 200 || authResp.statusCode >= 300) {
        throw Exception(
          '登录失败 (HTTP ${authResp.statusCode}): 用户名或密码错误',
        );
      }

      final decoded = jsonDecode(authResp.body);
      if (decoded is! Map<String, dynamic>) {
        throw Exception('服务器返回了无效的登录响应');
      }

      final accessToken = decoded['AccessToken']?.toString() ?? '';
      final userMap = decoded['User'] as Map<String, dynamic>? ?? const {};
      final userId = userMap['Id']?.toString() ?? '';
      final resolvedUsername =
          userMap['Name']?.toString().trim().isNotEmpty == true
              ? userMap['Name'].toString().trim()
              : username.trim();

      if (accessToken.isEmpty || userId.isEmpty) {
        throw Exception('服务器未返回有效的 AccessToken 或 UserId');
      }

      final resolvedName =
          displayName != null && displayName.trim().isNotEmpty
              ? displayName.trim()
              : (probedServerName != null && probedServerName.trim().isNotEmpty
                  ? probedServerName.trim()
                  : Uri.parse(serverUrl).host);

      final accountId = serverSystemId != null && serverSystemId.isNotEmpty
          ? '${serverSystemId}_$userId'
          : '${serverUrl}_$userId';

      return EmbyServerAccount(
        id: accountId,
        displayName: resolvedName,
        serverUrl: serverUrl,
        apiPrefix: resolvedPrefix,
        username: resolvedUsername,
        userId: userId,
        accessToken: accessToken,
        deviceId: deviceId,
        ignoreSsl: ignoreSsl,
      );
    } finally {
      client.close();
    }
  }

  Map<String, String> _authHeaders({bool jsonContent = false}) {
    final authValue = _buildAuthHeader(
      deviceId: account.deviceId,
      token: account.accessToken,
    );
    return {
      'Accept': 'application/json',
      'X-Emby-Authorization': authValue,
      'Authorization': authValue,
      'X-Emby-Token': account.accessToken,
      if (jsonContent) 'Content-Type': 'application/json',
    };
  }

  Uri _buildUri(String path, [Map<String, String>? queryParameters]) {
    final base = Uri.parse('${account.baseApiUrl}$path');
    if (queryParameters == null || queryParameters.isEmpty) {
      return base;
    }
    final merged = Map<String, String>.from(base.queryParameters)
      ..addAll(queryParameters);
    return base.replace(queryParameters: merged);
  }

  Future<dynamic> _getJson(
    String path, [
    Map<String, String>? queryParameters,
  ]) async {
    final uri = _buildUri(path, queryParameters);
    final resp = await _client
        .get(uri, headers: _authHeaders())
        .timeout(_defaultTimeout);
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw Exception('请求失败 $path (HTTP ${resp.statusCode})');
    }
    if (resp.body.isEmpty) return const <String, dynamic>{};
    return jsonDecode(resp.body);
  }

  Future<dynamic> _postJson(
    String path, {
    Map<String, String>? queryParameters,
    Map<String, dynamic>? body,
  }) async {
    final uri = _buildUri(path, queryParameters);
    final resp = await _client
        .post(
          uri,
          headers: _authHeaders(jsonContent: true),
          body: body != null ? jsonEncode(body) : null,
        )
        .timeout(_defaultTimeout);
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw Exception('请求失败 $path (HTTP ${resp.statusCode})');
    }
    if (resp.body.isEmpty) return const <String, dynamic>{};
    return jsonDecode(resp.body);
  }

  String primaryImageUrl(String itemId, {String? tag, int maxWidth = 400}) {
    final params = <String, String>{
      'maxWidth': '$maxWidth',
      'quality': '90',
      'api_key': account.accessToken,
      if (tag != null && tag.isNotEmpty) 'tag': tag,
    };
    return _buildUri('/Items/$itemId/Images/Primary', params).toString();
  }

  String backdropImageUrl(String itemId, {String? tag, int maxWidth = 1280}) {
    final params = <String, String>{
      'maxWidth': '$maxWidth',
      'quality': '85',
      'api_key': account.accessToken,
      if (tag != null && tag.isNotEmpty) 'tag': tag,
    };
    return _buildUri('/Items/$itemId/Images/Backdrop/0', params).toString();
  }

  Future<List<EmbyLibraryView>> getViews() async {
    final data = await _getJson('/Users/${account.userId}/Views');
    final rawList = data is Map<String, dynamic>
        ? (data['Items'] as List<dynamic>? ?? const [])
        : (data is List<dynamic> ? data : const []);
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(EmbyLibraryView.fromJson)
        .toList();
  }

  Future<List<EmbyItem>> getResumeItems({int limit = 20}) async {
    final data = await _getJson(
      '/Users/${account.userId}/Items/Resume',
      {
        'Limit': '$limit',
        'Recursive': 'true',
        'Fields':
            'PrimaryImageAspectRatio,BasicSyncInfo,Overview,Genres,ProductionYear,MediaSources',
        'ImageTypeLimit': '1',
        'EnableImageTypes': 'Primary,Backdrop,Thumb',
        'MediaTypes': 'Video',
      },
    );
    final rawList = data is Map<String, dynamic>
        ? (data['Items'] as List<dynamic>? ?? const [])
        : (data is List<dynamic> ? data : const []);
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(EmbyItem.fromJson)
        .toList();
  }

  Future<List<EmbyItem>> getLatestItems({
    String? parentId,
    int limit = 20,
  }) async {
    final params = <String, String>{
      'Limit': '$limit',
      'Fields':
          'PrimaryImageAspectRatio,BasicSyncInfo,Overview,Genres,ProductionYear',
      'ImageTypeLimit': '1',
      'EnableImageTypes': 'Primary,Backdrop,Thumb',
      if (parentId != null && parentId.isNotEmpty) 'ParentId': parentId,
    };
    final data = await _getJson('/Users/${account.userId}/Items/Latest', params);
    final rawList = data is List<dynamic>
        ? data
        : (data is Map<String, dynamic>
            ? (data['Items'] as List<dynamic>? ?? const [])
            : const []);
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(EmbyItem.fromJson)
        .toList();
  }

  Future<List<EmbyItem>> getItems({
    String? parentId,
    List<String>? includeItemTypes,
    String sortBy = 'DateCreated',
    String sortOrder = 'Descending',
    int startIndex = 0,
    int limit = 60,
    String? searchTerm,
  }) async {
    final params = <String, String>{
      'Recursive': 'true',
      'SortBy': sortBy,
      'SortOrder': sortOrder,
      'StartIndex': '$startIndex',
      'Limit': '$limit',
      'Fields':
          'PrimaryImageAspectRatio,BasicSyncInfo,Overview,Genres,ProductionYear,CommunityRating,OfficialRating,RunTimeTicks',
      'ImageTypeLimit': '1',
      'EnableImageTypes': 'Primary,Backdrop,Thumb',
      if (parentId != null && parentId.isNotEmpty) 'ParentId': parentId,
      if (includeItemTypes != null && includeItemTypes.isNotEmpty)
        'IncludeItemTypes': includeItemTypes.join(','),
      if (searchTerm != null && searchTerm.trim().isNotEmpty)
        'SearchTerm': searchTerm.trim(),
    };
    final data = await _getJson('/Users/${account.userId}/Items', params);
    final rawList = data is Map<String, dynamic>
        ? (data['Items'] as List<dynamic>? ?? const [])
        : (data is List<dynamic> ? data : const []);
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(EmbyItem.fromJson)
        .toList();
  }

  Future<EmbyItem> getItemDetail(String itemId) async {
    final data = await _getJson(
      '/Users/${account.userId}/Items/$itemId',
      {
        'Fields':
            'Overview,Genres,Chapters,MediaSources,Path,ProductionYear,CommunityRating,OfficialRating,RunTimeTicks',
      },
    );
    if (data is! Map<String, dynamic>) {
      throw Exception('无法解析影片详情');
    }
    return EmbyItem.fromJson(data);
  }

  Future<List<EmbyItem>> getSeasons(String seriesId) async {
    final data = await _getJson(
      '/Shows/$seriesId/Seasons',
      {
        'UserId': account.userId,
        'Fields': 'Overview,PrimaryImageAspectRatio',
      },
    );
    final rawList = data is Map<String, dynamic>
        ? (data['Items'] as List<dynamic>? ?? const [])
        : (data is List<dynamic> ? data : const []);
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(EmbyItem.fromJson)
        .toList();
  }

  Future<List<EmbyItem>> getEpisodes(String seriesId, {String? seasonId}) async {
    final data = await _getJson(
      '/Shows/$seriesId/Episodes',
      {
        'UserId': account.userId,
        'Fields':
            'Overview,Chapters,MediaSources,PrimaryImageAspectRatio,RunTimeTicks',
        if (seasonId != null && seasonId.isNotEmpty) 'SeasonId': seasonId,
      },
    );
    final rawList = data is Map<String, dynamic>
        ? (data['Items'] as List<dynamic>? ?? const [])
        : (data is List<dynamic> ? data : const []);
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(EmbyItem.fromJson)
        .toList();
  }

  String _resolveRelativeMediaUrl(String rawUrl) {
    final trimmed = rawUrl.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return _ensureApiKey(trimmed);
    }
    final normalizedPath = trimmed.startsWith('/') ? trimmed : '/$trimmed';
    final full = account.apiPrefix.isNotEmpty &&
            !normalizedPath
                .toLowerCase()
                .startsWith(account.apiPrefix.toLowerCase())
        ? '${account.baseApiUrl}$normalizedPath'
        : '${account.serverUrl}$normalizedPath';
    return _ensureApiKey(full);
  }

  String _ensureApiKey(String url) {
    final uri = Uri.tryParse(url);
    if (uri == null) return url;
    if (uri.queryParameters.containsKey('api_key') ||
        uri.queryParameters.containsKey('X-Emby-Token')) {
      return url;
    }
    final params = Map<String, String>.from(uri.queryParameters)
      ..['api_key'] = account.accessToken;
    return uri.replace(queryParameters: params).toString();
  }

  Future<ResolvedPlayback> getPlaybackInfo(EmbyItem item) async {
    final data = await _postJson(
      '/Items/${item.id}/PlaybackInfo',
      queryParameters: {
        'UserId': account.userId,
        'IsPlayback': 'true',
        'AutoOpenLiveStream': 'true',
      },
      body: {
        'UserId': account.userId,
        'EnableDirectPlay': true,
        'EnableDirectStream': true,
        'EnableTranscoding': false,
        'AllowVideoStreamCopy': true,
        'AllowAudioStreamCopy': true,
        'DeviceProfile': {
          'Name': 'Embyv Flutter',
          'MaxStreamingBitrate': 200000000,
          'DirectPlayProfiles': [
            {'Type': 'Video'},
            {'Type': 'Audio'},
          ],
          'SubtitleProfiles': [
            {'Format': 'srt', 'Method': 'External'},
            {'Format': 'ass', 'Method': 'External'},
            {'Format': 'ssa', 'Method': 'External'},
            {'Format': 'vtt', 'Method': 'External'},
            {'Format': 'sub', 'Method': 'External'},
          ],
        },
      },
    );

    final map = data is Map<String, dynamic> ? data : const <String, dynamic>{};
    final playSessionId = map['PlaySessionId']?.toString().isNotEmpty == true
        ? map['PlaySessionId'].toString()
        : 'embyv_${DateTime.now().millisecondsSinceEpoch}';

    final sourcesRaw = map['MediaSources'] as List<dynamic>? ?? const [];
    final mediaSources = sourcesRaw
        .whereType<Map<String, dynamic>>()
        .map(EmbyMediaSource.fromJson)
        .toList();

    final EmbyMediaSource ms;
    if (mediaSources.isNotEmpty) {
      ms = mediaSources.first;
    } else if (item.mediaSources.isNotEmpty) {
      ms = item.mediaSources.first;
    } else {
      ms = EmbyMediaSource(
        id: item.id,
        name: item.name,
        container: 'mkv',
      );
    }

    final String streamUrl;
    if (ms.directStreamUrl != null && ms.directStreamUrl!.trim().isNotEmpty) {
      streamUrl = _resolveRelativeMediaUrl(ms.directStreamUrl!);
    } else {
      final rawContainer = ms.container?.split(',').first.trim();
      final container =
          (rawContainer != null && rawContainer.isNotEmpty) ? rawContainer : 'mkv';
      streamUrl =
          '${account.baseApiUrl}/Videos/${item.id}/original.$container'
          '?Static=true'
          '&MediaSourceId=${Uri.encodeQueryComponent(ms.id)}'
          '&DeviceId=${Uri.encodeQueryComponent(account.deviceId)}'
          '&api_key=${Uri.encodeQueryComponent(account.accessToken)}';
    }

    final externalSubtitles = ms.mediaStreams
        .where((s) => s.type == 'Subtitle' && s.isExternal)
        .map((s) {
          final String subUrl;
          if (s.deliveryUrl != null && s.deliveryUrl!.trim().isNotEmpty) {
            subUrl = _resolveRelativeMediaUrl(s.deliveryUrl!);
          } else {
            final ext = (s.codec != null && s.codec!.isNotEmpty) ? s.codec! : 'srt';
            subUrl =
                '${account.baseApiUrl}/Videos/${item.id}/${ms.id}/Subtitles/${s.index}/Stream.$ext'
                '?api_key=${Uri.encodeQueryComponent(account.accessToken)}';
          }
          return EmbyMediaStream(
            index: s.index,
            type: s.type,
            codec: s.codec,
            language: s.language,
            displayTitle: s.displayTitle,
            title: s.title,
            isDefault: s.isDefault,
            isExternal: s.isExternal,
            deliveryUrl: subUrl,
            width: s.width,
            height: s.height,
            bitRate: s.bitRate,
          );
        })
        .toList();

    final authValue = _buildAuthHeader(
      deviceId: account.deviceId,
      token: account.accessToken,
    );
    final headers = <String, String>{
      'X-Emby-Authorization': authValue,
      'X-Emby-Token': account.accessToken,
    };

    return ResolvedPlayback(
      item: item,
      playSessionId: playSessionId,
      mediaSource: ms,
      streamUrl: streamUrl,
      headers: headers,
      externalSubtitles: externalSubtitles,
    );
  }

  Future<void> reportPlaying({
    required String itemId,
    required String mediaSourceId,
    required String playSessionId,
    required Duration position,
  }) async {
    await _postJson(
      '/Sessions/Playing',
      body: {
        'ItemId': itemId,
        'MediaSourceId': mediaSourceId,
        'PlaySessionId': playSessionId,
        'PositionTicks': position.inMicroseconds * 10,
        'CanSeek': true,
        'IsPaused': false,
        'IsMuted': false,
        'PlayMethod': 'DirectPlay',
      },
    );
  }

  Future<void> reportProgress({
    required String itemId,
    required String mediaSourceId,
    required String playSessionId,
    required Duration position,
    required bool isPaused,
    bool isMuted = false,
    int volumeLevel = 100,
    String eventName = 'TimeUpdate',
  }) async {
    await _postJson(
      '/Sessions/Playing/Progress',
      body: {
        'ItemId': itemId,
        'MediaSourceId': mediaSourceId,
        'PlaySessionId': playSessionId,
        'PositionTicks': position.inMicroseconds * 10,
        'CanSeek': true,
        'IsPaused': isPaused,
        'IsMuted': isMuted,
        'VolumeLevel': volumeLevel,
        'EventName': eventName,
        'PlayMethod': 'DirectPlay',
      },
    );
  }

  Future<void> reportStopped({
    required String itemId,
    required String mediaSourceId,
    required String playSessionId,
    required Duration position,
  }) async {
    await _postJson(
      '/Sessions/Playing/Stopped',
      body: {
        'ItemId': itemId,
        'MediaSourceId': mediaSourceId,
        'PlaySessionId': playSessionId,
        'PositionTicks': position.inMicroseconds * 10,
        'PlayMethod': 'DirectPlay',
      },
    );
  }

  void dispose() {
    _client.close();
  }
}
