import 'package:flutter/foundation.dart';

import '../models/emby_models.dart';
import '../services/emby_api.dart';
import '../services/storage_service.dart';

class AppState extends ChangeNotifier {
  final StorageService _storage;

  List<EmbyServerAccount> _servers = [];
  String? _activeServerId;
  EmbyApi? _api;
  PlayerSettingsModel _playerSettings = const PlayerSettingsModel();
  bool _initialized = false;

  AppState({StorageService? storage}) : _storage = storage ?? StorageService();

  List<EmbyServerAccount> get servers => List.unmodifiable(_servers);

  EmbyServerAccount? get activeServer {
    if (_servers.isEmpty) return null;
    if (_activeServerId != null) {
      for (final s in _servers) {
        if (s.id == _activeServerId) return s;
      }
    }
    return _servers.first;
  }

  EmbyApi? get api => _api;

  PlayerSettingsModel get playerSettings => _playerSettings;

  bool get initialized => _initialized;

  Future<void> init() async {
    _playerSettings = await _storage.loadPlayerSettings();
    _servers = await _storage.loadServers();
    _activeServerId = await _storage.loadActiveServerId();

    if (_servers.isEmpty) {
      final legacy = await _storage.tryImportLegacyDesktopServer();
      if (legacy != null) {
        _servers = [legacy];
        _activeServerId = legacy.id;
        await _storage.saveServers(_servers);
        await _storage.saveActiveServerId(_activeServerId);
      }
    }

    final current = activeServer;
    _activeServerId = current?.id;
    _rebuildApi(current);
    _initialized = true;
    notifyListeners();
  }

  Future<void> loginAndSaveServer({
    required String host,
    String? displayName,
    required String username,
    String password = '',
    bool ignoreSsl = true,
  }) async {
    final account = await EmbyApi.authenticate(
      host: host,
      displayName: displayName,
      username: username,
      password: password,
      ignoreSsl: ignoreSsl,
    );

    final updated = List<EmbyServerAccount>.from(_servers);
    final existingIndex = updated.indexWhere(
      (s) =>
          s.id == account.id ||
          (s.baseApiUrl == account.baseApiUrl && s.userId == account.userId),
    );
    if (existingIndex >= 0) {
      updated[existingIndex] = account;
    } else {
      updated.add(account);
    }

    _servers = updated;
    _activeServerId = account.id;
    _rebuildApi(account);

    await _storage.saveServers(_servers);
    await _storage.saveActiveServerId(_activeServerId);
    notifyListeners();
  }

  Future<void> switchServer(String serverId) async {
    EmbyServerAccount? target;
    for (final s in _servers) {
      if (s.id == serverId) {
        target = s;
        break;
      }
    }
    if (target == null) return;

    _activeServerId = target.id;
    _rebuildApi(target);
    await _storage.saveActiveServerId(_activeServerId);
    notifyListeners();
  }

  Future<void> removeServer(String serverId) async {
    _servers = _servers.where((s) => s.id != serverId).toList();
    if (_activeServerId == serverId) {
      _activeServerId = _servers.isNotEmpty ? _servers.first.id : null;
      _rebuildApi(activeServer);
    }
    await _storage.saveServers(_servers);
    await _storage.saveActiveServerId(_activeServerId);
    notifyListeners();
  }

  Future<void> updatePlayerSettings(PlayerSettingsModel next) async {
    _playerSettings = next;
    await _storage.savePlayerSettings(next);
    notifyListeners();
  }

  void _rebuildApi(EmbyServerAccount? account) {
    _api?.dispose();
    _api = account != null ? EmbyApi(account) : null;
  }

  @override
  void dispose() {
    _api?.dispose();
    _api = null;
    super.dispose();
  }
}
