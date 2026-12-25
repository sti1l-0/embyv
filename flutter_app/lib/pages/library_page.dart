import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../services/emby_api.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/poster_card.dart';
import 'detail_page.dart';

class LibraryPage extends StatefulWidget {
  final AppState appState;
  final String? initialLibraryId;

  const LibraryPage({
    super.key,
    required this.appState,
    this.initialLibraryId,
  });

  @override
  State<LibraryPage> createState() => _LibraryPageState();
}

class _LibraryPageState extends State<LibraryPage> {
  static const int _pageSize = 48;

  static const Map<String, String> _sortOptions = {
    'DateCreated': '最近添加',
    'SortName': '名称排序',
    'CommunityRating': '评分最高',
    'ProductionYear': '发行年份',
  };

  final ScrollController _scrollController = ScrollController();

  List<EmbyLibraryView> _views = const [];
  String? _selectedLibraryId;
  String _sortBy = 'DateCreated';
  String _sortOrder = 'Descending';

  final List<EmbyItem> _items = [];
  bool _loadingInitial = true;
  bool _loadingMore = false;
  bool _hasMore = true;
  String? _error;
  String? _loadedServerId;

  @override
  void initState() {
    super.initState();
    _selectedLibraryId = widget.initialLibraryId;
    widget.appState.addListener(_onAppStateChanged);
    _scrollController.addListener(_onScroll);
    _initAndLoad();
  }

  @override
  void didUpdateWidget(covariant LibraryPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialLibraryId != oldWidget.initialLibraryId &&
        widget.initialLibraryId != _selectedLibraryId) {
      setState(() {
        _selectedLibraryId = widget.initialLibraryId;
      });
      _reloadItems();
    }
  }

  @override
  void dispose() {
    widget.appState.removeListener(_onAppStateChanged);
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    super.dispose();
  }

  void _onAppStateChanged() {
    final currentId = widget.appState.activeServer?.id;
    if (currentId != _loadedServerId) {
      _selectedLibraryId = widget.initialLibraryId;
      _initAndLoad();
    }
  }

  void _onScroll() {
    if (!_scrollController.hasClients || _loadingMore || !_hasMore) return;
    final pos = _scrollController.position;
    if (pos.pixels >= pos.maxScrollExtent - 420) {
      _loadMore();
    }
  }

  Future<void> _initAndLoad() async {
    final api = widget.appState.api;
    final server = widget.appState.activeServer;
    _loadedServerId = server?.id;

    if (api == null || server == null) {
      if (mounted) {
        setState(() {
          _loadingInitial = false;
          _error = '未连接到 Emby 服务器';
        });
      }
      return;
    }

    setState(() {
      _loadingInitial = true;
      _error = null;
    });

    try {
      final views = await api.getViews();
      if (!mounted || widget.appState.activeServer?.id != server.id) return;
      setState(() {
        _views = views;
        if (_selectedLibraryId != null &&
            !views.any((v) => v.id == _selectedLibraryId)) {
          _selectedLibraryId = null;
        }
      });
      await _reloadItems();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loadingInitial = false;
      });
    }
  }

  Future<void> _reloadItems() async {
    final api = widget.appState.api;
    if (api == null) return;

    setState(() {
      _loadingInitial = true;
      _loadingMore = false;
      _hasMore = true;
      _error = null;
      _items.clear();
    });

    try {
      final fetched = await api.getItems(
        parentId: _selectedLibraryId,
        includeItemTypes: const ['Movie', 'Series', 'BoxSet', 'Video'],
        sortBy: _sortBy,
        sortOrder: _sortOrder,
        startIndex: 0,
        limit: _pageSize,
      );
      if (!mounted) return;
      setState(() {
        _items.addAll(fetched);
        _hasMore = fetched.length >= _pageSize;
        _loadingInitial = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loadingInitial = false;
      });
    }
  }

  Future<void> _loadMore() async {
    final api = widget.appState.api;
    if (api == null || _loadingMore || !_hasMore) return;

    setState(() => _loadingMore = true);
    try {
      final fetched = await api.getItems(
        parentId: _selectedLibraryId,
        includeItemTypes: const ['Movie', 'Series', 'BoxSet', 'Video'],
        sortBy: _sortBy,
        sortOrder: _sortOrder,
        startIndex: _items.length,
        limit: _pageSize,
      );
      if (!mounted) return;
      setState(() {
        _items.addAll(fetched);
        _hasMore = fetched.length >= _pageSize;
        _loadingMore = false;
      });
    } catch (_) {
      if (mounted) {
        setState(() => _loadingMore = false);
      }
    }
  }

  void _openDetail(EmbyItem item) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => DetailPage(
          appState: widget.appState,
          item: item,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.appState.api;
    final isWide = MediaQuery.sizeOf(context).width >= 760;
    final horizontalPad = isWide ? 28.0 : 16.0;

    return Scaffold(
      backgroundColor: EmbyvTheme.bgCanvas,
      appBar: AppBar(
        titleSpacing: horizontalPad,
        title: const Text(
          '媒体库',
          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 20),
        ),
        actions: [
          // Sort selector
          Container(
            margin: const EdgeInsets.symmetric(vertical: 8),
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: EmbyvTheme.bgControl,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: EmbyvTheme.borderSubtle),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String>(
                value: _sortBy,
                dropdownColor: EmbyvTheme.bgElevated,
                iconEnabledColor: EmbyvTheme.textSecondary,
                style: const TextStyle(
                  color: EmbyvTheme.textPrimary,
                  fontSize: 13,
                ),
                items: _sortOptions.entries
                    .map(
                      (e) => DropdownMenuItem(
                        value: e.key,
                        child: Text(e.value),
                      ),
                    )
                    .toList(),
                onChanged: (val) {
                  if (val == null || val == _sortBy) return;
                  setState(() {
                    _sortBy = val;
                    _sortOrder =
                        val == 'SortName' ? 'Ascending' : 'Descending';
                  });
                  _reloadItems();
                },
              ),
            ),
          ),
          const SizedBox(width: 6),
          IconButton(
            tooltip: _sortOrder == 'Descending' ? '当前降序，点击切换升序' : '当前升序，点击切换降序',
            onPressed: () {
              setState(() {
                _sortOrder =
                    _sortOrder == 'Descending' ? 'Ascending' : 'Descending';
              });
              _reloadItems();
            },
            icon: Icon(
              _sortOrder == 'Descending'
                  ? Icons.arrow_downward_rounded
                  : Icons.arrow_upward_rounded,
              size: 20,
            ),
          ),
          IconButton(
            tooltip: '刷新',
            onPressed: _loadingInitial ? null : _reloadItems,
            icon: const Icon(Icons.refresh_rounded, size: 20),
          ),
          SizedBox(width: horizontalPad - 8),
        ],
      ),
      body: Column(
        children: [
          // Library filter chips
          if (_views.isNotEmpty)
            SizedBox(
              height: 48,
              child: ListView.separated(
                padding: EdgeInsets.symmetric(
                  horizontal: horizontalPad,
                  vertical: 6,
                ),
                scrollDirection: Axis.horizontal,
                itemCount: _views.length + 1,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  final isAll = index == 0;
                  final view = isAll ? null : _views[index - 1];
                  final selected =
                      isAll ? _selectedLibraryId == null : _selectedLibraryId == view!.id;

                  return ChoiceChip(
                    label: Text(isAll ? '全部媒体' : view!.name),
                    selected: selected,
                    showCheckmark: false,
                    backgroundColor: EmbyvTheme.bgSurface,
                    selectedColor: EmbyvTheme.accentEmby.withAlpha(46),
                    side: BorderSide(
                      color: selected
                          ? EmbyvTheme.accentEmby
                          : EmbyvTheme.borderSubtle,
                    ),
                    labelStyle: TextStyle(
                      color: selected
                          ? EmbyvTheme.textPrimary
                          : EmbyvTheme.textSecondary,
                      fontSize: 13,
                      fontWeight:
                          selected ? FontWeight.w600 : FontWeight.w400,
                    ),
                    onSelected: (_) {
                      final nextId = isAll ? null : view!.id;
                      if (nextId == _selectedLibraryId) return;
                      setState(() => _selectedLibraryId = nextId);
                      _reloadItems();
                    },
                  );
                },
              ),
            ),
          const SizedBox(height: 6),
          Expanded(
            child: _buildGrid(api, horizontalPad),
          ),
        ],
      ),
    );
  }

  Widget _buildGrid(EmbyApi? api, double horizontalPad) {
    if (_loadingInitial && _items.isEmpty) {
      return const Center(
        child: CircularProgressIndicator(color: EmbyvTheme.accentEmby),
      );
    }

    if (_error != null && _items.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.error_outline_rounded,
              size: 44,
              color: EmbyvTheme.textMuted,
            ),
            const SizedBox(height: 10),
            Text(
              _error!,
              style: const TextStyle(color: EmbyvTheme.textSecondary),
            ),
            const SizedBox(height: 14),
            FilledButton(
              onPressed: _reloadItems,
              style: FilledButton.styleFrom(
                backgroundColor: EmbyvTheme.accentEmby,
                foregroundColor: Colors.white,
              ),
              child: const Text('重试'),
            ),
          ],
        ),
      );
    }

    if (_items.isEmpty || api == null) {
      return const Center(
        child: Text(
          '该媒体库暂无影片',
          style: TextStyle(color: EmbyvTheme.textSecondary),
        ),
      );
    }

    return RefreshIndicator(
      color: EmbyvTheme.accentEmby,
      backgroundColor: EmbyvTheme.bgElevated,
      onRefresh: _reloadItems,
      child: CustomScrollView(
        controller: _scrollController,
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          SliverPadding(
            padding: EdgeInsets.fromLTRB(horizontalPad, 8, horizontalPad, 20),
            sliver: SliverGrid(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 175,
                childAspectRatio: 0.54,
                crossAxisSpacing: 14,
                mainAxisSpacing: 18,
              ),
              delegate: SliverChildBuilderDelegate(
                (context, index) {
                  final item = _items[index];
                  return PosterCard(
                    item: item,
                    api: api,
                    onTap: () => _openDetail(item),
                  );
                },
                childCount: _items.length,
              ),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 32),
              child: Center(
                child: _loadingMore
                    ? const Padding(
                        padding: EdgeInsets.all(16),
                        child: SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.2,
                            color: EmbyvTheme.accentEmby,
                          ),
                        ),
                      )
                    : _hasMore
                        ? OutlinedButton(
                            onPressed: _loadMore,
                            style: OutlinedButton.styleFrom(
                              foregroundColor: EmbyvTheme.textPrimary,
                              side: const BorderSide(
                                color: EmbyvTheme.borderDefault,
                              ),
                            ),
                            child: const Text('加载更多'),
                          )
                        : Text(
                            '已显示全部 ${_items.length} 项',
                            style: const TextStyle(
                              color: EmbyvTheme.textMuted,
                              fontSize: 12.5,
                            ),
                          ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
