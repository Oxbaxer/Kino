// Kino: video playback against a Kino / Jellyfin server.
// Asks the server how to play a title (direct or transcoded), reports progress so resume points
// and "watched" status stay in sync, and loads hls.js when the browser cannot play HLS natively.
(function () {
  'use strict';

  const { t } = window.KinoI18n;

  // Must match jellyfin.js: the access token is bound to this client, version and device.
  const CLIENT = 'Kino';
  const VERSION = '0.1.0';
  const DEVICE_KEY = 'kino-device';

  const TICKS_PER_SECOND = 10000000; // 1 tick = 100 ns
  const DEFAULT_MAX_BITRATE = 120000000;
  const STEREO = 2;
  // The owner's « Qualité maximale de lecture » (features.js playMaxQuality) as a picture width.
  const MAX_WIDTHS = { 1080: 1920, 720: 1280 };
  const SURROUND = 6;

  const HLS_VERSION = '1.7.4';
  const HLS_URL = `https://cdn.jsdelivr.net/npm/hls.js@${HLS_VERSION}/dist/hls.min.js`;
  // sha384 of the file above; its sha256 matches the hash jsDelivr publishes for this version.
  const HLS_INTEGRITY = 'sha384-p9vgU/7IYJWd3I4STrtqxqR/2cAQlhIX7D/HrTnIMEjjcUox165b7se7sxmm3zDg';

  const MIME_TYPES = {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', ts: 'video/mp2t',
  };
  const HLS_MIME = 'application/x-mpegURL';

  const LANG_CODES = {
    fra: 'fr', fre: 'fr', eng: 'en', ger: 'de', deu: 'de', spa: 'es', ita: 'it', jpn: 'ja', kor: 'ko',
    chi: 'zh', zho: 'zh', por: 'pt', rus: 'ru', dut: 'nl', nld: 'nl', swe: 'sv', dan: 'da', nor: 'no',
    fin: 'fi', pol: 'pl', ara: 'ar', hin: 'hi', heb: 'he', tur: 'tr', gre: 'el', ell: 'el', cze: 'cs', ces: 'cs',
  };
  const AUDIO_CODECS = {
    ac3: 'Dolby Digital', eac3: 'Dolby Digital+', truehd: 'Dolby TrueHD', dts: 'DTS', aac: 'AAC',
    flac: 'FLAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', pcm_s16le: 'PCM', pcm_s24le: 'PCM',
  };
  const SUBTITLE_CODECS = {
    subrip: 'SRT', srt: 'SRT', ass: 'ASS', ssa: 'SSA', webvtt: 'VTT', vtt: 'VTT', mov_text: 'Texte',
    pgssub: 'PGS', dvdsub: 'DVD', dvbsub: 'DVB', vobsub: 'VobSub',
  };
  const CHANNEL_LABELS = { 1: t('Mono'), 2: t('Stéréo'), 6: '5.1', 8: '7.1' };
  const IMAGE_SUBTITLES = ['pgssub', 'pgs', 'dvdsub', 'dvbsub', 'vobsub', 'sub'];
  const PLAYBACK_ERRORS = {
    NotAllowed: t('Le serveur n’autorise pas la lecture de ce titre pour ce compte.'),
    NoCompatibleStream: t('Aucun flux compatible avec cet appareil n’a pu être préparé.'),
    RateLimitExceeded: t('Le débit maximal autorisé par le serveur est dépassé.'),
  };

  // ---------- Session and requests (minimal equivalents of jellyfin.js internals) ----------

  class ServerError extends Error {
    constructor(message, kind) { super(message); this.kind = kind; }
  }

  function deviceId() {
    try {
      const saved = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null');
      if (typeof saved === 'string') return saved;
    } catch { /* storage unavailable */ }
    return 'kino-navigateur';
  }

  /** The signed-in session, or a ServerError if there is none. */
  function session() {
    const s = window.KinoServer?.current();
    if (!s) throw new ServerError(t('Connecte-toi à ton serveur pour lancer la lecture.'), 'auth');
    return s;
  }

  function deviceName() {
    if (window.KinoNative?.isTv?.()) return 'Kino TV';
    if (window.KinoNative?.isNativePlayerAvailable?.()) return 'Kino Android';
    return 'Navigateur';
  }

  function authHeader(token) {
    return `MediaBrowser Client="${CLIENT}", Device="${deviceName()}", DeviceId="${deviceId()}", Version="${VERSION}", Token="${token}"`;
  }

  async function request(path, { method = 'GET', body, keepalive = false } = {}) {
    const s = session();
    let res;
    try {
      res = await fetch(`${s.url}${path}`, {
        method,
        keepalive,
        headers: { Authorization: authHeader(s.token), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ServerError(t('Impossible de joindre le serveur. Vérifie qu’il est bien démarré.'), 'network');
    }
    if (res.status === 401) throw new ServerError(t('Session refusée par le serveur.'), 'auth');
    if (!res.ok) throw new ServerError(t('Le serveur a répondu par une erreur ({status}).', { status: res.status }), 'server');
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  /**
   * Turns a server-relative URL into an absolute one carrying the access token.
   * Uses the "ApiKey" parameter: "api_key" is ignored unless the server enables legacy authorization.
   */
  function absoluteUrl(pathOrUrl) {
    const s = session();
    const isAbsolute = /^https?:\/\//i.test(pathOrUrl);
    const u = new URL(isAbsolute ? pathOrUrl : `${s.url}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`);
    // Never hand the token to another host (an external subtitle or stream URL).
    if (u.origin !== new URL(s.url).origin) return u.href;
    if (!u.searchParams.has('ApiKey') && !u.searchParams.has('api_key')) u.searchParams.set('ApiKey', s.token);
    return u.href;
  }

  // ---------- Ticks ----------

  /** @param {number} ticks @returns {number} seconds */
  const ticksToSeconds = (ticks) => (Number(ticks) || 0) / TICKS_PER_SECOND;
  /** @param {number} seconds @returns {number} whole ticks */
  const secondsToTicks = (seconds) => Math.max(0, Math.round((Number(seconds) || 0) * TICKS_PER_SECOND));

  // ---------- Browser capabilities ----------

  function mseSupports(type) {
    try { return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type); } catch { return false; }
  }

  /** What this browser can decode, probed once. */
  function capabilities() {
    const hdr = typeof matchMedia === 'function' && matchMedia('(dynamic-range: high)').matches;
    return {
      hevc: mseSupports('video/mp4; codecs="hvc1.2.4.L153.B0"'),
      av1: mseSupports('video/mp4; codecs="av01.0.08M.08"'),
      vp9: mseSupports('video/mp4; codecs="vp09.00.10.08"') || mseSupports('video/webm; codecs="vp9"'),
      ac3: mseSupports('audio/mp4; codecs="ac-3"'),
      eac3: mseSupports('audio/mp4; codecs="ec-3"'),
      hdr,
    };
  }

  // ---------- Device profile ----------

  /** The widest picture the owner lets players get (admin « Lecture et conversion »); 0 for no limit. */
  function allowedWidth() {
    return MAX_WIDTHS[window.KinoFeatures?.option?.('playMaxQuality')] || 0;
  }

  /** A wider film is converted (scaled down) by the server; a narrower one plays as it is. */
  const widthLimit = (maxWidth) => (maxWidth ? [{ Condition: 'LessThanEqual', Property: 'Width', Value: String(maxWidth), IsRequired: false }] : []);

  function codecProfiles(caps, maxWidth = 0) {
    const hdrRanges = caps.hdr ? 'SDR|HDR10|HDR10Plus|HLG' : 'SDR';
    const range = (codec, value) => ({
      Type: 'Video', Codec: codec,
      Conditions: [{ Condition: 'EqualsAny', Property: 'VideoRangeType', Value: value, IsRequired: false }, ...widthLimit(maxWidth)],
    });
    return [
      {
        Type: 'Video', Codec: 'h264',
        Conditions: [
          { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
          { Condition: 'EqualsAny', Property: 'VideoRangeType', Value: 'SDR', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '52', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
          ...widthLimit(maxWidth),
        ],
      },
      range('hevc', hdrRanges), range('vp9', hdrRanges), range('av1', hdrRanges),
    ];
  }

  function transcodingProfiles(caps, maxChannels) {
    const hlsAudio = ['aac', ...(caps.ac3 ? ['ac3'] : []), ...(caps.eac3 ? ['eac3'] : [])].join(',');
    const hls = {
      Type: 'Video', Context: 'Streaming', Protocol: 'hls', MaxAudioChannels: String(maxChannels),
      MinSegments: '1', BreakOnNonKeyFrames: true,
    };
    if (caps.hevc) {
      return [{ ...hls, Container: 'mp4', VideoCodec: 'hevc,h264', AudioCodec: hlsAudio }];
    }
    return [{ ...hls, Container: 'ts', VideoCodec: 'h264', AudioCodec: hlsAudio }];
  }

  /** A DeviceProfile for a modern desktop or Android Chrome browser. */
  function deviceProfile(maxBitrate, maxWidth = 0) {
    const caps = capabilities();
    const maxChannels = caps.ac3 || caps.eac3 ? SURROUND : STEREO;
    const mp4Video = ['h264', ...(caps.hevc ? ['hevc'] : []), ...(caps.vp9 ? ['vp9'] : []), ...(caps.av1 ? ['av1'] : [])];
    const webmVideo = ['vp8', ...(caps.vp9 ? ['vp9'] : []), ...(caps.av1 ? ['av1'] : [])];
    const mp4Audio = ['aac', 'mp3', 'opus', 'flac', ...(caps.ac3 ? ['ac3'] : []), ...(caps.eac3 ? ['eac3'] : [])];
    return {
      Name: `${CLIENT} ${VERSION}`,
      MaxStreamingBitrate: maxBitrate,
      MaxStaticBitrate: maxBitrate,
      DirectPlayProfiles: [
        { Container: 'mp4,m4v', Type: 'Video', VideoCodec: mp4Video.join(','), AudioCodec: mp4Audio.join(',') },
        { Container: 'webm', Type: 'Video', VideoCodec: webmVideo.join(','), AudioCodec: 'vorbis,opus' },
      ],
      TranscodingProfiles: transcodingProfiles(caps, maxChannels),
      ContainerProfiles: [],
      CodecProfiles: codecProfiles(caps, maxWidth),
      SubtitleProfiles: [
        { Format: 'vtt', Method: 'External' },
        ...IMAGE_SUBTITLES.map((format) => ({ Format: format, Method: 'Encode' })),
      ],
    };
  }

  /**
   * A DeviceProfile for a Chromecast or a Google TV (Default Media Receiver). What every model plays:
   * H.264 up to 1080p in SDR, AAC / MP3 / Opus / FLAC sound; anything else is converted by the server (HLS).
   */
  function castProfile(maxBitrate, maxWidth = 0) {
    const width = Math.min(1920, maxWidth || 1920);
    return {
      Name: `${CLIENT} ${VERSION} Chromecast`,
      MaxStreamingBitrate: maxBitrate,
      MaxStaticBitrate: maxBitrate,
      DirectPlayProfiles: [
        { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac,mp3,opus,flac' },
        { Container: 'webm', Type: 'Video', VideoCodec: 'vp8,vp9', AudioCodec: 'vorbis,opus' },
      ],
      TranscodingProfiles: [{
        Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts', VideoCodec: 'h264', AudioCodec: 'aac,mp3',
        MaxAudioChannels: String(STEREO), MinSegments: '1', BreakOnNonKeyFrames: true,
      }],
      ContainerProfiles: [],
      CodecProfiles: [{
        Type: 'Video', Codec: 'h264',
        Conditions: [
          { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
          { Condition: 'EqualsAny', Property: 'VideoRangeType', Value: 'SDR', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '41', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'Width', Value: String(width), IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'Height', Value: String(Math.round((width * 9) / 16)), IsRequired: false },
        ],
      }],
      SubtitleProfiles: [
        { Format: 'vtt', Method: 'External' },
        ...IMAGE_SUBTITLES.map((format) => ({ Format: format, Method: 'Encode' })),
      ],
    };
  }

  /** Real MediaCodec capabilities reported by the Android app, with safe defaults (AAC stereo). */
  function nativeCapabilities() {
    const fallback = { tv: false, hevc: true, vp9: true, av1: false, ac3: false, eac3: false, hdr: true, maxAudioChannels: STEREO };
    try {
      const raw = window.KinoNative?.getCapabilities?.();
      if (!raw) return fallback;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { ...fallback, ...parsed };
    } catch {
      return fallback;
    }
  }

  /**
   * A DeviceProfile for Kino's native Android & Android TV app (Media3 ExoPlayer).
   * Only advertises audio/video codecs the device's MediaCodec actually decodes (preventing silent
   * EAC3/AC3 MKVs on phones: Jellyfin copies HEVC video untouched and converts only audio to AAC).
   */
  function nativeProfile(maxBitrate, maxWidth = 0, { forceHls = false, forceAac = false, caps = nativeCapabilities() } = {}) {
    const hdrRanges = caps.hdr ? 'SDR|HDR10|HDR10Plus|HLG|DOVI|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR' : 'SDR';
    const range = (codec) => ({
      Type: 'Video', Codec: codec,
      Conditions: [{ Condition: 'EqualsAny', Property: 'VideoRangeType', Value: hdrRanges, IsRequired: false }, ...widthLimit(maxWidth)],
    });
    const videoCodecs = ['h264', ...(caps.hevc ? ['hevc'] : []), ...(caps.vp9 ? ['vp9'] : []), ...(caps.av1 ? ['av1'] : [])];
    // A format is sent as it is when the box decodes it, or when the TV / amplifier accepts it over HDMI
    // (passthrough: ExoPlayer then sends it untouched, Dolby Atmos and lossless audio included).
    const pass = forceAac ? {} : (caps.passthrough || {});
    const allowAc3 = !forceAac && Boolean(caps.ac3 || pass.ac3);
    const allowEac3 = !forceAac && Boolean(caps.eac3 || pass.eac3);
    const allowTrueHd = Boolean(pass.truehd);
    const allowDts = Boolean(pass.dts || pass.dtshd);
    const audioCodecs = ['aac', 'mp3', 'opus', 'flac', 'vorbis', ...(allowAc3 ? ['ac3'] : []), ...(allowEac3 ? ['eac3'] : []),
      ...(allowTrueHd ? ['truehd'] : []), ...(allowDts ? ['dts'] : [])];
    const hlsAudio = ['aac', ...(allowAc3 ? ['ac3'] : []), ...(allowEac3 ? ['eac3'] : [])];
    const passChannels = allowAc3 || allowEac3 || allowTrueHd || allowDts ? Number(pass.channels) || 0 : 0;
    const maxCh = String(forceAac ? STEREO : Math.min(8, Math.max(caps.maxAudioChannels || STEREO, passChannels)));
    // Only plain DTS when the TV refuses DTS-HD: a DTS-HD MA or DTS:X track is converted instead of playing silent.
    const dtsLimit = allowDts && !pass.dtshd
      ? [{ Type: 'VideoAudio', Codec: 'dts', Conditions: [{ Condition: 'EqualsAny', Property: 'AudioProfile', Value: 'DTS|DTS-ES|DTS 96/24', IsRequired: false }] }]
      : [];
    const embedSubs = ['srt', 'subrip', 'ass', 'ssa', 'pgssub', 'pgs', 'dvdsub', 'vobsub'];
    const transcode = (!forceHls && caps.hevc)
      ? { Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'mp4', VideoCodec: 'hevc,h264', AudioCodec: hlsAudio.join(','), MaxAudioChannels: maxCh, MinSegments: '2', BreakOnNonKeyFrames: true }
      : { Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts', VideoCodec: 'h264', AudioCodec: 'aac', MaxAudioChannels: String(STEREO), MinSegments: '2', BreakOnNonKeyFrames: true };
    return {
      Name: `${CLIENT} ${VERSION} Android`,
      MaxStreamingBitrate: maxBitrate,
      MaxStaticBitrate: maxBitrate,
      DirectPlayProfiles: forceHls ? [] : [{
        Container: 'mkv,mp4,m4v,mov,webm,ts',
        Type: 'Video',
        VideoCodec: videoCodecs.join(','),
        AudioCodec: audioCodecs.join(','),
      }],
      TranscodingProfiles: [transcode],
      ContainerProfiles: [],
      CodecProfiles: [
        {
          Type: 'Video', Codec: 'h264',
          Conditions: [
            { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
            { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '52', IsRequired: false },
            ...widthLimit(maxWidth),
          ],
        },
        range('hevc'), range('vp9'), range('av1'),
        ...dtsLimit,
      ],
      SubtitleProfiles: forceHls
        ? [{ Format: 'vtt', Method: 'External' }, ...IMAGE_SUBTITLES.map((format) => ({ Format: format, Method: 'Encode' }))]
        : [{ Format: 'vtt', Method: 'External' }, ...embedSubs.map((format) => ({ Format: format, Method: 'Embed' }))],
    };
  }

  // ---------- Track labels ----------

  const langNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([window.KinoI18n.lang], { type: 'language' }) : null;
  function langName(code) {
    if (!code || code === 'und') return '';
    const short = LANG_CODES[code] || code;
    let name = short;
    try { name = langNames ? langNames.of(short) : short; } catch { /* unknown code: keep it */ }
    return name.charAt(0).toUpperCase() + name.slice(1);
  }

  function audioTrack(stream) {
    const channels = stream.Channels || 0;
    const label = [
      langName(stream.Language) || t('Piste inconnue'),
      AUDIO_CODECS[stream.Codec] || (stream.Codec || '').toUpperCase(),
      CHANNEL_LABELS[channels] || (channels ? t('{count} canaux', { count: channels }) : ''),
    ].filter(Boolean).join(' · ');
    return {
      index: stream.Index, label, lang: stream.Language || '', codec: stream.Codec || '', channels, isDefault: !!stream.IsDefault,
    };
  }

  /** Always requests subtitles from position 0 so VTT timestamps match video.currentTime on resume/seek. */
  function normalizeVttUrl(url) {
    return String(url || '').replace(/(\/Subtitles\/\d+\/)\d+(\/Stream\.)/i, '$10$2');
  }

  function subtitleTrack(stream) {
    const codec = (stream.Codec || '').toLowerCase();
    const isImage = stream.IsTextSubtitleStream === false || IMAGE_SUBTITLES.includes(codec);
    const extra = [stream.IsForced && t('forcés'), stream.IsHearingImpaired && t('SME')].filter(Boolean).join(', ');
    const base = [langName(stream.Language) || t('Sous-titres'), SUBTITLE_CODECS[codec] || codec.toUpperCase()]
      .filter(Boolean).join(' · ');
    const label = extra ? `${base} (${extra})` : base;
    const isExternal = stream.DeliveryMethod === 'External' && !!stream.DeliveryUrl;
    return {
      index: stream.Index, label, lang: stream.Language || '',
      isExternal, vttUrl: isExternal ? absoluteUrl(normalizeVttUrl(stream.DeliveryUrl)) : null,
      isDefault: !!stream.IsDefault, needsBurnIn: isImage || stream.DeliveryMethod === 'Encode',
    };
  }

  // ---------- Playback info ----------

  function playbackError(code) {
    return new ServerError(PLAYBACK_ERRORS[code] || t('Ce titre ne peut pas être lu sur cet appareil.'), 'playback');
  }

  function directUrl(itemId, source) {
    const params = new URLSearchParams({ Static: 'true', mediaSourceId: source.Id, deviceId: deviceId() });
    if (source.ETag) params.set('Tag', source.ETag);
    if (source.LiveStreamId) params.set('LiveStreamId', source.LiveStreamId);
    return absoluteUrl(`/Videos/${encodeURIComponent(itemId)}/stream.${source.Container}?${params}`);
  }

  /** Picks direct play or the server's transcoding URL for one media source. */
  function streamFor(itemId, source) {
    if (source.SupportsDirectPlay && MIME_TYPES[source.Container]) {
      return { mode: 'direct', url: directUrl(itemId, source), mimeType: MIME_TYPES[source.Container], isHls: false };
    }
    if (source.SupportsTranscoding && source.TranscodingUrl) {
      const isHls = source.TranscodingSubProtocol === 'hls';
      return {
        mode: 'transcode', url: absoluteUrl(source.TranscodingUrl), isHls,
        mimeType: isHls ? HLS_MIME : MIME_TYPES[source.TranscodingContainer] || 'video/mp4',
      };
    }
    return null;
  }

  function toChapters(item) {
    return (item?.Chapters || []).map((c) => ({ startTicks: c.StartPositionTicks || 0, name: c.Name || '' }));
  }

  /**
   * Asks the server how this browser should play a title.
   * @param {string} itemId
   * @param {{startTicks?: number, audioIndex?: number, subtitleIndex?: number, maxBitrate?: number,
   *   profile?: 'cast'}} [options] subtitleIndex -1 turns subtitles off; profile 'cast': for a Chromecast
   */
  async function getPlaybackInfo(itemId, options = {}) {
    // The version chosen on the film page (versions.js), unless the caller names one.
    const chosen = options.mediaSourceId ? '' : window.KinoVersions?.chosen(itemId) || '';
    if (!chosen) return playbackInfoOf(itemId, { ...options, mediaSourceId: options.mediaSourceId || itemId });
    try {
      return await playbackInfoOf(itemId, { ...options, mediaSourceId: chosen });
    } catch (err) {
      if (err?.kind === 'auth' || err?.kind === 'network') throw err;
      // That version is gone (file deleted or renamed): forgotten, the server's default plays.
      window.KinoVersions.choose(itemId, '');
      return playbackInfoOf(itemId, { ...options, mediaSourceId: itemId });
    }
  }

  async function playbackInfoOf(itemId, {
    startTicks = 0, audioIndex, subtitleIndex, mediaSourceId = itemId, maxBitrate = DEFAULT_MAX_BITRATE, profile,
  } = {}) {
    const s = session();
    const id = encodeURIComponent(itemId);
    const body = {
      // The server applies AudioStreamIndex / SubtitleStreamIndex only to the media source named here.
      UserId: s.userId, MediaSourceId: mediaSourceId, StartTimeTicks: startTicks, MaxStreamingBitrate: maxBitrate,
      DeviceProfile: profile === 'cast' ? castProfile(maxBitrate, allowedWidth())
        : profile === 'native' ? nativeProfile(maxBitrate, allowedWidth())
          : profile === 'native-aac' ? nativeProfile(maxBitrate, allowedWidth(), { forceAac: true })
            : profile === 'native-hls' ? nativeProfile(maxBitrate, allowedWidth(), { forceHls: true, forceAac: true })
              : deviceProfile(maxBitrate, allowedWidth()),
      EnableDirectPlay: true, EnableDirectStream: true, EnableTranscoding: true,
      AllowVideoStreamCopy: true, AllowAudioStreamCopy: true, AutoOpenLiveStream: true,
      AlwaysBurnInSubtitleWhenTranscoding: false,
      ...(audioIndex != null ? { AudioStreamIndex: audioIndex } : {}),
      ...(subtitleIndex != null ? { SubtitleStreamIndex: subtitleIndex } : {}),
    };
    const [res, item] = await Promise.all([
      request(`/Items/${id}/PlaybackInfo?userId=${encodeURIComponent(s.userId)}`, { method: 'POST', body }),
      // Chapters are optional: a failure here must not block playback.
      request(`/Items/${id}?userId=${encodeURIComponent(s.userId)}`).catch(() => null),
    ]);
    if (res?.ErrorCode) throw playbackError(res.ErrorCode);
    const source = res?.MediaSources?.[0];
    const stream = source && streamFor(itemId, source);
    if (!stream) throw playbackError(null);
    const streams = source.MediaStreams || [];
    return {
      itemId,
      playSessionId: res.PlaySessionId,
      mediaSourceId: source.Id,
      liveStreamId: source.LiveStreamId || null,
      ...stream,
      playMethod: stream.mode === 'direct' ? 'DirectPlay' : 'Transcode',
      audioTracks: streams.filter((st) => st.Type === 'Audio').map(audioTrack),
      subtitleTracks: streams.filter((st) => st.Type === 'Subtitle').map(subtitleTrack),
      durationTicks: source.RunTimeTicks || item?.RunTimeTicks || 0,
      // The file's own picture width, so the quality menu can say what « Auto » gives (4K, 1080p…).
      sourceWidth: streams.find((st) => st.Type === 'Video')?.Width || 0,
      chapters: toChapters(item),
    };
  }

  // ---------- Reporting ----------

  function reportBody(info, positionTicks, extra = {}) {
    return {
      ItemId: info.itemId, MediaSourceId: info.mediaSourceId, PlaySessionId: info.playSessionId,
      ...(info.liveStreamId ? { LiveStreamId: info.liveStreamId } : {}),
      PositionTicks: Math.max(0, Math.round(positionTicks || 0)),
      ...extra,
    };
  }

  /** Tells the server playback started (POST /Sessions/Playing). */
  function reportStart(info, positionTicks) {
    return request('/Sessions/Playing', {
      method: 'POST',
      body: reportBody(info, positionTicks, { CanSeek: true, IsPaused: false, PlayMethod: info.playMethod }),
    });
  }

  /** Periodic position report; drives the resume point (POST /Sessions/Playing/Progress). */
  function reportProgress(info, { positionTicks, isPaused = false, audioIndex, subtitleIndex } = {}) {
    return request('/Sessions/Playing/Progress', {
      method: 'POST',
      body: reportBody(info, positionTicks, {
        CanSeek: true, IsPaused: isPaused, PlayMethod: info.playMethod,
        ...(audioIndex != null ? { AudioStreamIndex: audioIndex } : {}),
        ...(subtitleIndex != null ? { SubtitleStreamIndex: subtitleIndex } : {}),
      }),
    });
  }

  /** Final report; the server marks the title watched past its threshold (POST /Sessions/Playing/Stopped). */
  function reportStopped(info, positionTicks) {
    return request('/Sessions/Playing/Stopped', {
      method: 'POST', keepalive: true, body: reportBody(info, positionTicks),
    });
  }

  /** Kills the server-side encoder for a play session (DELETE /Videos/ActiveEncodings). */
  function stopTranscode(playSessionId) {
    const params = new URLSearchParams({ deviceId: deviceId(), playSessionId });
    return request(`/Videos/ActiveEncodings?${params}`, { method: 'DELETE', keepalive: true });
  }

  // ---------- hls.js ----------

  /** True when this HLS stream needs hls.js because the video element cannot play it natively. */
  function needsHlsLibrary(info, video) {
    return !!info?.isHls && !video.canPlayType('application/vnd.apple.mpegurl');
  }

  let hlsPromise = null;
  /** Loads hls.js once from jsDelivr (pinned version, subresource integrity); resolves to window.Hls. */
  function loadHlsLibrary() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (hlsPromise) return hlsPromise;
    hlsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = HLS_URL;
      script.integrity = HLS_INTEGRITY;
      script.crossOrigin = 'anonymous';
      script.async = true;
      script.onload = () => (window.Hls ? resolve(window.Hls)
        : reject(new ServerError(t('Le lecteur vidéo n’a pas pu démarrer.'), 'player')));
      script.onerror = () => {
        hlsPromise = null;
        script.remove();
        reject(new ServerError(t('Impossible de charger le lecteur vidéo. Vérifie ta connexion à Internet.'), 'network'));
      };
      document.head.appendChild(script);
    });
    return hlsPromise;
  }

  window.KinoPlayback = {
    getPlaybackInfo, reportStart, reportProgress, reportStopped, stopTranscode,
    needsHlsLibrary, loadHlsLibrary, ticksToSeconds, secondsToTicks, ServerError, allowedWidth,
    nativeProfile, authHeader, normalizeVttUrl,
    // For downloads.js: a server address carrying the token (same server only), and this device's id.
    absoluteUrl, deviceId,
  };
})();
