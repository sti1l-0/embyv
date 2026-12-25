const int embyTicksPerSecond = 10000000;

class EmbyServerAccount {
  final String id;
  final String displayName;
  final String serverUrl; // Normalized without trailing slash
  final String apiPrefix; // "" or "/emby"
  final String username;
  final String userId;
  final String accessToken;
  final String deviceId;
  final bool ignoreSsl;

  const EmbyServerAccount({
    required this.id,
    required this.displayName,
    required this.serverUrl,
    required this.apiPrefix,
    required this.username,
    required this.userId,
    required this.accessToken,
    required this.deviceId,
    this.ignoreSsl = true,
  });

  String get baseApiUrl => '$serverUrl$apiPrefix';

  Map<String, dynamic> toJson() => {
        'id': id,
        'displayName': displayName,
        'serverUrl': serverUrl,
        'apiPrefix': apiPrefix,
        'username': username,
        'userId': userId,
        'accessToken': accessToken,
        'deviceId': deviceId,
        'ignoreSsl': ignoreSsl,
      };

  factory EmbyServerAccount.fromJson(Map<String, dynamic> json) {
    return EmbyServerAccount(
      id: json['id']?.toString() ?? '',
      displayName: json['displayName']?.toString() ?? 'Emby Server',
      serverUrl: json['serverUrl']?.toString() ?? '',
      apiPrefix: json['apiPrefix']?.toString() ?? '',
      username: json['username']?.toString() ?? '',
      userId: json['userId']?.toString() ?? '',
      accessToken: json['accessToken']?.toString() ?? '',
      deviceId: json['deviceId']?.toString() ?? 'embyv-flutter',
      ignoreSsl: json['ignoreSsl'] as bool? ?? true,
    );
  }
}

class EmbyLibraryView {
  final String id;
  final String name;
  final String collectionType;
  final String? primaryImageTag;

  const EmbyLibraryView({
    required this.id,
    required this.name,
    required this.collectionType,
    this.primaryImageTag,
  });

  factory EmbyLibraryView.fromJson(Map<String, dynamic> json) {
    final imageTags = json['ImageTags'] as Map<String, dynamic>?;
    return EmbyLibraryView(
      id: json['Id']?.toString() ?? '',
      name: json['Name']?.toString() ?? '媒体库',
      collectionType: json['CollectionType']?.toString() ?? 'mixed',
      primaryImageTag: imageTags?['Primary']?.toString(),
    );
  }
}

class EmbyChapter {
  final Duration start;
  final String name;

  const EmbyChapter({required this.start, required this.name});

  factory EmbyChapter.fromJson(Map<String, dynamic> json) {
    final ticks = (json['StartPositionTicks'] as num?)?.toInt() ?? 0;
    return EmbyChapter(
      start: Duration(microseconds: ticks ~/ 10),
      name: json['Name']?.toString() ?? '',
    );
  }
}

class EmbyMediaStream {
  final int index;
  final String type; // Video | Audio | Subtitle
  final String? codec;
  final String? language;
  final String? displayTitle;
  final String? title;
  final bool isDefault;
  final bool isExternal;
  final String? deliveryUrl;
  final int? width;
  final int? height;
  final int? bitRate;

  const EmbyMediaStream({
    required this.index,
    required this.type,
    this.codec,
    this.language,
    this.displayTitle,
    this.title,
    this.isDefault = false,
    this.isExternal = false,
    this.deliveryUrl,
    this.width,
    this.height,
    this.bitRate,
  });

  factory EmbyMediaStream.fromJson(Map<String, dynamic> json) {
    return EmbyMediaStream(
      index: (json['Index'] as num?)?.toInt() ?? 0,
      type: json['Type']?.toString() ?? '',
      codec: json['Codec']?.toString(),
      language: json['Language']?.toString(),
      displayTitle: json['DisplayTitle']?.toString(),
      title: json['Title']?.toString(),
      isDefault: json['IsDefault'] as bool? ?? false,
      isExternal: json['IsExternal'] as bool? ?? false,
      deliveryUrl: json['DeliveryUrl']?.toString(),
      width: (json['Width'] as num?)?.toInt(),
      height: (json['Height'] as num?)?.toInt(),
      bitRate: (json['BitRate'] as num?)?.toInt(),
    );
  }
}

class EmbyMediaSource {
  final String id;
  final String name;
  final String? container;
  final int? size;
  final int? bitrate;
  final int? runTimeTicks;
  final String? directStreamUrl;
  final List<EmbyMediaStream> mediaStreams;

  const EmbyMediaSource({
    required this.id,
    required this.name,
    this.container,
    this.size,
    this.bitrate,
    this.runTimeTicks,
    this.directStreamUrl,
    this.mediaStreams = const [],
  });

  factory EmbyMediaSource.fromJson(Map<String, dynamic> json) {
    final streamsRaw = json['MediaStreams'] as List<dynamic>? ?? const [];
    return EmbyMediaSource(
      id: json['Id']?.toString() ?? '',
      name: json['Name']?.toString() ?? '',
      container: json['Container']?.toString(),
      size: (json['Size'] as num?)?.toInt(),
      bitrate: (json['Bitrate'] as num?)?.toInt(),
      runTimeTicks: (json['RunTimeTicks'] as num?)?.toInt(),
      directStreamUrl: json['DirectStreamUrl']?.toString(),
      mediaStreams: streamsRaw
          .whereType<Map<String, dynamic>>()
          .map(EmbyMediaStream.fromJson)
          .toList(),
    );
  }
}

class EmbyItem {
  final String id;
  final String name;
  final String type; // Movie | Series | Season | Episode | BoxSet | Video
  final String? seriesId;
  final String? seriesName;
  final String? seasonId;
  final String? seasonName;
  final int? indexNumber;
  final int? parentIndexNumber;
  final int? productionYear;
  final double? communityRating;
  final String? officialRating;
  final String? overview;
  final List<String> genres;
  final int? runTimeTicks;
  final int playbackPositionTicks;
  final bool played;
  final bool isFavorite;
  final double? playedPercentage;
  final String? primaryImageTag;
  final String? backdropImageTag;
  final String? parentBackdropItemId;
  final String? parentBackdropImageTag;
  final String? seriesPrimaryImageTag;
  final List<EmbyChapter> chapters;
  final List<EmbyMediaSource> mediaSources;

  const EmbyItem({
    required this.id,
    required this.name,
    required this.type,
    this.seriesId,
    this.seriesName,
    this.seasonId,
    this.seasonName,
    this.indexNumber,
    this.parentIndexNumber,
    this.productionYear,
    this.communityRating,
    this.officialRating,
    this.overview,
    this.genres = const [],
    this.runTimeTicks,
    this.playbackPositionTicks = 0,
    this.played = false,
    this.isFavorite = false,
    this.playedPercentage,
    this.primaryImageTag,
    this.backdropImageTag,
    this.parentBackdropItemId,
    this.parentBackdropImageTag,
    this.seriesPrimaryImageTag,
    this.chapters = const [],
    this.mediaSources = const [],
  });

  Duration get duration => Duration(microseconds: (runTimeTicks ?? 0) ~/ 10);
  Duration get resumePosition =>
      Duration(microseconds: playbackPositionTicks ~/ 10);

  double get progressFraction {
    if (playedPercentage != null) {
      return (playedPercentage! / 100.0).clamp(0.0, 1.0);
    }
    if (runTimeTicks != null && runTimeTicks! > 0 && playbackPositionTicks > 0) {
      return (playbackPositionTicks / runTimeTicks!).clamp(0.0, 1.0);
    }
    return 0.0;
  }

  String get episodeLabel {
    if (type == 'Episode' && parentIndexNumber != null && indexNumber != null) {
      final s = parentIndexNumber!.toString().padLeft(2, '0');
      final e = indexNumber!.toString().padLeft(2, '0');
      return 'S${s}E$e · $name';
    }
    if (type == 'Episode' && indexNumber != null) {
      return '第$indexNumber集 · $name';
    }
    return name;
  }

  factory EmbyItem.fromJson(Map<String, dynamic> json) {
    final userData = json['UserData'] as Map<String, dynamic>? ?? const {};
    final imageTags = json['ImageTags'] as Map<String, dynamic>? ?? const {};
    final backdrops = json['BackdropImageTags'] as List<dynamic>? ?? const [];
    final parentBackdrops =
        json['ParentBackdropImageTags'] as List<dynamic>? ?? const [];
    final genresRaw = json['Genres'] as List<dynamic>? ?? const [];
    final chaptersRaw = json['Chapters'] as List<dynamic>? ?? const [];
    final sourcesRaw = json['MediaSources'] as List<dynamic>? ?? const [];

    return EmbyItem(
      id: json['Id']?.toString() ?? '',
      name: json['Name']?.toString() ?? '未命名',
      type: json['Type']?.toString() ?? 'Video',
      seriesId: json['SeriesId']?.toString(),
      seriesName: json['SeriesName']?.toString(),
      seasonId: json['SeasonId']?.toString(),
      seasonName: json['SeasonName']?.toString(),
      indexNumber: (json['IndexNumber'] as num?)?.toInt(),
      parentIndexNumber: (json['ParentIndexNumber'] as num?)?.toInt(),
      productionYear: (json['ProductionYear'] as num?)?.toInt(),
      communityRating: (json['CommunityRating'] as num?)?.toDouble(),
      officialRating: json['OfficialRating']?.toString(),
      overview: json['Overview']?.toString(),
      genres: genresRaw.map((e) => e.toString()).toList(),
      runTimeTicks: (json['RunTimeTicks'] as num?)?.toInt(),
      playbackPositionTicks:
          (userData['PlaybackPositionTicks'] as num?)?.toInt() ?? 0,
      played: userData['Played'] as bool? ?? false,
      isFavorite: userData['IsFavorite'] as bool? ?? false,
      playedPercentage: (userData['PlayedPercentage'] as num?)?.toDouble(),
      primaryImageTag: imageTags['Primary']?.toString(),
      backdropImageTag:
          backdrops.isNotEmpty ? backdrops.first.toString() : null,
      parentBackdropItemId: json['ParentBackdropItemId']?.toString(),
      parentBackdropImageTag: parentBackdrops.isNotEmpty
          ? parentBackdrops.first.toString()
          : null,
      seriesPrimaryImageTag: json['SeriesPrimaryImageTag']?.toString(),
      chapters: chaptersRaw
          .whereType<Map<String, dynamic>>()
          .map(EmbyChapter.fromJson)
          .toList(),
      mediaSources: sourcesRaw
          .whereType<Map<String, dynamic>>()
          .map(EmbyMediaSource.fromJson)
          .toList(),
    );
  }
}

class ResolvedPlayback {
  final EmbyItem item;
  final String playSessionId;
  final EmbyMediaSource mediaSource;
  final String streamUrl;
  final Map<String, String> headers;
  final List<EmbyMediaStream> externalSubtitles;

  const ResolvedPlayback({
    required this.item,
    required this.playSessionId,
    required this.mediaSource,
    required this.streamUrl,
    required this.headers,
    this.externalSubtitles = const [],
  });
}

class PlayerSettingsModel {
  final String hwdec; // auto-safe | d3d11va | no
  final int seekStepSeconds;
  final double longPressSpeed;
  final bool danmakuEnabled;
  final double danmakuOpacity;
  final double danmakuFontSize;
  final double danmakuSpeed;
  final double danmakuArea;

  const PlayerSettingsModel({
    this.hwdec = 'auto-safe',
    this.seekStepSeconds = 10,
    this.longPressSpeed = 2.0,
    this.danmakuEnabled = true,
    this.danmakuOpacity = 0.88,
    this.danmakuFontSize = 24.0,
    this.danmakuSpeed = 1.0,
    this.danmakuArea = 0.75,
  });

  PlayerSettingsModel copyWith({
    String? hwdec,
    int? seekStepSeconds,
    double? longPressSpeed,
    bool? danmakuEnabled,
    double? danmakuOpacity,
    double? danmakuFontSize,
    double? danmakuSpeed,
    double? danmakuArea,
  }) {
    return PlayerSettingsModel(
      hwdec: hwdec ?? this.hwdec,
      seekStepSeconds: seekStepSeconds ?? this.seekStepSeconds,
      longPressSpeed: longPressSpeed ?? this.longPressSpeed,
      danmakuEnabled: danmakuEnabled ?? this.danmakuEnabled,
      danmakuOpacity: danmakuOpacity ?? this.danmakuOpacity,
      danmakuFontSize: danmakuFontSize ?? this.danmakuFontSize,
      danmakuSpeed: danmakuSpeed ?? this.danmakuSpeed,
      danmakuArea: danmakuArea ?? this.danmakuArea,
    );
  }

  Map<String, dynamic> toJson() => {
        'hwdec': hwdec,
        'seekStepSeconds': seekStepSeconds,
        'longPressSpeed': longPressSpeed,
        'danmakuEnabled': danmakuEnabled,
        'danmakuOpacity': danmakuOpacity,
        'danmakuFontSize': danmakuFontSize,
        'danmakuSpeed': danmakuSpeed,
        'danmakuArea': danmakuArea,
      };

  factory PlayerSettingsModel.fromJson(Map<String, dynamic> json) {
    return PlayerSettingsModel(
      hwdec: json['hwdec']?.toString() ?? 'auto-safe',
      seekStepSeconds: (json['seekStepSeconds'] as num?)?.toInt() ?? 10,
      longPressSpeed: (json['longPressSpeed'] as num?)?.toDouble() ?? 2.0,
      danmakuEnabled: json['danmakuEnabled'] as bool? ?? true,
      danmakuOpacity: (json['danmakuOpacity'] as num?)?.toDouble() ?? 0.88,
      danmakuFontSize: (json['danmakuFontSize'] as num?)?.toDouble() ?? 24.0,
      danmakuSpeed: (json['danmakuSpeed'] as num?)?.toDouble() ?? 1.0,
      danmakuArea: (json['danmakuArea'] as num?)?.toDouble() ?? 0.75,
    );
  }
}
