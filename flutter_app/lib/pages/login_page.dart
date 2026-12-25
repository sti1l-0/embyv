import 'package:flutter/material.dart';

import '../state/app_state.dart';
import '../theme/app_theme.dart';

class LoginPage extends StatefulWidget {
  final AppState appState;
  final bool isModal;

  const LoginPage({
    super.key,
    required this.appState,
    this.isModal = false,
  });

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _formKey = GlobalKey<FormState>();
  final _hostController = TextEditingController();
  final _displayNameController = TextEditingController();
  final _usernameController = TextEditingController();
  final _passwordController = TextEditingController();

  bool _ignoreSsl = true;
  bool _obscurePassword = true;
  bool _submitting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _hostController.dispose();
    _displayNameController.dispose();
    _usernameController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    if (!(_formKey.currentState?.validate() ?? false)) return;

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });

    try {
      final rawHost = _hostController.text.trim();
      final host = rawHost.startsWith('http://') || rawHost.startsWith('https://')
          ? rawHost
          : 'http://$rawHost';
      final displayName = _displayNameController.text.trim();

      await widget.appState.loginAndSaveServer(
        host: host,
        displayName: displayName.isEmpty ? null : displayName,
        username: _usernameController.text.trim(),
        password: _passwordController.text,
        ignoreSsl: _ignoreSsl,
      );

      if (!mounted) return;
      if (widget.isModal && Navigator.of(context).canPop()) {
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _errorMessage = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: EmbyvTheme.bgCanvas,
      appBar: widget.isModal
          ? AppBar(
              title: const Text('添加 Emby 服务器'),
            )
          : null,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Container(
                padding: const EdgeInsets.all(28),
                decoration: BoxDecoration(
                  color: EmbyvTheme.bgSurface,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: EmbyvTheme.borderSubtle),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withAlpha(110),
                      blurRadius: 32,
                      offset: const Offset(0, 14),
                    ),
                  ],
                ),
                child: Form(
                  key: _formKey,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 44,
                            height: 44,
                            decoration: BoxDecoration(
                              color: EmbyvTheme.accentEmby.withAlpha(32),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: EmbyvTheme.accentEmby.withAlpha(120),
                              ),
                            ),
                            child: const Icon(
                              Icons.play_circle_filled_rounded,
                              color: EmbyvTheme.accentEmby,
                              size: 26,
                            ),
                          ),
                          const SizedBox(width: 14),
                          const Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Embyv',
                                  style: TextStyle(
                                    color: EmbyvTheme.textPrimary,
                                    fontSize: 22,
                                    fontWeight: FontWeight.w700,
                                    letterSpacing: 0.3,
                                  ),
                                ),
                                SizedBox(height: 2),
                                Text(
                                  '连接你的 Emby / Jellyfin 媒体服务器',
                                  style: TextStyle(
                                    color: EmbyvTheme.textSecondary,
                                    fontSize: 13,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 24),
                      if (_errorMessage != null) ...[
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: EmbyvTheme.accentDanger.withAlpha(28),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: EmbyvTheme.accentDanger.withAlpha(120),
                            ),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Icon(
                                Icons.error_outline_rounded,
                                color: EmbyvTheme.accentDanger,
                                size: 18,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  _errorMessage!,
                                  style: const TextStyle(
                                    color: EmbyvTheme.textPrimary,
                                    fontSize: 13,
                                    height: 1.35,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 18),
                      ],
                      TextFormField(
                        controller: _hostController,
                        enabled: !_submitting,
                        keyboardType: TextInputType.url,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: '服务器地址',
                          hintText: 'http://172.23.216.220:8096',
                          prefixIcon: Icon(Icons.dns_outlined),
                        ),
                        validator: (value) {
                          final trimmed = value?.trim() ?? '';
                          if (trimmed.isEmpty) {
                            return '请输入服务器地址';
                          }
                          final normalized = trimmed.startsWith('http://') ||
                                  trimmed.startsWith('https://')
                              ? trimmed
                              : 'http://$trimmed';
                          final uri = Uri.tryParse(normalized);
                          if (uri == null || uri.host.isEmpty) {
                            return '服务器地址格式无效';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 14),
                      TextFormField(
                        controller: _displayNameController,
                        enabled: !_submitting,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: '显示名称（可选）',
                          hintText: '家庭影音库',
                          prefixIcon: Icon(Icons.label_outline_rounded),
                        ),
                      ),
                      const SizedBox(height: 14),
                      TextFormField(
                        controller: _usernameController,
                        enabled: !_submitting,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: '用户名',
                          hintText: '输入账号',
                          prefixIcon: Icon(Icons.person_outline_rounded),
                        ),
                        validator: (value) {
                          if ((value?.trim() ?? '').isEmpty) {
                            return '请输入用户名';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 14),
                      TextFormField(
                        controller: _passwordController,
                        enabled: !_submitting,
                        obscureText: _obscurePassword,
                        textInputAction: TextInputAction.done,
                        onFieldSubmitted: (_) => _submit(),
                        decoration: InputDecoration(
                          labelText: '密码',
                          hintText: '无密码可留空',
                          prefixIcon: const Icon(Icons.lock_outline_rounded),
                          suffixIcon: IconButton(
                            tooltip: _obscurePassword ? '显示密码' : '隐藏密码',
                            icon: Icon(
                              _obscurePassword
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                            ),
                            onPressed: () {
                              setState(() {
                                _obscurePassword = !_obscurePassword;
                              });
                            },
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      SwitchListTile(
                        value: _ignoreSsl,
                        onChanged: _submitting
                            ? null
                            : (v) => setState(() => _ignoreSsl = v),
                        contentPadding: EdgeInsets.zero,
                        activeTrackColor: EmbyvTheme.accentEmby,
                        title: const Text(
                          '忽略自签名 SSL 证书错误',
                          style: TextStyle(
                            color: EmbyvTheme.textPrimary,
                            fontSize: 13.5,
                          ),
                        ),
                        subtitle: const Text(
                          '局域网 HTTPS 或反代自签证书时建议开启',
                          style: TextStyle(
                            color: EmbyvTheme.textMuted,
                            fontSize: 12,
                          ),
                        ),
                      ),
                      const SizedBox(height: 18),
                      SizedBox(
                        height: 48,
                        child: FilledButton(
                          onPressed: _submitting ? null : _submit,
                          style: FilledButton.styleFrom(
                            backgroundColor: EmbyvTheme.accentEmby,
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: _submitting
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Text(
                                  '连接并登录',
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
