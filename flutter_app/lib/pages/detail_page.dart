import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../services/emby_api.dart';
import '../state/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/poster_card.dart';
import 'player_page.dart';

class DetailPage extends StatefulWidget {
  final AppState appState;
  final EmbyItem item;

  const DetailPage({
    super.key,
    required this.appState,
    required this.item,
  });

  @override
  State<DetailPage> createState() => _DetailPageState();
}

class _DetailPageState extends State<DetailPage> {
  late EmbyItem _detail;
  bool _loadingDetail = true;
  bool _loadingEpisodes = false;
  String? _error;

  List<EmbyItem> _seasons = const [];
  String? _selectedSeasonId;
  List<EmbyItem> _episodes = const [];

  @override
  void initState() {
    super.initState();
    _detail = widget.item;
    _loadDetail();
  }

  Future<void> _loadDetail() async {
    final api = widget.appState.api;
    if (api == null) return;

    setState(() {
      _loadingDetail = true;
      _error = null;
    });

    try {
      final fetched = await api.getItemDetail(widget.item.id);
      if (!mounted) return;
      setState(() {
        _detail = fetched;
        _loadingDetail = false;
      });

      if (fetched.type == 'Series') {
        await _loadSeasons(fetched.id);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loadingDetail = false;
      });
    }
  }

  Future<void> _loadSeasons(String seriesId) async {
    final api = widget.appState.api;
    if (api == null) return;

    setState(() => _loadingEpisodes = true);
    try {
      final seasons = await api.getSeasons(seriesId);
      if (!mounted) return;
      final selectedId = _selectedSeasonId != null &&
              seasons.any((s) => s.id == _selectedSeasonId)
          ? _selectedSeasonId
          : (seasons.isNotEmpty ? seasons.first.id : null);

      setState(() {
        _seasons = seasons;
        _selectedSeasonId = selectedId;
      });

      await _loadEpisodes(seriesId, selectedId);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loadingEpisodes = false;
      });
    }
  }

  Future<void> _loadEpisodes(String seriesId, String? seasonId) async {
    final api = widget.appState.api;
    if (api == null) return;

    setState(() => _loadingEpisodes = true);
    try {
      final episodes = await api.getEpisodes(seriesId, seasonId: seasonId);
      if (!mounted) return;
      setState(() {
        _episodes = episodes;
        _loadingEpisodes = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loadingEpisodes = false;
      });
    }
  }

  Future<void> _playItem(
    EmbyItem target, {
    List<EmbyItem> playlist = const [],
    int initialIndex = 0,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => PlayerPage(
          appState: widget.appState,
          initialItem: target,
          playlist: playlist,
          initialIndex: initialIndex,
        ),
      ),
    );
    if (mounted) {
      _loadDetail();
    }
  }

  void _onPrimaryPlayPressed() {
    if (_detail.type == 'Series') {
      if (_episodes.isEmpty) return;
      // Prefer first in-progress episode, else first unwatched, else index 0
      var index = _episodes.indexWhere(
        (e) => e.progressFraction > 0 && !e.played,
      );
      if (index < 0) {
        index = _episodes.indexWhere((e) => !e.played);
      }
      if (index < 0) index = 0;
      _playItem(
        _episodes[index],
        playlist: _episodes,
        initialIndex: index,
      );
    } else {
      _playItem(_detail);
    }
  }

  String? _resolveBackdropUrl(EmbyApi api) {
    if (_detail.backdropImageTag != null) {
      return api.backdropImageUrl(
        _detail.id,
        tag: _detail.backdropImageTag,
        maxWidth: 1600,
      );
    }
    if (_detail.parentBackdropItemId != null) {
      return api.backdropImageUrl(
        _detail.parentBackdropItemId!,
        tag: _detail.parentBackdropImageTag,
        maxWidth: 1600,
      );
    }
    if (_detail.primaryImageTag != null) {
      return api.primaryImageUrl(
        _detail.id,
        tag: _detail.primaryImageTag,
        maxWidth: 1200,
      );
    }
    return null;
  }

  String _primaryPlayLabel() {
    if (_detail.type == 'Series') {
      if (_episodes.isEmpty) return '播放剧集';
      final inProgress = _episodes.indexWhere(
        (e) => e.progressFraction > 0 && !e.played,
      );
      if (inProgress >= 0) {
        final ep = _episodes[inProgress];
        return '继续观看 · ${_shortEpisodeCode(ep)}';
      }
      final unwatched = _episodes.indexWhere((e) => !e.played);
      if (unwatched >= 0) {
        return '播放 · ${_shortEpisodeCode(_episodes[unwatched])}';
      }
      return '重新播放 · ${_shortEpisodeCode(_episodes.first)}';
    }
    if (_detail.progressFraction > 0 && !_detail.played) {
      return '继续播放 · ${formatEmbyDuration(_detail.resumePosition)}';
    }
    return '立即播放';
  }

  String _shortEpisodeCode(EmbyItem ep) {
    if (ep.parentIndexNumber != null && ep.indexNumber != null) {
      final s = ep.parentIndexNumber!.toString().padLeft(2, '0');
      final e = ep.indexNumber!.toString().padLeft(2, '0');
      return 'S${s}E$e';
    }
    if (ep.indexNumber != null) {
      return '第${ep.indexNumber}集';
    }
    return ep.name;
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.appState.api;
    if (api == null) {
      return const Scaffold(
        backgroundColor: EmbyvTheme.bgCanvas,
        body: Center(child: Text('未连接服务器')),
      );
    }

    final width = MediaQuery.sizeOf(context).width;
    final isWide = width >= 760;
    final horizontalPad = isWide ? 36.0 : 16.0;
    final backdropUrl = _resolveBackdropUrl(api);
    final posterUrl = api.primaryImageUrl(
      _detail.id,
      tag: _detail.primaryImageTag,
      maxWidth: 480,
    );

    return Scaffold(
      backgroundColor: EmbyvTheme.bgCanvas,
      body: CustomScrollView(
        slivers: [
          // Hero Backdrop AppBar
          SliverAppBar(
            expandedHeight: isWide ? 340 : 230,
            pinned: true,
            backgroundColor: EmbyvTheme.bgCanvas,
            leading: Padding(
              padding: const EdgeInsets.all(8),
              child: CircleAvatar(
                backgroundColor: Colors.black.withAlpha(140),
                child: IconButton(
                  icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ),
            ),
            flexibleSpace: FlexibleSpaceBar(
              background: Stack(
                fit: StackFit.expand,
                children: [
                  if (backdropUrl != null)
                    Image.network(
                      backdropUrl,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => Container(
                        color: EmbyvTheme.bgElevated,
                      ),
                    )
                  else
                    Container(color: EmbyvTheme.bgElevated),
                  DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: const [0.0, 0.45, 1.0],
                        colors: [
                          Colors.black.withAlpha(90),
                          EmbyvTheme.bgCanvas.withAlpha(110),
                          EmbyvTheme.bgCanvas,
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),

          // Main Detail Content
          SliverToBoxAdapter(
            child: Padding(
              padding: EdgeInsets.fromLTRB(horizontalPad, 4, horizontalPad, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (isWide)
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        _DetailPoster(posterUrl: posterUrl, width: 170),
                        const SizedBox(width: 28),
                        Expanded(child: _buildMetadataColumn()),
                      ],
                    )
                  else
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            _DetailPoster(posterUrl: posterUrl, width: 112),
                            const SizedBox(width: 16),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _detail.name,
                                    style: const TextStyle(
                                      color: EmbyvTheme.textPrimary,
                                      fontSize: 22,
                                      fontWeight: FontWeight.w700,
                                      height: 1.2,
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  _buildMetaChips(),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        _buildActionButtons(),
                        if (_detail.genres.isNotEmpty) ...[
                          const SizedBox(height: 14),
                          _buildGenreChips(),
                        ],
                        if ((_detail.overview ?? '').trim().isNotEmpty) ...[
                          const SizedBox(height: 14),
                          Text(
                            _detail.overview!.trim(),
                            style: const TextStyle(
                              color: EmbyvTheme.textSecondary,
                              fontSize: 14,
                              height: 1.55,
                            ),
                          ),
                        ],
                        _buildMediaSourceBadges(),
                      ],
                    ),

                  if (_loadingDetail) ...[
                    const SizedBox(height: 16),
                    const LinearProgressIndicator(
                      color: EmbyvTheme.accentEmby,
                      backgroundColor: EmbyvTheme.bgSurface,
                      minHeight: 2,
                    ),
                  ],

                  if (_error != null) ...[
                    const SizedBox(height: 14),
                    Text(
                      _error!,
                      style: const TextStyle(
                        color: EmbyvTheme.accentDanger,
                        fontSize: 13,
                      ),
                    ),
                  ],

                  // Series Seasons & Episodes
                  if (_detail.type == 'Series') ...[
                    const SizedBox(height: 28),
                    Row(
                      children: [
                        const Text(
                          '选集',
                          style: TextStyle(
                            color: EmbyvTheme.textPrimary,
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(width: 10),
                        if (_episodes.isNotEmpty)
                          Text(
                            '共 ${_episodes.length} 集',
                            style: const TextStyle(
                              color: EmbyvTheme.textMuted,
                              fontSize: 13,
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (_seasons.isNotEmpty)
                      SizedBox(
                        height: 40,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          itemCount: _seasons.length,
                          separatorBuilder: (_, __) => const SizedBox(width: 8),
                          itemBuilder: (context, index) {
                            final season = _seasons[index];
                            final selected = season.id == _selectedSeasonId;
                            return ChoiceChip(
                              label: Text(season.name),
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
                                fontWeight: selected
                                    ? FontWeight.w600
                                    : FontWeight.w400,
                              ),
                              onSelected: (_) {
                                if (season.id == _selectedSeasonId) return;
                                setState(() => _selectedSeasonId = season.id);
                                _loadEpisodes(_detail.id, season.id);
                              },
                            );
                          },
                        ),
                      ),
                    const SizedBox(height: 16),
                    if (_loadingEpisodes)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 32),
                        child: Center(
                          child: CircularProgressIndicator(
                            color: EmbyvTheme.accentEmby,
                          ),
                        ),
                      )
                    else if (_episodes.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: Text(
                          '该季暂无可播放剧集',
                          style: TextStyle(color: EmbyvTheme.textMuted),
                        ),
                      )
                    else
                      ListView.separated(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: _episodes.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (context, index) {
                          final ep = _episodes[index];
                          return _EpisodeTile(
                            episode: ep,
                            api: api,
                            isWide: isWide,
                            onTap: () => _playItem(
                              ep,
                              playlist: _episodes,
                              initialIndex: index,
                            ),
                          );
                        },
                      ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMetadataColumn() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          _detail.name,
          style: const TextStyle(
            color: EmbyvTheme.textPrimary,
            fontSize: 28,
            fontWeight: FontWeight.w700,
            height: 1.2,
          ),
        ),
        const SizedBox(height: 10),
        _buildMetaChips(),
        if (_detail.genres.isNotEmpty) ...[
          const SizedBox(height: 12),
          _buildGenreChips(),
        ],
        const SizedBox(height: 18),
        _buildActionButtons(),
        if ((_detail.overview ?? '').trim().isNotEmpty) ...[
          const SizedBox(height: 18),
          Text(
            _detail.overview!.trim(),
            style: const TextStyle(
              color: EmbyvTheme.textSecondary,
              fontSize: 14.5,
              height: 1.6,
            ),
          ),
        ],
        _buildMediaSourceBadges(),
      ],
    );
  }

  Widget _buildMetaChips() {
    return Wrap(
      spacing: 10,
      runSpacing: 6,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        if (_detail.productionYear != null)
          Text(
            '${_detail.productionYear}',
            style: const TextStyle(
              color: EmbyvTheme.textSecondary,
              fontSize: 14,
              fontWeight: FontWeight.w500,
            ),
          ),
        if (_detail.communityRating != null && _detail.communityRating! > 0)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.star_rounded,
                size: 16,
                color: EmbyvTheme.accentStar,
              ),
              const SizedBox(width: 3),
              Text(
                _detail.communityRating!.toStringAsFixed(1),
                style: const TextStyle(
                  color: EmbyvTheme.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        if (_detail.officialRating != null && _detail.officialRating!.isNotEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(5),
              border: Border.all(color: EmbyvTheme.borderDefault),
            ),
            child: Text(
              _detail.officialRating!,
              style: const TextStyle(
                color: EmbyvTheme.textSecondary,
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        if (_detail.duration > Duration.zero)
          Text(
            '${_detail.duration.inMinutes} 分钟',
            style: const TextStyle(
              color: EmbyvTheme.textSecondary,
              fontSize: 13.5,
            ),
          ),
      ],
    );
  }

  Widget _buildGenreChips() {
    return Wrap(
      spacing: 8,
      runSpacing: 6,
      children: _detail.genres
          .map(
            (g) => Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                color: EmbyvTheme.bgSurface,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: EmbyvTheme.borderSubtle),
              ),
              child: Text(
                g,
                style: const TextStyle(
                  color: EmbyvTheme.textSecondary,
                  fontSize: 12,
                ),
              ),
            ),
          )
          .toList(),
    );
  }

  Widget _buildActionButtons() {
    final canPlay =
        _detail.type != 'Series' || _episodes.isNotEmpty;
    return Wrap(
      spacing: 12,
      runSpacing: 10,
      children: [
        FilledButton.icon(
          onPressed: canPlay ? _onPrimaryPlayPressed : null,
          style: FilledButton.styleFrom(
            backgroundColor: EmbyvTheme.accentEmby,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          icon: const Icon(Icons.play_arrow_rounded, size: 22),
          label: Text(
            _primaryPlayLabel(),
            style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }

  Widget _buildMediaSourceBadges() {
    if (_detail.mediaSources.isEmpty) return const SizedBox.shrink();
    final src = _detail.mediaSources.first;
    final videoStream = src.mediaStreams
        .where((s) => s.type == 'Video')
        .cast<EmbyMediaStream?>()
        .firstWhere((_) => true, orElse: () => null);
    final audioCount = src.mediaStreams.where((s) => s.type == 'Audio').length;
    final subCount = src.mediaStreams.where((s) => s.type == 'Subtitle').length;

    final tags = <String>[];
    if (videoStream?.width != null && videoStream?.height != null) {
      tags.add('${videoStream!.width}×${videoStream.height}');
    }
    if (videoStream?.codec != null && videoStream!.codec!.isNotEmpty) {
      tags.add(videoStream.codec!.toUpperCase());
    }
    if (src.container != null && src.container!.isNotEmpty) {
      tags.add(src.container!.toUpperCase());
    }
    if (audioCount > 0) tags.add('$audioCount 音轨');
    if (subCount > 0) tags.add('$subCount 字幕');

    if (tags.isEmpty) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Wrap(
        spacing: 8,
        runSpacing: 6,
        children: tags
            .map(
              (t) => Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: EmbyvTheme.bgControl,
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  t,
                  style: const TextStyle(
                    color: EmbyvTheme.textMuted,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
            )
            .toList(),
      ),
    );
  }
}

class _DetailPoster extends StatelessWidget {
  final String posterUrl;
  final double width;

  const _DetailPoster({
    required this.posterUrl,
    required this.width,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: width,
      child: AspectRatio(
        aspectRatio: 2 / 3,
        child: Container(
          decoration: BoxDecoration(
            color: EmbyvTheme.bgSurface,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: EmbyvTheme.borderDefault),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withAlpha(130),
                blurRadius: 20,
                offset: const Offset(0, 8),
              ),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(13),
            child: Image.network(
              posterUrl,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => const Center(
                child: Icon(
                  Icons.movie_outlined,
                  size: 36,
                  color: EmbyvTheme.textMuted,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _EpisodeTile extends StatefulWidget {
  final EmbyItem episode;
  final EmbyApi api;
  final bool isWide;
  final VoidCallback onTap;

  const _EpisodeTile({
    required this.episode,
    required this.api,
    required this.isWide,
    required this.onTap,
  });

  @override
  State<_EpisodeTile> createState() => _EpisodeTileState();
}

class _EpisodeTileState extends State<_EpisodeTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final ep = widget.episode;
    final thumbUrl = widget.api.primaryImageUrl(
      ep.id,
      tag: ep.primaryImageTag,
      maxWidth: 420,
    );
    final progress = ep.progressFraction;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 140),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: _hovered ? EmbyvTheme.bgElevated : EmbyvTheme.bgSurface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: _hovered
                  ? EmbyvTheme.accentEmby.withAlpha(180)
                  : EmbyvTheme.borderSubtle,
            ),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: widget.isWide ? 172 : 124,
                child: AspectRatio(
                  aspectRatio: 16 / 9,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        Image.network(
                          thumbUrl,
                          fit: BoxFit.cover,
                          errorBuilder: (_, __, ___) => Container(
                            color: EmbyvTheme.bgControl,
                            child: const Icon(
                              Icons.tv_rounded,
                              color: EmbyvTheme.textMuted,
                            ),
                          ),
                        ),
                        Center(
                          child: Container(
                            width: 34,
                            height: 34,
                            decoration: BoxDecoration(
                              color: _hovered
                                  ? EmbyvTheme.accentEmby.withAlpha(230)
                                  : Colors.black.withAlpha(150),
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(
                              Icons.play_arrow_rounded,
                              color: Colors.white,
                              size: 20,
                            ),
                          ),
                        ),
                        if (ep.played)
                          Positioned(
                            top: 5,
                            left: 5,
                            child: Container(
                              padding: const EdgeInsets.all(3),
                              decoration: const BoxDecoration(
                                color: EmbyvTheme.accentEmby,
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(
                                Icons.check_rounded,
                                size: 11,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        if (progress > 0 && !ep.played)
                          Positioned(
                            left: 0,
                            right: 0,
                            bottom: 0,
                            child: Container(
                              height: 3.5,
                              color: Colors.black.withAlpha(150),
                              alignment: Alignment.centerLeft,
                              child: FractionallySizedBox(
                                widthFactor: progress,
                                child: Container(color: EmbyvTheme.accentEmby),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      ep.episodeLabel,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: EmbyvTheme.textPrimary,
                        fontSize: 14.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        if (ep.duration > Duration.zero)
                          Text(
                            '${ep.duration.inMinutes} 分钟',
                            style: const TextStyle(
                              color: EmbyvTheme.textMuted,
                              fontSize: 12,
                            ),
                          ),
                        if (ep.communityRating != null &&
                            ep.communityRating! > 0) ...[
                          const SizedBox(width: 10),
                          const Icon(
                            Icons.star_rounded,
                            size: 13,
                            color: EmbyvTheme.accentStar,
                          ),
                          const SizedBox(width: 2),
                          Text(
                            ep.communityRating!.toStringAsFixed(1),
                            style: const TextStyle(
                              color: EmbyvTheme.textSecondary,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ],
                    ),
                    if ((ep.overview ?? '').trim().isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        ep.overview!.trim(),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: EmbyvTheme.textSecondary,
                          fontSize: 12.5,
                          height: 1.4,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
