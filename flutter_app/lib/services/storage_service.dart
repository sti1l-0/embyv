import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/emby_models.dart';

class StorageService {
  static const String _serversKey = 'embyv_servers_v1';
  static const String _activeServerKey = 'embyv_active_server_v1';
  static const String _playerSettingsKey = 'embyv_player_settings_v1';

  static const String _legacyDesktopServersPath =
      r'C:\Users\17374\scoop\apps\embyv\current\data\servers.json';

  Future<List<EmbyServerAccount>> loadServers() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_serversKey);
    if (raw == null || raw.isEmpty) {
      return [];
    }
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! List) return [];
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(EmbyServerAccount.fromJson)
          .where((s) => s.id.isNotEmpty && s.serverUrl.isNotEmpty)
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> saveServers(List<EmbyServerAccount> servers) async {
    final prefs = await SharedPreferences.getInstance();
    final encoded = jsonEncode(servers.map((s) => s.toJson()).toList());
    await prefs.setString(_serversKey, encoded);
  }

  Future<String?> loadActiveServerId() async {
    final prefs = await SharedPreferences.getInstance();
    final id = prefs.getString(_activeServerKey);
    if (id == null || id.isEmpty) return null;
    return id;
  }

  Future<void> saveActiveServerId(String? serverId) async {
    final prefs = await SharedPreferences.getInstance();
    if (serverId == null || serverId.isEmpty) {
      await prefs.remove(_activeServerKey);
    } else {
      await prefs.setString(_activeServerKey, serverId);
    }
  }

  Future<PlayerSettingsModel> loadPlayerSettings() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_playerSettingsKey);
    if (raw == null || raw.isEmpty) {
      return const PlayerSettingsModel();
    }
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        return PlayerSettingsModel.fromJson(decoded);
      }
      return const PlayerSettingsModel();
    } catch (_) {
      return const PlayerSettingsModel();
    }
  }

  Future<void> savePlayerSettings(PlayerSettingsModel settings) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_playerSettingsKey, jsonEncode(settings.toJson()));
  }

  Future<EmbyServerAccount?> tryImportLegacyDesktopServer() async {
    if (kIsWeb) return null;
    try {
      if (!Platform.isWindows) return null;

      File file = File(_legacyDesktopServersPath);
      if (!await file.exists()) {
        final userProfile = Platform.environment['USERPROFILE'];
        if (userProfile != null && userProfile.isNotEmpty) {
          final fallback = File(
            '$userProfile\\scoop\\apps\\embyv\\current\\data\\servers.json',
          );
          if (await fallback.exists()) {
            file = fallback;
          } else {
            return null;
          }
        } else {
          return null;
        }
      }

      final content = await file.readAsString();
      final decoded = jsonDecode(content);
      if (decoded is! Map<String, dynamic>) return null;

      final serversRaw = decoded['servers'];
      if (serversRaw is! List || serversRaw.isEmpty) return null;

      final activeId = decoded['activeServerId']?.toString();
      Map<String, dynamic>? selected;

      if (activeId != null && activeId.isNotEmpty) {
        for (final entry in serversRaw) {
          if (entry is Map<String, dynamic> &&
              entry['id']?.toString() == activeId) {
            selected = entry;
            break;
          }
        }
      }

      if (selected == null) {
        for (final entry in serversRaw) {
          if (entry is Map<String, dynamic>) {
            selected = entry;
            break;
          }
        }
      }
      if (selected == null) return null;

      final rawUrl = selected['serverUrl']?.toString().trim() ?? '';
      final userId = selected['userId']?.toString().trim() ?? '';
      final accessToken = selected['accessToken']?.toString().trim() ?? '';
      if (rawUrl.isEmpty || userId.isEmpty || accessToken.isEmpty) {
        return null;
      }

      var normalizedUrl = rawUrl.replaceAll(RegExp(r'/+$'), '');
      String apiPrefix = selected['apiPrefix']?.toString() ?? '';

      if (normalizedUrl.toLowerCase().endsWith('/emby')) {
        normalizedUrl = normalizedUrl.substring(0, normalizedUrl.length - 5);
        apiPrefix = '/emby';
      } else if (apiPrefix.isEmpty &&
          selected['protocol']?.toString().toLowerCase() == 'emby') {
        apiPrefix = '/emby';
      }

      final id = selected['id']?.toString().trim().isNotEmpty == true
          ? selected['id'].toString().trim()
          : '${normalizedUrl}_$userId';

      final displayName =
          selected['displayName']?.toString().trim().isNotEmpty == true
              ? selected['displayName'].toString().trim()
              : (Uri.tryParse(normalizedUrl)?.host ?? 'Emby Server');

      return EmbyServerAccount(
        id: id,
        displayName: displayName,
        serverUrl: normalizedUrl,
        apiPrefix: apiPrefix,
        username: selected['username']?.toString() ?? '',
        userId: userId,
        accessToken: accessToken,
        deviceId: selected['deviceId']?.toString().trim().isNotEmpty == true
            ? selected['deviceId'].toString().trim()
            : 'embyv-flutter',
        ignoreSsl: selected['ignoreSsl'] as bool? ?? true,
      );
    } catch (_) {
      return null;
    }
  }
}
