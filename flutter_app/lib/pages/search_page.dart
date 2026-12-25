import 'dart:async';

import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../services/emby_api.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/poster_card.dart';
import 'detail_page.dart';
import 'player_page.dart';

class SearchPage extends StatefulWidget {
  final AppState appState;

  const SearchPage({
    super.key,
    required this.appState,
  });

  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  static const Map<String, List<String>> _typeFilters = {
    '全部': ['Movie', 'Series', 'Episode'],
    '电影': ['Movie'],
    '剧集': ['Series'],
    '单集': ['Episode'],
  };

  final TextEditingController _controller = TextEditingController();
  Timer? _debounce;

  String _selectedFilter = '全部';
  String _lastQuery = '';
  bool _loading = false;
  String? _error;
  List<EmbyItem> _results = const [];

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _onQueryChanged(String value) {
    _debounce?.cancel();
    final trimmed = value.trim();
    if (trimmed.isEmpty) {
      setState(() {
        _lastQuery = '';
        _results = const [];
        _loading = false;
        _error = null;
      });
      return;
    }

    _debounce = Timer(const Duration(milliseconds: 340), () {
      _performSearch(trimmed);
    });
  }

  Future<void> _performSearch(String query) async {
    final api = widget.appState.api;
    if (api == null || query.trim().isEmpty) return;

    setState(() {
      _lastQuery = query.trim();
      _loading = true;
      _error = null;
    });

    try {
      final items = await api.getItems(
        searchTerm: query.trim(),
        includeItemTypes: _typeFilters[_selectedFilter],
        sortBy: 'SortName',
        sortOrder: 'Ascending',
        limit: 60,
      );
      if (!mounted || _controller.text.trim() != query.trim()) return;
      setState(() {
        _results = items;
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

  void _openItem(EmbyItem item) {
    if (item.type == 'Episode') {
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PlayerPage(
            appState: widget.appState,
            initialItem: item,
          ),
        ),
      );
    } else {
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => DetailPage(
            appState: widget.appState,
            item: item,
          ),
        ),
      );
    }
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
          '搜索',
          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 20),
        ),
      ),
      body: Column(
        children: [
          Padding(
            padding: EdgeInsets.fromLTRB(horizontalPad, 6, horizontalPad, 10),
            child: TextField(
              controller: _controller,
              onChanged: _onQueryChanged,
              onSubmitted: (v) {
                _debounce?.cancel();
                if (v.trim().isNotEmpty) {
                  _performSearch(v.trim());
                }
              },
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                hintText: '搜索电影、剧集或单集名称…',
                prefixIcon: const Icon(Icons.search_rounded),
                suffixIcon: _controller.text.isNotEmpty
                    ? IconButton(
                        tooltip: '清除',
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () {
                          _controller.clear();
                          _onQueryChanged('');
                        },
                      )
                    : null,
              ),
            ),
          ),
          SizedBox(
            height: 40,
            child: ListView.separated(
              padding: EdgeInsets.symmetric(horizontal: horizontalPad),
              scrollDirection: Axis.horizontal,
              itemCount: _typeFilters.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final label = _typeFilters.keys.elementAt(index);
                final selected = label == _selectedFilter;
                return ChoiceChip(
                  label: Text(label),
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
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                  ),
                  onSelected: (_) {
                    if (label == _selectedFilter) return;
                    setState(() => _selectedFilter = label);
                    if (_controller.text.trim().isNotEmpty) {
                      _performSearch(_controller.text.trim());
                    }
                  },
                );
              },
            ),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: _buildResults(api, horizontalPad),
          ),
        ],
      ),
    );
  }

  Widget _buildResults(EmbyApi? api, double horizontalPad) {
    if (_lastQuery.isEmpty) {
      return const Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.manage_search_rounded,
              size: 52,
              color: EmbyvTheme.textMuted,
            ),
            SizedBox(height: 10),
            Text(
              '输入片名、剧名或单集名称进行实时搜索',
              style: TextStyle(color: EmbyvTheme.textSecondary, fontSize: 14),
            ),
          ],
        ),
      );
    }

    if (_loading) {
      return const Center(
        child: CircularProgressIndicator(color: EmbyvTheme.accentEmby),
      );
    }

    if (_error != null) {
      return Center(
        child: Text(
          _error!,
          style: const TextStyle(color: EmbyvTheme.accentDanger),
        ),
      );
    }

    if (_results.isEmpty) {
      return Center(
        child: Text(
          '未找到与「$_lastQuery」匹配的内容',
          style: const TextStyle(color: EmbyvTheme.textSecondary),
        ),
      );
    }

    if (api == null) return const SizedBox.shrink();

    return GridView.builder(
      padding: EdgeInsets.fromLTRB(horizontalPad, 6, horizontalPad, 28),
      gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
        maxCrossAxisExtent: 175,
        childAspectRatio: 0.54,
        crossAxisSpacing: 14,
        mainAxisSpacing: 18,
      ),
      itemCount: _results.length,
      itemBuilder: (context, index) {
        final item = _results[index];
        return PosterCard(
          item: item,
          api: api,
          onTap: () => _openItem(item),
        );
      },
    );
  }
}
