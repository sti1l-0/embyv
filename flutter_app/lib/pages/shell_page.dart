import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import 'home_page.dart';
import 'library_page.dart';
import 'search_page.dart';
import 'settings_page.dart';

class ShellPage extends StatefulWidget {
  final AppState appState;

  const ShellPage({
    super.key,
    required this.appState,
  });

  @override
  State<ShellPage> createState() => _ShellPageState();
}

class _ShellPageState extends State<ShellPage> {
  int _selectedIndex = 0;
  String? _selectedLibraryId;

  void _openLibrary(EmbyLibraryView library) {
    setState(() {
      _selectedLibraryId = library.id;
      _selectedIndex = 1;
    });
  }

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final isDesktop = width >= 760;
    final isExtended = width >= 1200;

    final pages = [
      HomePage(
        appState: widget.appState,
        onSelectLibrary: _openLibrary,
      ),
      LibraryPage(
        appState: widget.appState,
        initialLibraryId: _selectedLibraryId,
      ),
      SearchPage(appState: widget.appState),
      SettingsPage(appState: widget.appState),
    ];

    final body = IndexedStack(
      index: _selectedIndex,
      children: pages,
    );

    if (isDesktop) {
      return Scaffold(
        backgroundColor: EmbyvTheme.bgCanvas,
        body: Row(
          children: [
            NavigationRail(
              selectedIndex: _selectedIndex,
              extended: isExtended,
              minWidth: 74,
              minExtendedWidth: 204,
              onDestinationSelected: (idx) {
                setState(() => _selectedIndex = idx);
              },
              leading: Padding(
                padding: const EdgeInsets.fromLTRB(12, 16, 12, 18),
                child: isExtended
                    ? Row(
                        children: [
                          Container(
                            width: 34,
                            height: 34,
                            decoration: BoxDecoration(
                              color: EmbyvTheme.accentEmby.withAlpha(36),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Icon(
                              Icons.play_circle_filled_rounded,
                              color: EmbyvTheme.accentEmby,
                              size: 22,
                            ),
                          ),
                          const SizedBox(width: 10),
                          const Text(
                            'Embyv',
                            style: TextStyle(
                              color: EmbyvTheme.textPrimary,
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 0.3,
                            ),
                          ),
                        ],
                      )
                    : Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: EmbyvTheme.accentEmby.withAlpha(36),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(
                          Icons.play_circle_filled_rounded,
                          color: EmbyvTheme.accentEmby,
                          size: 24,
                        ),
                      ),
              ),
              destinations: const [
                NavigationRailDestination(
                  icon: Icon(Icons.home_outlined),
                  selectedIcon: Icon(Icons.home_rounded),
                  label: Text('首页'),
                ),
                NavigationRailDestination(
                  icon: Icon(Icons.video_library_outlined),
                  selectedIcon: Icon(Icons.video_library_rounded),
                  label: Text('媒体库'),
                ),
                NavigationRailDestination(
                  icon: Icon(Icons.search_rounded),
                  selectedIcon: Icon(Icons.search_rounded),
                  label: Text('搜索'),
                ),
                NavigationRailDestination(
                  icon: Icon(Icons.settings_outlined),
                  selectedIcon: Icon(Icons.settings_rounded),
                  label: Text('设置'),
                ),
              ],
            ),
            const VerticalDivider(
              width: 1,
              thickness: 1,
              color: EmbyvTheme.borderSubtle,
            ),
            Expanded(child: body),
          ],
        ),
      );
    }

    return Scaffold(
      backgroundColor: EmbyvTheme.bgCanvas,
      body: body,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (idx) {
          setState(() => _selectedIndex = idx);
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded),
            label: '首页',
          ),
          NavigationDestination(
            icon: Icon(Icons.video_library_outlined),
            selectedIcon: Icon(Icons.video_library_rounded),
            label: '媒体库',
          ),
          NavigationDestination(
            icon: Icon(Icons.search_rounded),
            selectedIcon: Icon(Icons.search_rounded),
            label: '搜索',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings_rounded),
            label: '设置',
          ),
        ],
      ),
    );
  }
}
