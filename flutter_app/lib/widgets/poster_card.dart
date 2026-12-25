import 'package:flutter/material.dart';

import '../models/emby_models.dart';
import '../services/emby_api.dart';
import '../theme/app_theme.dart';

String formatEmbyDuration(Duration duration) {
  if (duration <= Duration.zero) return '00:00';
  final hours = duration.inHours;
  final minutes = duration.inMinutes.remainder(60).toString().padLeft(2, '0');
  final seconds = duration.inSeconds.remainder(60).toString().padLeft(2, '0');
  if (hours > 0) {
    return '$hours:$minutes:$seconds';
  }
  return '$minutes:$seconds';
}

String formatRemainingTime(EmbyItem item) {
  final total = item.duration;
  final pos = item.resumePosition;
  if (total <= Duration.zero) return '';
  final remaining = total - pos;
  if (remaining <= Duration.zero) return '即将看完';
  final mins = remaining.inMinutes;
  if (mins >= 60) {
    final h = mins ~/ 60;
    final m = mins % 60;
    return '剩余 $h小时${m > 0 ? '$m分' : ''}';
  }
  return '剩余 ${mins < 1 ? 1 : mins} 分钟';
}

/// Dark Embyv-style 2:3 poster card with hover elevation, rating badge,
/// and playback progress indicator.
class PosterCard extends StatefulWidget {
  final EmbyItem item;
  final EmbyApi api;
  final VoidCallback onTap;
  final double? width;
  final bool showSubtitle;

  const PosterCard({
    super.key,
    required this.item,
    required this.api,
    required this.onTap,
    this.width,
    this.showSubtitle = true,
  });

  @override
  State<PosterCard> createState() => _PosterCardState();
}

class _PosterCardState extends State<PosterCard> {
  bool _hovered = false;

  String? _resolveImageUrl() {
    final item = widget.item;
    if (item.primaryImageTag != null) {
      return widget.api.primaryImageUrl(
        item.id,
        tag: item.primaryImageTag,
        maxWidth: 420,
      );
    }
    if (item.type == 'Episode' && item.seriesId != null) {
      return widget.api.primaryImageUrl(
        item.seriesId!,
        tag: item.seriesPrimaryImageTag,
        maxWidth: 420,
      );
    }
    return widget.api.primaryImageUrl(item.id, maxWidth: 420);
  }

  String _subtitleText() {
    final item = widget.item;
    if (item.type == 'Episode') {
      return item.seriesName ?? item.episodeLabel;
    }
    final parts = <String>[];
    if (item.productionYear != null) {
      parts.add('${item.productionYear}');
    }
    if (item.type == 'Series') {
      parts.add('剧集');
    } else if (item.type == 'Movie') {
      parts.add('电影');
    } else if (item.type == 'BoxSet') {
      parts.add('合集');
    }
    return parts.join(' · ');
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final imageUrl = _resolveImageUrl();
    final progress = item.progressFraction;

    final card = MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          curve: Curves.easeOut,
          transform: Matrix4.translationValues(0, _hovered ? -4 : 0, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AspectRatio(
                aspectRatio: 2 / 3,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 160),
                  decoration: BoxDecoration(
                    color: EmbyvTheme.bgSurface,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: _hovered
                          ? EmbyvTheme.textPrimary.withAlpha(110)
                          : EmbyvTheme.borderSubtle,
                      width: _hovered ? 1.4 : 1.0,
                    ),
                    boxShadow: _hovered
                        ? [
                            BoxShadow(
                              color: Colors.black.withAlpha(140),
                              blurRadius: 20,
                              offset: const Offset(0, 10),
                            ),
                          ]
                        : [
                            BoxShadow(
                              color: Colors.black.withAlpha(64),
                              blurRadius: 8,
                              offset: const Offset(0, 4),
                            ),
                          ],
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(11),
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        if (imageUrl != null)
                          Image.network(
                            imageUrl,
                            fit: BoxFit.cover,
                            errorBuilder: (_, __, ___) =>
                                _PosterPlaceholder(item: item),
                            loadingBuilder: (context, child, loadingProgress) {
                              if (loadingProgress == null) return child;
                              return _PosterPlaceholder(item: item);
                            },
                          )
                        else
                          _PosterPlaceholder(item: item),
                        // Hover subtle highlight overlay
                        AnimatedOpacity(
                          duration: const Duration(milliseconds: 160),
                          opacity: _hovered ? 1.0 : 0.0,
                          child: Container(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: [
                                  Colors.transparent,
                                  Colors.black.withAlpha(110),
                                ],
                              ),
                            ),
                            child: const Center(
                              child: CircleAvatar(
                                radius: 22,
                                backgroundColor: Color(0xCC0B1118),
                                child: Icon(
                                  Icons.play_arrow_rounded,
                                  color: EmbyvTheme.textPrimary,
                                  size: 28,
                                ),
                              ),
                            ),
                          ),
                        ),
                        // Rating badge
                        if (item.communityRating != null &&
                            item.communityRating! > 0)
                          Positioned(
                            top: 8,
                            right: 8,
                            child: _RatingBadge(rating: item.communityRating!),
                          ),
                        // Played checkmark badge
                        if (item.played)
                          Positioned(
                            top: 8,
                            left: 8,
                            child: Container(
                              padding: const EdgeInsets.all(4),
                              decoration: BoxDecoration(
                                color: EmbyvTheme.accentEmby.withAlpha(230),
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(
                                Icons.check_rounded,
                                size: 13,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        // Progress bar at bottom
                        if (progress > 0 && !item.played)
                          Positioned(
                            left: 0,
                            right: 0,
                            bottom: 0,
                            child: Container(
                              height: 4,
                              color: Colors.black.withAlpha(150),
                              alignment: Alignment.centerLeft,
                              child: FractionallySizedBox(
                                widthFactor: progress,
                                child: Container(
                                  color: EmbyvTheme.accentEmby,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                item.type == 'Episode' ? item.episodeLabel : item.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: EmbyvTheme.textPrimary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                  height: 1.25,
                ),
              ),
              if (widget.showSubtitle) ...[
                const SizedBox(height: 2),
                Text(
                  _subtitleText(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: EmbyvTheme.textSecondary,
                    fontSize: 12,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );

    if (widget.width != null) {
      return SizedBox(width: widget.width, child: card);
    }
    return card;
  }
}

/// 16:9 landscape card for Continue Watching rows.
class ContinueWatchingCard extends StatefulWidget {
  final EmbyItem item;
  final EmbyApi api;
  final VoidCallback onTap;
  final double width;

  const ContinueWatchingCard({
    super.key,
    required this.item,
    required this.api,
    required this.onTap,
    this.width = 288,
  });

  @override
  State<ContinueWatchingCard> createState() => _ContinueWatchingCardState();
}

class _ContinueWatchingCardState extends State<ContinueWatchingCard> {
  bool _hovered = false;

  String _resolveThumbUrl() {
    final item = widget.item;
    if (item.backdropImageTag != null) {
      return widget.api.backdropImageUrl(
        item.id,
        tag: item.backdropImageTag,
        maxWidth: 640,
      );
    }
    if (item.type == 'Episode' && item.primaryImageTag != null) {
      return widget.api.primaryImageUrl(
        item.id,
        tag: item.primaryImageTag,
        maxWidth: 640,
      );
    }
    if (item.parentBackdropItemId != null) {
      return widget.api.backdropImageUrl(
        item.parentBackdropItemId!,
        tag: item.parentBackdropImageTag,
        maxWidth: 640,
      );
    }
    return widget.api.primaryImageUrl(
      item.id,
      tag: item.primaryImageTag,
      maxWidth: 640,
    );
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final thumbUrl = _resolveThumbUrl();
    final progress = item.progressFraction;
    final remaining = formatRemainingTime(item);
    final primaryTitle =
        item.type == 'Episode' ? (item.seriesName ?? item.name) : item.name;
    final secondaryTitle = item.type == 'Episode'
        ? item.episodeLabel
        : (remaining.isNotEmpty
            ? remaining
            : (item.productionYear?.toString() ?? '继续观看'));

    return SizedBox(
      width: widget.width,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            curve: Curves.easeOut,
            transform: Matrix4.translationValues(0, _hovered ? -3 : 0, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                AspectRatio(
                  aspectRatio: 16 / 9,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 160),
                    decoration: BoxDecoration(
                      color: EmbyvTheme.bgSurface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: _hovered
                            ? EmbyvTheme.accentEmby.withAlpha(200)
                            : EmbyvTheme.borderSubtle,
                        width: _hovered ? 1.5 : 1.0,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withAlpha(_hovered ? 150 : 75),
                          blurRadius: _hovered ? 20 : 10,
                          offset: Offset(0, _hovered ? 10 : 4),
                        ),
                      ],
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(11),
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          Image.network(
                            thumbUrl,
                            fit: BoxFit.cover,
                            errorBuilder: (_, __, ___) =>
                                _PosterPlaceholder(item: item),
                            loadingBuilder: (context, child, loadingProgress) {
                              if (loadingProgress == null) return child;
                              return _PosterPlaceholder(item: item);
                            },
                          ),
                          // Bottom gradient scrim
                          DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                stops: const [0.45, 1.0],
                                colors: [
                                  Colors.transparent,
                                  Colors.black.withAlpha(190),
                                ],
                              ),
                            ),
                          ),
                          // Center play button
                          Center(
                            child: AnimatedScale(
                              duration: const Duration(milliseconds: 160),
                              scale: _hovered ? 1.08 : 0.96,
                              child: Container(
                                width: 46,
                                height: 46,
                                decoration: BoxDecoration(
                                  color: _hovered
                                      ? EmbyvTheme.accentEmby.withAlpha(235)
                                      : const Color(0xB80B1118),
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: Colors.white.withAlpha(60),
                                  ),
                                ),
                                child: const Icon(
                                  Icons.play_arrow_rounded,
                                  color: Colors.white,
                                  size: 28,
                                ),
                              ),
                            ),
                          ),
                          // Rating badge
                          if (item.communityRating != null &&
                              item.communityRating! > 0)
                            Positioned(
                              top: 8,
                              right: 8,
                              child:
                                  _RatingBadge(rating: item.communityRating!),
                            ),
                          // Remaining time pill
                          if (remaining.isNotEmpty)
                            Positioned(
                              right: 8,
                              bottom: 10,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 7,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: Colors.black.withAlpha(180),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  remaining,
                                  style: const TextStyle(
                                    color: EmbyvTheme.textPrimary,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                              ),
                            ),
                          // Progress bar
                          Positioned(
                            left: 0,
                            right: 0,
                            bottom: 0,
                            child: Container(
                              height: 4,
                              color: Colors.white.withAlpha(35),
                              alignment: Alignment.centerLeft,
                              child: FractionallySizedBox(
                                widthFactor: progress > 0 ? progress : 0.04,
                                child: Container(
                                  color: EmbyvTheme.accentEmby,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  primaryTitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: EmbyvTheme.textPrimary,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  secondaryTitle,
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
        ),
      ),
    );
  }
}

class _RatingBadge extends StatelessWidget {
  final double rating;

  const _RatingBadge({required this.rating});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
      decoration: BoxDecoration(
        color: const Color(0xCC0B1118),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: Colors.white.withAlpha(28)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(
            Icons.star_rounded,
            size: 13,
            color: EmbyvTheme.accentStar,
          ),
          const SizedBox(width: 2),
          Text(
            rating.toStringAsFixed(1),
            style: const TextStyle(
              color: EmbyvTheme.textPrimary,
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

class _PosterPlaceholder extends StatelessWidget {
  final EmbyItem item;

  const _PosterPlaceholder({required this.item});

  IconData _iconForType(String type) {
    switch (type) {
      case 'Movie':
        return Icons.movie_outlined;
      case 'Series':
      case 'Season':
      case 'Episode':
        return Icons.tv_rounded;
      case 'BoxSet':
        return Icons.collections_bookmark_outlined;
      default:
        return Icons.play_circle_outline_rounded;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            EmbyvTheme.bgElevated,
            EmbyvTheme.bgSurface,
          ],
        ),
      ),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                _iconForType(item.type),
                size: 32,
                color: EmbyvTheme.textMuted,
              ),
              const SizedBox(height: 6),
              Text(
                item.name,
                maxLines: 2,
                textAlign: TextAlign.center,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: EmbyvTheme.textMuted,
                  fontSize: 11,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
