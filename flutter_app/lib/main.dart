import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:media_kit/media_kit.dart';
import 'package:window_manager/window_manager.dart';

import 'pages/login_page.dart';
import 'pages/shell_page.dart';
import 'state/app_state.dart';
import 'theme/app_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  MediaKit.ensureInitialized();

  if (!kIsWeb && (Platform.isWindows || Platform.isLinux || Platform.isMacOS)) {
    await windowManager.ensureInitialized();
    const windowOptions = WindowOptions(
      size: Size(1280, 776),
      minimumSize: Size(640, 420),
      center: true,
      backgroundColor: EmbyvTheme.bgCanvas,
      title: 'Embyv',
      titleBarStyle: TitleBarStyle.normal,
    );
    await windowManager.waitUntilReadyToShow(windowOptions, () async {
      await windowManager.show();
      await windowManager.focus();
    });
  }

  final appState = AppState();
  await appState.init();

  runApp(EmbyvApp(appState: appState));
}

class EmbyvApp extends StatelessWidget {
  final AppState appState;

  const EmbyvApp({
    super.key,
    required this.appState,
  });

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Embyv',
      debugShowCheckedModeBanner: false,
      theme: EmbyvTheme.darkTheme(),
      darkTheme: EmbyvTheme.darkTheme(),
      themeMode: ThemeMode.dark,
      home: ListenableBuilder(
        listenable: appState,
        builder: (context, _) {
          if (!appState.initialized) {
            return const Scaffold(
              backgroundColor: EmbyvTheme.bgCanvas,
              body: Center(
                child: CircularProgressIndicator(color: EmbyvTheme.accentEmby),
              ),
            );
          }
          if (appState.activeServer == null) {
            return LoginPage(appState: appState);
          }
          return ShellPage(appState: appState);
        },
      ),
    );
  }
}
