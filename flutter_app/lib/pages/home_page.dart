import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../services/emby_api.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/poster_card.dart';
import 'detail_page.dart';
import 'player_page.dart';

class HomePage extends StatefulWidget {
  final AppState appState;
  final void Function(EmbyLibraryView library)? onSelectLibrary;

  const HomePage({
    super.key,
    required this.appState,
    this.onSelectLibrary,
  });

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  bool _loading = true;
  String? _error;
  String? _loadedServerId;

  List<EmbyItem> _resumeItems = const [];
  List<EmbyLibraryView> _views = const [];
  Map<String, List<EmbyItem>> _latestByLibrary = const {};

  @override
  void initState() {
    super.initState();
    widget.appState.addListener(_onAppStateChanged);
    _loadData();
  }

  @override
  void dispose() {
    widget.appState.removeListener(_onAppStateChanged);
    super.dispose();
  }

  void _onAppStateChanged() {
    final currentId = widget.appState.activeServer?.id;
    if (currentId != _loadedServerId) {
      _loadData();
    }
  }

  Future<void> _loadData() async {
    final api = widget.appState.api;
    final server = widget.appState.activeServer;
    _loadedServerId = server?.id;

    if (api == null || server == null) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = '未连接到 Emby 服务器';
        });
      }
      return;
    }

    if (mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    try {
      final results = await Future.wait([
        api.getResumeItems(limit: 16),
        api.getViews(),
      ]);

      final resumeItems = results[0] as List<EmbyItem>;
      final views = results[1] as List<EmbyLibraryView>;

      final visibleViews = views.take(6).toList();
      final latestEntries = await Future.wait(
        visibleViews.map((v) async {
          try {
            final items = await api.getLatestItems(parentId: v.id, limit: 16);
            return MapEntry(v.id, items);
          } catch (_) {
            return MapEntry(v.id, const <EmbyItem>[]);
          }
        }),
      );

      if (!mounted || widget.appState.activeServer?.id != server.id) return;

      setState(() {
        _resumeItems = resumeItems;
        _views = views;
        _latestByLibrary = Map.fromEntries(latestEntries);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _openPlayer(EmbyItem item) async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => PlayerPage(
          appState: widget.appState,
          initialItem: item,
        ),
      ),
    );
    if (mounted) {
      _loadData();
    }
  }

  Future<void> _openDetail(EmbyItem item) async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => DetailPage(
          appState: widget.appState,
          item: item,
        ),
      ),
    );
    if (mounted) {
      _loadData();
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.appState.api;
    final server = widget.appState.activeServer;
    final isWide = MediaQuery.sizeOf(context).width >= 760;
    final horizontalPad = isWide ? 28.0 : 16.0;

    return Scaffold(
      backgroundColor: EmbyvTheme.bgCanvas,
      appBar: AppBar(
        titleSpacing: horizontalPad,
        title: Row(
          children: [
            const Text(
              '首页',
              style: TextStyle(fontWeight: FontWeight.w700, fontSize: 20),
            ),
            if (server != null) ...[
              const SizedBox(width: 12),
              Flexible(
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: EmbyvTheme.bgSurface,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: EmbyvTheme.borderSubtle),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 7,
                        height: 7,
                        decoration: const BoxDecoration(
                          color: EmbyvTheme.accentEmby,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          server.displayName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: EmbyvTheme.textSecondary,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
        actions: [
          IconButton(
            tooltip: '刷新首页',
            onPressed: _loading ? null : _loadData,
            icon: _loading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh_rounded),
          ),
          SizedBox(width: horizontalPad - 8),
        ],
      ),
      body: _buildBody(api, horizontalPad),
    );
  }

  Widget _buildBody(EmbyApi? api, double horizontalPad) {
    if (_loading && _views.isEmpty && _resumeItems.isEmpty) {
      return const Center(
        child: CircularProgressIndicator(color: EmbyvTheme.accentEmby),
      );
    }

    if (_error != null && _views.isEmpty && _resumeItems.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.cloud_off_rounded,
                size: 48,
                color: EmbyvTheme.textMuted,
              ),
              const SizedBox(height: 12),
              Text(
                _error!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: EmbyvTheme.textSecondary),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _loadData,
                style: FilledButton.styleFrom(
                  backgroundColor: EmbyvTheme.accentEmby,
                  foregroundColor: Colors.white,
                ),
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('重试'),
              ),
            ],
          ),
        ),
      );
    }

    if (api == null) {
      return const SizedBox.shrink();
    }

    return RefreshIndicator(
      color: EmbyvTheme.accentEmby,
      backgroundColor: EmbyvTheme.bgElevated,
      onRefresh: _loadData,
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          // Continue Watching
          if (_resumeItems.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: _SectionHeader(
                title: '继续观看',
                horizontalPad: horizontalPad,
              ),
            ),
            SliverToBoxAdapter(
              child: SizedBox(
                height: 222,
                child: ListView.separated(
                  padding: EdgeInsets.symmetric(horizontal: horizontalPad),
                  scrollDirection: Axis.horizontal,
                  itemCount: _resumeItems.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 16),
                  itemBuilder: (context, index) {
                    final item = _resumeItems[index];
                    return ContinueWatchingCard(
                      item: item,
                      api: api,
                      onTap: () => _openPlayer(item),
                    );
                  },
                ),
              ),
            ),
            const SliverToBoxAdapter(child: SizedBox(height: 22)),
          ],

          // Media Libraries quick entry
          if (_views.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: _SectionHeader(
                title: '我的媒体库',
                horizontalPad: horizontalPad,
              ),
            ),
            SliverToBoxAdapter(
              child: SizedBox(
                height: 98,
                child: ListView.separated(
                  padding: EdgeInsets.symmetric(horizontal: horizontalPad),
                  scrollDirection: Axis.horizontal,
                  itemCount: _views.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 14),
                  itemBuilder: (context, index) {
                    final view = _views[index];
                    return _LibraryQuickCard(
                      view: view,
                      api: api,
                      onTap: () => widget.onSelectLibrary?.call(view),
                    );
                  },
                ),
              ),
            ),
            const SliverToBoxAdapter(child: SizedBox(height: 26)),
          ],

          // Latest per library
          for (final view in _views)
            if ((_latestByLibrary[view.id] ?? const []).isNotEmpty) ...[
              SliverToBoxAdapter(
                child: _SectionHeader(
                  title: '最新 ${view.name}',
                  horizontalPad: horizontalPad,
                  trailing: TextButton(
                    onPressed: () => widget.onSelectLibrary?.call(view),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '查看全部',
                          style: TextStyle(
                            color: EmbyvTheme.textSecondary,
                            fontSize: 13,
                          ),
                        ),
                        SizedBox(width: 2),
                        Icon(
                          Icons.chevron_right_rounded,
                          size: 18,
                          color: EmbyvTheme.textSecondary,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: SizedBox(
                  height: 280,
                  child: ListView.separated(
                    padding: EdgeInsets.symmetric(horizontal: horizontalPad),
                    scrollDirection: Axis.horizontal,
                    itemCount: _latestByLibrary[view.id]!.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 14),
                    itemBuilder: (context, index) {
                      final item = _latestByLibrary[view.id]![index];
                      return PosterCard(
                        item: item,
                        api: api,
                        width: 152,
                        onTap: () => _openDetail(item),
                      );
                    },
                  ),
                ),
              ),
              const SliverToBoxAdapter(child: SizedBox(height: 22)),
            ],

          if (_resumeItems.isEmpty && _views.isEmpty && !_loading)
            const SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: Text(
                  '当前服务器暂无可显示的媒体内容',
                  style: TextStyle(color: EmbyvTheme.textSecondary),
                ),
              ),
            ),

          const SliverToBoxAdapter(child: SizedBox(height: 28)),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  final String title;
  final double horizontalPad;
  final Widget? trailing;

  const _SectionHeader({
    required this.title,
    required this.horizontalPad,
    this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(horizontalPad, 6, horizontalPad, 12),
      child: Row(
        children: [
          Text(
            title,
            style: const TextStyle(
              color: EmbyvTheme.textPrimary,
              fontSize: 17,
              fontWeight: FontWeight.w700,
            ),
          ),
          const Spacer(),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

class _LibraryQuickCard extends StatefulWidget {
  final EmbyLibraryView view;
  final EmbyApi api;
  final VoidCallback onTap;

  const _LibraryQuickCard({
    required this.view,
    required this.api,
    required this.onTap,
  });

  @override
  State<_LibraryQuickCard> createState() => _LibraryQuickCardState();
}

class _LibraryQuickCardState extends State<_LibraryQuickCard> {
  bool _hovered = false;

  IconData _iconForCollection(String type) {
    switch (type.toLowerCase()) {
      case 'movies':
        return Icons.movie_creation_outlined;
      case 'tvshows':
        return Icons.live_tv_rounded;
      case 'music':
        return Icons.music_note_rounded;
      case 'boxsets':
        return Icons.collections_bookmark_outlined;
      case 'homevideos':
        return Icons.video_library_outlined;
      default:
        return Icons.folder_copy_outlined;
    }
  }

  String _labelForCollection(String type) {
    switch (type.toLowerCase()) {
      case 'movies':
        return '电影库';
      case 'tvshows':
        return '剧集库';
      case 'music':
        return '音乐库';
      case 'boxsets':
        return '合集';
      case 'homevideos':
        return '视频';
      default:
        return '媒体库';
    }
  }

  @override
  Widget build(BuildContext context) {
    final thumbUrl = widget.view.primaryImageTag != null
        ? widget.api.primaryImageUrl(
            widget.view.id,
            tag: widget.view.primaryImageTag,
            maxWidth: 400,
          )
        : null;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          width: 190,
          decoration: BoxDecoration(
            color: EmbyvTheme.bgSurface,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: _hovered
                  ? EmbyvTheme.accentEmby.withAlpha(190)
                  : EmbyvTheme.borderSubtle,
            ),
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(13),
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (thumbUrl != null)
                  Image.network(
                    thumbUrl,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                  ),
                Container(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [
                        EmbyvTheme.bgSurface.withAlpha(thumbUrl != null ? 205 : 255),
                        EmbyvTheme.bgElevated.withAlpha(thumbUrl != null ? 185 : 255),
                      ],
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(14),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: EmbyvTheme.accentEmby.withAlpha(34),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Icon(
                          _iconForCollection(widget.view.collectionType),
                          color: EmbyvTheme.accentEmby,
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              widget.view.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: EmbyvTheme.textPrimary,
                                fontSize: 14.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              _labelForCollection(widget.view.collectionType),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: EmbyvTheme.textSecondary,
                                fontSize: 12,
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
        ),
      ),
    );
  }
}
