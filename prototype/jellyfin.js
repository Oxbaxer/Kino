// Kino: connection to a Kino / Jellyfin server.
// Signs in, loads the library and turns server items into the shape the pages use.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const CLIENT = 'Kino';
  const VERSION = '0.1.0';
  const SESSION_KEY = 'kino-server';
  const DEVICE_KEY = 'kino-device';
  const TICKS_PER_MINUTE = 600000000;
  const UHD_MIN_WIDTH = 3000;
  const HD_MIN_WIDTH = 1200;

  const COUNTRIES = {
    'United States': 'États-Unis', 'United States of America': 'États-Unis', USA: 'États-Unis', US: 'États-Unis',
    'United Kingdom': 'Royaume-Uni', UK: 'Royaume-Uni', England: 'Angleterre', Scotland: 'Écosse',
    France: 'France', Germany: 'Allemagne', Italy: 'Italie', Spain: 'Espagne', Japan: 'Japon',
    'South Korea': 'Corée du Sud', Korea: 'Corée du Sud', China: 'Chine', 'Hong Kong': 'Hong Kong',
    Canada: 'Canada', Belgium: 'Belgique', Switzerland: 'Suisse', Australia: 'Australie',
    'New Zealand': 'Nouvelle-Zélande', Mexico: 'Mexique', Brazil: 'Brésil', Argentina: 'Argentine',
    Sweden: 'Suède', Denmark: 'Danemark', Norway: 'Norvège', Finland: 'Finlande', Ireland: 'Irlande',
    Netherlands: 'Pays-Bas', Poland: 'Pologne', Russia: 'Russie', India: 'Inde', Iran: 'Iran', Taiwan: 'Taïwan',
  };
  // The server names countries in English: in English they are shown as they are, apart from these short forms.
  const ENGLISH_COUNTRIES = { USA: 'United States', US: 'United States', 'United States of America': 'United States', UK: 'United Kingdom', Korea: 'South Korea' };
  const countryName = (name) => (window.KinoI18n.lang === 'en' ? ENGLISH_COUNTRIES[name] || name : COUNTRIES[name] || name);
  const LANG_CODES = {
    fra: 'fr', fre: 'fr', eng: 'en', ger: 'de', deu: 'de', spa: 'es', ita: 'it', jpn: 'ja', kor: 'ko',
    chi: 'zh', zho: 'zh', por: 'pt', rus: 'ru', dut: 'nl', nld: 'nl', swe: 'sv', dan: 'da', nor: 'no',
    fin: 'fi', pol: 'pl', ara: 'ar', hin: 'hi', heb: 'he', tur: 'tr', gre: 'el', ell: 'el', cze: 'cs', ces: 'cs',
  };
  const AUDIO_CODECS = {
    ac3: 'Dolby Digital', eac3: 'Dolby Digital+', truehd: 'Dolby TrueHD', dts: 'DTS', aac: 'AAC',
    flac: 'FLAC', mp3: 'MP3', opus: 'Opus', pcm_s16le: 'PCM', pcm_s24le: 'PCM',
  };
  const RANGES = {
    HDR10: 'HDR10', HDR10Plus: 'HDR10+', HLG: 'HLG', DOVI: 'Dolby Vision',
    DOVIWithHDR10: 'Dolby Vision · HDR10', DOVIWithHLG: 'Dolby Vision · HLG', DOVIWithSDR: 'Dolby Vision',
  };
  const BASE83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

  // ---------- Session ----------

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  }
  function writeJSON(key, value) {
    try {
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value));
    } catch { /* storage unavailable: the session lasts until the page closes */ }
  }

  function deviceId() {
    const saved = readJSON(DEVICE_KEY);
    if (typeof saved === 'string') return saved;
    const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/[^\w-]/g, '');
    writeJSON(DEVICE_KEY, id);
    return id;
  }

  let session = null;
  function loadSession() {
    const s = readJSON(SESSION_KEY);
    session = s && typeof s.url === 'string' && typeof s.token === 'string' && typeof s.userId === 'string' ? s : null;
    return session;
  }
  const current = () => session;

  function deviceName() {
    if (window.KinoNative?.isTv?.()) return 'Kino TV';
    if (window.KinoNative?.isNativePlayerAvailable?.()) return 'Kino Android';
    return 'Navigateur';
  }

  function authHeader(token) {
    const parts = [`Client="${CLIENT}"`, `Device="${deviceName()}"`, `DeviceId="${deviceId()}"`, `Version="${VERSION}"`];
    if (token) parts.push(`Token="${token}"`);
    return `MediaBrowser ${parts.join(', ')}`;
  }

  /** Turns what the user typed ("192.168.1.20:8096", "http://nas/") into a clean base URL, or null. */
  function normalizeUrl(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    try {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
      return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
    } catch { return null; }
  }

  class ServerError extends Error {
    constructor(message, kind) { super(message); this.kind = kind; }
  }

  async function request(path, { method = 'GET', body, token = session?.token, base = session?.url } = {}) {
    let res;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: { Authorization: authHeader(token), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ServerError(t('Impossible de joindre le serveur à cette adresse. Vérifie qu’il est bien démarré.'), 'network');
    }
    if (res.status === 401) throw new ServerError(t('Session refusée par le serveur.'), 'auth');
    if (!res.ok) throw new ServerError(t('Le serveur a répondu par une erreur ({status}).', { status: res.status }), 'server');
    return res.status === 204 ? null : res.json();
  }

  async function signIn(address, username, password) {
    const url = normalizeUrl(address);
    if (!url) throw new ServerError(t('Adresse du serveur invalide.'), 'input');
    if (!username.trim()) throw new ServerError(t('Indique ton nom d’utilisateur.'), 'input');
    let info;
    try {
      info = await request('/System/Info/Public', { base: url, token: null });
    } catch (e) {
      throw e.kind === 'network' ? e : new ServerError(t('Cette adresse ne répond pas comme un serveur Kino.'), 'server');
    }
    let auth;
    try {
      auth = await request('/Users/AuthenticateByName', {
        method: 'POST', base: url, token: null, body: { Username: username.trim(), Pw: password },
      });
    } catch (e) {
      throw e.kind === 'auth' ? new ServerError(t('Nom d’utilisateur ou mot de passe incorrect.'), 'auth') : e;
    }
    session = {
      url, token: auth.AccessToken, userId: auth.User.Id, userName: auth.User.Name, serverName: info.ServerName || 'Kino',
      avatarTag: auth.User?.PrimaryImageTag || '',
      ...rights(auth.User.Policy),
    };
    writeJSON(SESSION_KEY, session);
    return session;
  }

  /**
   * What the user's rights (Jellyfin policy, set in the admin's « Utilisateurs ») let Kino offer them.
   * Missing fields count as allowed, as on the server.
   */
  function rights(policy) {
    return {
      isAdmin: Boolean(policy?.IsAdministrator),
      canDownload: policy?.EnableContentDownloading !== false,
      canWatchTogether: (policy?.SyncPlayAccess || 'CreateAndJoinGroups') !== 'None',
    };
  }

  /**
   * Re-reads the signed-in user (name, administrator rights) and saves it in the session.
   * isAdmin only decides what Kino shows: the server enforces the rights itself.
   */
  async function refreshMe() {
    if (!session) return null;
    const me = await request('/Users/Me');
    session = {
      ...session,
      userName: me?.Name || session.userName,
      avatarTag: me?.PrimaryImageTag || '',
      ...rights(me?.Policy),
    };
    writeJSON(SESSION_KEY, session);
    return session;
  }

  /** Primary avatar URL for the signed-in user, or '' when none is set on the server. */
  function userAvatarUrl(userId = session?.userId, tag = session?.avatarTag) {
    if (!session || !userId || !tag) return '';
    return `${session.url}/UserImage?userId=${encodeURIComponent(userId)}&tag=${encodeURIComponent(tag)}&maxWidth=256&quality=90`;
  }

  /** Uploads a metadata-stripped base64 image (image/jpeg or image/png) as the signed-in user's avatar. */
  async function uploadUserAvatar(base64Data, contentType = 'image/jpeg') {
    if (!session) throw new ServerError(t('Non connecté au serveur.'), 'auth');
    let res;
    try {
      res = await fetch(`${session.url}/UserImage?userId=${encodeURIComponent(session.userId)}`, {
        method: 'POST',
        headers: { Authorization: authHeader(session.token), 'Content-Type': contentType },
        body: base64Data,
      });
    } catch {
      throw new ServerError(t('Impossible de joindre le serveur pour enregistrer l’avatar.'), 'network');
    }
    if (!res.ok) throw new ServerError(t('Le serveur a refusé l’avatar ({status}).', { status: res.status }), 'server');
    await refreshMe().catch(() => {});
  }

  /** Removes the signed-in user's primary image on the server. */
  async function deleteUserAvatar() {
    if (!session) return;
    await request(`/UserImage?userId=${encodeURIComponent(session.userId)}`, { method: 'DELETE' });
    session = { ...session, avatarTag: '' };
    writeJSON(SESSION_KEY, session);
  }

  /** Authorization header of the current session, for callers that build their own requests (admin). */
  const authorization = () => authHeader(session?.token);

  async function signOut() {
    const s = session;
    session = null;
    writeJSON(SESSION_KEY, null);
    if (s) { try { await request('/Sessions/Logout', { method: 'POST', base: s.url, token: s.token }); } catch { /* already signed out */ } }
  }

  // ---------- Mapping server items to Kino titles ----------

  /** Average colour of a BlurHash (its first component), as #rrggbb. */
  function blurhashColor(hash) {
    if (typeof hash !== 'string' || hash.length < 6) return null;
    let v = 0;
    for (const ch of hash.slice(2, 6)) {
      const d = BASE83.indexOf(ch);
      if (d < 0) return null;
      v = v * 83 + d;
    }
    return `#${v.toString(16).padStart(6, '0')}`;
  }
  function inkFor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.55 ? '#141210' : '#f4efe6';
  }

  const langNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([window.KinoI18n.lang], { type: 'language' }) : null;
  function langName(code) {
    if (!code || code === 'und') return '';
    const short = LANG_CODES[code] || code;
    let name = short;
    try { name = langNames ? langNames.of(short) : short; } catch { /* unknown code: keep it */ }
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  const unique = (list) => [...new Set(list.filter(Boolean))];

  function techOf(streams, format) {
    const video = streams.find((s) => s.Type === 'Video');
    const edition = [
      { '4K': '4K UHD', BD: 'HD 1080p', DVD: 'SD' }[format],
      RANGES[video?.VideoRangeType],
      video?.Codec ? video.Codec.toUpperCase() : '',
    ].filter(Boolean).join(' · ');
    const audio = unique(streams.filter((s) => s.Type === 'Audio').map((s) => [
      langName(s.Language) || t('Piste'), s.ChannelLayout, AUDIO_CODECS[s.Codec] ? `(${AUDIO_CODECS[s.Codec]})` : '',
    ].filter(Boolean).join(' '))).join(' · ');
    const subs = unique(streams.filter((s) => s.Type === 'Subtitle').map((s) => langName(s.Language))).join(', ');
    return { edition: edition || t('Inconnue'), audio: audio || t('Inconnu'), subs: subs || t('Aucun') };
  }

  /**
   * Raw stream facts for badges and the facts block, without French labels:
   * { video: {width, height, codec, range, bitDepth} | null, audio: [{codec, profile, channels, layout, language, title}], subs: [language] }
   */
  function mediaOf(streams) {
    const v = streams.find((s) => s.Type === 'Video');
    return {
      video: v ? { width: v.Width || 0, height: v.Height || 0, codec: v.Codec || '', range: v.VideoRangeType || '', bitDepth: v.BitDepth || 0 } : null,
      audio: streams.filter((s) => s.Type === 'Audio').map((s) => ({
        codec: s.Codec || '', profile: s.Profile || '', channels: s.Channels || 0, layout: s.ChannelLayout || '',
        language: LANG_CODES[s.Language] || s.Language || '', title: s.DisplayTitle || s.Title || '',
      })),
      subs: unique(streams.filter((s) => s.Type === 'Subtitle').map((s) => LANG_CODES[s.Language] || s.Language)),
    };
  }

  function formatOf(streams) {
    const width = streams.find((s) => s.Type === 'Video')?.Width || 0;
    if (width >= UHD_MIN_WIDTH) return '4K';
    return width >= HD_MIN_WIDTH ? 'BD' : 'DVD';
  }

  function kindOf(item) {
    if (item.Type === 'Series') return 'serie';
    const genres = (item.Genres || []).map((g) => g.toLowerCase());
    if (genres.includes('animation')) return 'anim';
    if (genres.some((g) => g.startsWith('document'))) return 'doc';
    return 'film';
  }

  const UNKNOWN_DIRECTOR = { id: '_unknown', name: t('Réalisateur inconnu'), country: '', original: '', born: null, died: null, bio: '', regulars: [] };

  /** A cast or crew member of a title, with an absolute photo URL when the server has one. */
  function personOf(p, base) {
    return {
      id: p.Id, name: p.Name, type: p.Type, role: p.Role || '',
      image: p.PrimaryImageTag
        ? `${base}/Items/${encodeURIComponent(p.Id)}/Images/Primary?tag=${encodeURIComponent(p.PrimaryImageTag)}&fillHeight=300&quality=85` : null,
    };
  }

  function toTitle(item, base) {
    const streams = item.MediaStreams || [];
    const tag = item.ImageTags?.Primary;
    const color = blurhashColor(tag && item.ImageBlurHashes?.Primary?.[tag]) || '#3b3430';
    const people = item.People || [];
    const director = people.find((p) => p.Type === 'Director');
    // A series has no streams of its own: its quality comes from one of its episodes (withSeriesDetails).
    const format = item.Type === 'Series' ? '' : formatOf(streams);
    const position = item.UserData?.PlaybackPositionTicks || 0;
    const country = item.ProductionLocations?.[0];
    return {
      title: {
        id: item.Id,
        kind: kindOf(item),
        title: item.Name,
        original: item.OriginalTitle && item.OriginalTitle !== item.Name ? item.OriginalTitle : '',
        script: '',
        country: country ? countryName(country) : '',
        year: item.ProductionYear || (item.PremiereDate ? new Date(item.PremiereDate).getFullYear() : 0),
        yearEnd: item.EndDate ? new Date(item.EndDate).getFullYear() : null,
        genre: item.Genres?.[0] || '',
        runtime: Math.round((item.RunTimeTicks || 0) / TICKS_PER_MINUTE),
        dir: director ? director.Id : UNKNOWN_DIRECTOR.id,
        cast: people.filter((p) => p.Type === 'Actor').slice(0, 3).map((p) => p.Name),
        people: people.map((p) => personOf(p, base)),
        studios: (item.Studios || []).map((x) => x.Name),
        premiere: item.PremiereDate || null,
        imdbId: item.ProviderIds?.Imdb || '',
        tmdbId: item.ProviderIds?.Tmdb || '',
        motif: 'sun', color, ink: inkFor(color),
        format, owned: true,
        rating: item.OfficialRating || '',
        added: Date.parse(item.DateCreated) || 0,
        progress: position && !item.UserData?.Played ? Math.round(position / TICKS_PER_MINUTE) : 0,
        positionTicks: position && !item.UserData?.Played ? position : 0,
        seasons: item.Type === 'Series' ? item.ChildCount || 0 : 0,
        episodes: 0,
        synopsis: item.Overview || '',
        poster: tag ? `${base}/Items/${encodeURIComponent(item.Id)}/Images/Primary?tag=${encodeURIComponent(tag)}&fillHeight=900&quality=90` : null,
        // Wide image and title logo, used by the screensaver (screensaver.js).
        backdrop: item.BackdropImageTags?.[0]
          ? `${base}/Items/${encodeURIComponent(item.Id)}/Images/Backdrop/0?tag=${encodeURIComponent(item.BackdropImageTags[0])}&maxWidth=1920&quality=85` : null,
        logo: item.ImageTags?.Logo
          ? `${base}/Items/${encodeURIComponent(item.Id)}/Images/Logo?tag=${encodeURIComponent(item.ImageTags.Logo)}&maxWidth=800&quality=90` : null,
        tech: techOf(streams, format),
        genres: item.Genres || [],
        played: Boolean(item.UserData?.Played),
        lastPlayed: Date.parse(item.UserData?.LastPlayedDate || '') || 0,
        favorite: Boolean(item.UserData?.IsFavorite),
        playCount: item.UserData?.PlayCount || 0,
        media: mediaOf(streams),
      },
      director: director ? { ...UNKNOWN_DIRECTOR, id: director.Id, name: director.Name } : UNKNOWN_DIRECTOR,
    };
  }

  /** Loads every film and series the signed-in user can see, as { directors, films }. */
  async function loadLibrary() {
    const params = new URLSearchParams({
      userId: session.userId, Recursive: 'true', IncludeItemTypes: 'Movie,Series',
      Fields: 'Overview,Genres,People,OriginalTitle,DateCreated,MediaStreams,ChildCount,ProductionLocations,OfficialRating,Studios,PremiereDate,ProviderIds',
      EnableImageTypes: 'Primary,Backdrop,Logo', ImageTypeLimit: '1', SortBy: 'DateCreated', SortOrder: 'Descending',
    });
    const res = await request(`/Items?${params}`);
    const mapped = (res.Items || []).map((it) => toTitle(it, session.url));
    const directors = new Map(mapped.map((m) => [m.director.id, m.director]));
    return { directors: [...directors.values()], films: await withSeriesDetails(mapped.map((m) => m.title)) };
  }

  /** The streams of one episode of a series (its picture and sound), or [] when the server has none. */
  async function sampleStreams(seriesId) {
    const params = new URLSearchParams({
      userId: session.userId, ParentId: seriesId, Recursive: 'true', IncludeItemTypes: 'Episode',
      Limit: '1', Fields: 'MediaStreams',
    });
    const res = await request(`/Items?${params}`).catch(() => null);
    return res?.Items?.[0]?.MediaStreams || [];
  }

  /**
   * What a series needs beyond its own item: its quality (from one episode), the episode left in the
   * middle (« Reprendre ») and the next one to watch (« À suivre »). A failure here leaves the series as it was.
   */
  async function withSeriesDetails(titles) {
    const series = titles.filter((t) => t.kind === 'serie');
    if (!series.length || !window.KinoSeries) return titles;
    const user = encodeURIComponent(session.userId);
    const [resume, nextUp, ...samples] = await Promise.all([
      request(`/UserItems/Resume?userId=${user}&IncludeItemTypes=Episode&Fields=Path&Limit=200`).catch(() => null),
      request(`/Shows/NextUp?userId=${user}&Fields=Path&EnableResumable=false&EnableRewatching=false&Limit=200`).catch(() => null),
      ...series.map((s) => sampleStreams(s.id)),
    ]);
    const resumeAt = window.KinoSeries.resumeBySeries(resume?.Items || [], session.url);
    const next = window.KinoSeries.nextUpBySeries(nextUp?.Items || [], session.url);
    const streamsOf = new Map(series.map((s, i) => [s.id, samples[i]]));
    return titles.map((t) => {
      if (t.kind !== 'serie') return t;
      const streams = streamsOf.get(t.id);
      const format = streams.length ? formatOf(streams) : '';
      return {
        ...t, format, tech: techOf(streams, format), media: mediaOf(streams),
        resumeAt: resumeAt.get(t.id) || null,
        nextUp: next.get(t.id) || null,
      };
    });
  }

  /** Birth, death, birthplace and biography of a person, for the director page. */
  async function loadPerson(id) {
    const p = await request(`/Items/${encodeURIComponent(id)}?userId=${encodeURIComponent(session.userId)}`);
    const place = p.ProductionLocations?.[0] || '';
    const placeCountry = place.split(',').pop().trim();
    return {
      born: p.PremiereDate ? new Date(p.PremiereDate).getFullYear() : null,
      died: p.EndDate ? new Date(p.EndDate).getFullYear() : null,
      country: placeCountry ? countryName(placeCountry) : '',
      bio: p.Overview || '',
    };
  }

  /** Page of a title in the server's own web interface (used for playback until Kino has its player). */
  const webUrl = (id) => `${session.url}/web/#/details?id=${encodeURIComponent(id)}`;

  /**
   * Authenticated request for feature modules (film page, library…): path relative to the server,
   * returns parsed JSON or null (204). Throws ServerError {message (French), kind}.
   */
  const api = (path, { method = 'GET', body } = {}) => request(path, { method, body });

  /** A request without a session to a given server: its first-time setup (setup.js), before any account exists. */
  const requestAt = (base, path, { method = 'GET', body } = {}) => request(path, { method, body, base, token: null });

  window.KinoServer = {
    loadSession, current, normalizeUrl, signIn, signOut, refreshMe, authorization, loadLibrary, loadPerson, webUrl, blurhashColor,
    userAvatarUrl, uploadUserAvatar, deleteUserAvatar,
    api, deviceId, requestAt,
  };
})();
