import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import 'login_page.dart';

class SettingsPage extends StatelessWidget {
  final AppState appState;

  const SettingsPage({
    super.key,
    required this.appState,
  });

  Future<void> _addServer(BuildContext context) async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => LoginPage(
          appState: appState,
          isModal: true,
        ),
      ),
    );
  }

  Future<void> _confirmRemoveServer(
    BuildContext context,
    EmbyServerAccount server,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: EmbyvTheme.bgElevated,
        title: const Text('移除服务器'),
        content: Text(
          '确定要移除「${server.displayName}」(${server.username}) 吗？',
          style: const TextStyle(color: EmbyvTheme.textSecondary),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: EmbyvTheme.accentDanger,
              foregroundColor: Colors.white,
            ),
            child: const Text('移除'),
          ),
        ],
      ),
    );

    if (confirmed == true) {
      await appState.removeServer(server.id);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isWide = MediaQuery.sizeOf(context).width >= 760;
    final horizontalPad = isWide ? 28.0 : 16.0;

    return Scaffold(
      backgroundColor: EmbyvTheme.bgCanvas,
      appBar: AppBar(
        titleSpacing: horizontalPad,
        title: const Text(
          '设置',
          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 20),
        ),
      ),
      body: ListenableBuilder(
        listenable: appState,
        builder: (context, _) {
          final servers = appState.servers;
          final activeId = appState.activeServer?.id;
          final settings = appState.playerSettings;

          return Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 880),
              child: ListView(
                padding: EdgeInsets.fromLTRB(
                  horizontalPad,
                  8,
                  horizontalPad,
                  36,
                ),
                children: [
                  // Server Accounts
                  _SettingsCard(
                    title: 'Emby 服务器账号',
                    subtitle: '支持多服务器快速切换',
                    trailing: FilledButton.tonalIcon(
                      onPressed: () => _addServer(context),
                      style: FilledButton.styleFrom(
                        backgroundColor: EmbyvTheme.accentEmby.withAlpha(42),
                        foregroundColor: EmbyvTheme.textPrimary,
                      ),
                      icon: const Icon(Icons.add_rounded, size: 18),
                      label: const Text('添加服务器'),
                    ),
                    child: Column(
                      children: [
                        for (final server in servers)
                          Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            decoration: BoxDecoration(
                              color: server.id == activeId
                                  ? EmbyvTheme.accentEmby.withAlpha(24)
                                  : EmbyvTheme.bgElevated,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: server.id == activeId
                                    ? EmbyvTheme.accentEmby.withAlpha(170)
                                    : EmbyvTheme.borderSubtle,
                              ),
                            ),
                            child: ListTile(
                              onTap: server.id == activeId
                                  ? null
                                  : () => appState.switchServer(server.id),
                              leading: CircleAvatar(
                                backgroundColor: server.id == activeId
                                    ? EmbyvTheme.accentEmby
                                    : EmbyvTheme.bgControl,
                                child: Icon(
                                  server.id == activeId
                                      ? Icons.check_rounded
                                      : Icons.dns_outlined,
                                  color: Colors.white,
                                  size: 20,
                                ),
                              ),
                              title: Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      server.displayName,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        color: EmbyvTheme.textPrimary,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  if (server.id == activeId) ...[
                                    const SizedBox(width: 8),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 7,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: EmbyvTheme.accentEmby,
                                        borderRadius: BorderRadius.circular(999),
                                      ),
                                      child: const Text(
                                        '当前使用',
                                        style: TextStyle(
                                          color: Colors.white,
                                          fontSize: 10.5,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                              subtitle: Text(
                                '${server.username} · ${server.serverUrl}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: EmbyvTheme.textSecondary,
                                  fontSize: 12.5,
                                ),
                              ),
                              trailing: IconButton(
                                tooltip: '移除服务器',
                                icon: const Icon(
                                  Icons.delete_outline_rounded,
                                  color: EmbyvTheme.textSecondary,
                                ),
                                onPressed: () =>
                                    _confirmRemoveServer(context, server),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 18),

                  // Playback & Decoding Settings
                  _SettingsCard(
                    title: '播放与硬件解码',
                    subtitle: '基于 libmpv (media_kit) 引擎',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const _FieldLabel(
                          title: '硬件解码模式 (hwdec)',
                          description: 'Windows 推荐 auto-safe 或 d3d11va',
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          children: [
                            _OptionChip(
                              label: 'auto-safe (推荐)',
                              selected: settings.hwdec == 'auto-safe',
                              onTap: () => appState.updatePlayerSettings(
                                settings.copyWith(hwdec: 'auto-safe'),
                              ),
                            ),
                            _OptionChip(
                              label: 'd3d11va',
                              selected: settings.hwdec == 'd3d11va',
                              onTap: () => appState.updatePlayerSettings(
                                settings.copyWith(hwdec: 'd3d11va'),
                              ),
                            ),
                            _OptionChip(
                              label: 'no (软解)',
                              selected: settings.hwdec == 'no',
                              onTap: () => appState.updatePlayerSettings(
                                settings.copyWith(hwdec: 'no'),
                              ),
                            ),
                          ],
                        ),
                        const Divider(height: 28),
                        const _FieldLabel(
                          title: '快进 / 快退步长',
                          description: '方向键或双击屏幕时的单次跳转时长',
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          children: [5, 10, 15, 30]
                              .map(
                                (sec) => _OptionChip(
                                  label: '$sec 秒',
                                  selected: settings.seekStepSeconds == sec,
                                  onTap: () => appState.updatePlayerSettings(
                                    settings.copyWith(seekStepSeconds: sec),
                                  ),
                                ),
                              )
                              .toList(),
                        ),
                        const Divider(height: 28),
                        const _FieldLabel(
                          title: '长按倍速播放',
                          description: '播放器中长按画面或按住快捷键时的临时倍速',
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          children: [2.0, 2.5, 3.0]
                              .map(
                                (speed) => _OptionChip(
                                  label: '${speed.toStringAsFixed(1)}x',
                                  selected: (settings.longPressSpeed - speed)
                                          .abs() <
                                      0.05,
                                  onTap: () => appState.updatePlayerSettings(
                                    settings.copyWith(longPressSpeed: speed),
                                  ),
                                ),
                              )
                              .toList(),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 18),

                  // Danmaku Defaults
                  _SettingsCard(
                    title: '弹幕默认设置',
                    subtitle: '播放器启动时应用的默认弹幕样式',
                    child: Column(
                      children: [
                        SwitchListTile(
                          value: settings.danmakuEnabled,
                          onChanged: (v) => appState.updatePlayerSettings(
                            settings.copyWith(danmakuEnabled: v),
                          ),
                          contentPadding: EdgeInsets.zero,
                          activeTrackColor: EmbyvTheme.accentEmby,
                          title: const Text(
                            '默认开启弹幕',
                            style: TextStyle(
                              color: EmbyvTheme.textPrimary,
                              fontSize: 14.5,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                          subtitle: const Text(
                            '加载本地 XML 或在线弹幕时自动显示',
                            style: TextStyle(
                              color: EmbyvTheme.textMuted,
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                        const SizedBox(height: 6),
                        _SliderRow(
                          label: '不透明度',
                          valueLabel:
                              '${(settings.danmakuOpacity * 100).round()}%',
                          value: settings.danmakuOpacity.clamp(0.2, 1.0),
                          min: 0.2,
                          max: 1.0,
                          divisions: 16,
                          onChanged: (v) => appState.updatePlayerSettings(
                            settings.copyWith(danmakuOpacity: v),
                          ),
                        ),
                        _SliderRow(
                          label: '字体大小',
                          valueLabel: '${settings.danmakuFontSize.round()} px',
                          value: settings.danmakuFontSize.clamp(14.0, 36.0),
                          min: 14,
                          max: 36,
                          divisions: 22,
                          onChanged: (v) => appState.updatePlayerSettings(
                            settings.copyWith(danmakuFontSize: v),
                          ),
                        ),
                        _SliderRow(
                          label: '滚动速度',
                          valueLabel:
                              '${settings.danmakuSpeed.toStringAsFixed(1)}x',
                          value: settings.danmakuSpeed.clamp(0.5, 2.0),
                          min: 0.5,
                          max: 2.0,
                          divisions: 15,
                          onChanged: (v) => appState.updatePlayerSettings(
                            settings.copyWith(danmakuSpeed: v),
                          ),
                        ),
                        _SliderRow(
                          label: '显示区域',
                          valueLabel:
                              '${(settings.danmakuArea * 100).round()}%',
                          value: settings.danmakuArea.clamp(0.25, 1.0),
                          min: 0.25,
                          max: 1.0,
                          divisions: 15,
                          onChanged: (v) => appState.updatePlayerSettings(
                            settings.copyWith(danmakuArea: v),
                          ),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 18),

                  // About
                  const _SettingsCard(
                    title: '关于 Embyv',
                    child: Row(
                      children: [
                        Icon(
                          Icons.play_circle_filled_rounded,
                          color: EmbyvTheme.accentEmby,
                          size: 28,
                        ),
                        SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Embyv Flutter v0.4.0',
                                style: TextStyle(
                                  color: EmbyvTheme.textPrimary,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              SizedBox(height: 2),
                              Text(
                                '深色跨平台 Emby + libmpv 媒体客户端',
                                style: TextStyle(
                                  color: EmbyvTheme.textMuted,
                                  fontSize: 12.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _SettingsCard extends StatelessWidget {
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final Widget child;

  const _SettingsCard({
    required this.title,
    this.subtitle,
    this.trailing,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: EmbyvTheme.bgSurface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: EmbyvTheme.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        color: EmbyvTheme.textPrimary,
                        fontSize: 16.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (subtitle != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        subtitle!,
                        style: const TextStyle(
                          color: EmbyvTheme.textMuted,
                          fontSize: 12.5,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (trailing != null) trailing!,
            ],
          ),
          const SizedBox(height: 16),
          child,
        ],
      ),
    );
  }
}

class _FieldLabel extends StatelessWidget {
  final String title;
  final String description;

  const _FieldLabel({
    required this.title,
    required this.description,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(
            color: EmbyvTheme.textPrimary,
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          description,
          style: const TextStyle(
            color: EmbyvTheme.textMuted,
            fontSize: 12,
          ),
        ),
      ],
    );
  }
}

class _OptionChip extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _OptionChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      showCheckmark: false,
      backgroundColor: EmbyvTheme.bgElevated,
      selectedColor: EmbyvTheme.accentEmby.withAlpha(48),
      side: BorderSide(
        color: selected ? EmbyvTheme.accentEmby : EmbyvTheme.borderSubtle,
      ),
      labelStyle: TextStyle(
        color: selected ? EmbyvTheme.textPrimary : EmbyvTheme.textSecondary,
        fontSize: 13,
        fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
      ),
      onSelected: (_) => onTap(),
    );
  }
}

class _SliderRow extends StatelessWidget {
  final String label;
  final String valueLabel;
  final double value;
  final double min;
  final double max;
  final int divisions;
  final ValueChanged<double> onChanged;

  const _SliderRow({
    required this.label,
    required this.valueLabel,
    required this.value,
    required this.min,
    required this.max,
    required this.divisions,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          SizedBox(
            width: 84,
            child: Text(
              label,
              style: const TextStyle(
                color: EmbyvTheme.textSecondary,
                fontSize: 13.5,
              ),
            ),
          ),
          Expanded(
            child: SliderTheme(
              data: SliderTheme.of(context).copyWith(
                activeTrackColor: EmbyvTheme.accentEmby,
                inactiveTrackColor: EmbyvTheme.bgControl,
                thumbColor: EmbyvTheme.textPrimary,
                overlayColor: EmbyvTheme.accentEmby.withAlpha(40),
              ),
              child: Slider(
                value: value,
                min: min,
                max: max,
                divisions: divisions,
                onChanged: onChanged,
              ),
            ),
          ),
          SizedBox(
            width: 56,
            child: Text(
              valueLabel,
              textAlign: TextAlign.right,
              style: const TextStyle(
                color: EmbyvTheme.textPrimary,
                fontSize: 13,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
