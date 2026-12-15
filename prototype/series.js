// Kino prototype: the seasons and episodes of a series, from the Kino server.
// The pure part (episodes, order, what to watch next) works without a page, for the tests.
// Libraries are not always tidy: season folders with their own names (« Livre I »), bonus videos
// without numbers, file names as titles. Kino sorts them anyway: see toEpisode and normalize.
// API: window.KinoSeries = { askMoreHref, seasonsAsked, hasAllEpisodes, load(series), toEpisode, normalize, cleanName, seasonsOf, upNext, nextAfter, prevBefore, randomStart, randomNext, randomPrev, shuffled, label, toPlayable, resumeAtOf, resumeBySeries, withSeen, saveSeen, nextUpBySeries, sync }.
(function (root) {
  'use strict';

  const { t } = root.KinoI18n;
  const TICKS_PER_MINUTE = 600_000_000;
  const SPECIALS = 0;   // bonus videos: the server's season 0, and anything without a season number
  const GENERIC_SEASON = /^(season|saison|staffel|temporada|stagione)\s*\d+$/i;
  const EPISODE_CODE = /S\d{1,2}\s*E\d{1,3}/i;
  // A video filed in such a folder is a bonus, whatever number the server gave it.
  const BONUS_FOLDER = /^(bonus|extras?|suppl[ée]ments?|featurettes?|specials?|making[ -]of|interviews?)$/i;

  /** « Pilote_01 - Le Duel.mkv » → « Pilote 01 - Le Duel ». */
  const fileTitle = (file) => file.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();

  const label = (ep) => (ep.season === SPECIALS ? t('Bonus') : t('S{season} É{number}', { season: ep.season, number: ep.number }));

  /**
   * A readable title when the server kept the file name: « Kaamelott.S01E001.Heat » → « Heat »,
   * « …S04E01.Tous_les_Matins_du_Monde » → « Tous les Matins du Monde ». Other titles are kept.
   */
  function cleanName(name) {
    const text = String(name || '');
    const code = text.match(EPISODE_CODE);
    if (!code) return text.trim();
    return text.slice(code.index + code[0].length).replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** A server episode as Kino needs it. `base` is the server address, for the picture. */
  function toEpisode(item, base) {
    const tag = item.ImageTags?.Primary;
    const position = item.UserData?.PlaybackPositionTicks || 0;
    const played = Boolean(item.UserData?.Played);
    // A bonus folder wins over the server's numbers, and its file name over the title the server
    // matched it to (a pilot numbered 1 gets the title of the real episode 1).
    const dirs = String(item.Path || '').split(/[\\/]/);
    const file = dirs.pop() || '';
    const inBonus = dirs.some((d) => BONUS_FOLDER.test(d));
    return {
      id: item.Id,
      seriesId: item.SeriesId || '',
      seasonId: item.SeasonId || '',
      season: !inBonus && Number.isInteger(item.ParentIndexNumber) ? item.ParentIndexNumber : SPECIALS,
      number: Number.isInteger(item.IndexNumber) ? item.IndexNumber : 0,
      folder: item.SeasonName || '',   // the season as filed on disk, e.g. « Livre I »
      folderRank: Infinity,            // set by normalize, to keep bonus videos in the order of their folders
      name: inBonus && file ? fileTitle(file) : cleanName(item.Name),
      overview: item.Overview || '',
      runtime: Math.round((item.RunTimeTicks || 0) / TICKS_PER_MINUTE),
      runtimeTicks: item.RunTimeTicks || 0,
      positionTicks: played ? 0 : position,
      played,
      lastPlayed: Date.parse(item.UserData?.LastPlayedDate || '') || 0,
      image: tag ? `${base}/Items/${encodeURIComponent(item.Id)}/Images/Primary?tag=${encodeURIComponent(tag)}&fillWidth=480&quality=85` : null,
    };
  }

  /**
   * Fixes what the server guessed wrong in an untidy library: an episode whose season number differs
   * from the one most of its folder has (a bonus file named « …juin 2010 » read as season 20) is a
   * bonus. Returns new episodes; each knows the rank of its folder, for the order of bonus videos.
   */
  function normalize(episodes) {
    const counts = new Map();   // folder → Map(season → count)
    episodes.filter((ep) => ep.season !== SPECIALS).forEach((ep) => {
      const byFolder = counts.get(ep.folder) || new Map();
      byFolder.set(ep.season, (byFolder.get(ep.season) || 0) + 1);
      counts.set(ep.folder, byFolder);
    });
    const main = new Map([...counts].map(([folder, bySeason]) => [folder, [...bySeason].sort((a, b) => b[1] - a[1])[0][0]]));
    return episodes.map((ep) => {
      const usual = main.get(ep.folder);
      const stray = ep.season !== SPECIALS && usual != null && usual !== ep.season;
      return { ...ep, season: stray ? SPECIALS : ep.season, folderRank: usual ?? Infinity };
    });
  }

  /** Watching order: seasons in order, the bonus videos last, in the order of their folders. */
  function byOrder(a, b) {
    const sa = a.season === SPECIALS ? Infinity : a.season;
    const sb = b.season === SPECIALS ? Infinity : b.season;
    if (sa !== sb) return sa - sb;
    if (a.season === SPECIALS && a.folderRank !== b.folderRank) return a.folderRank - b.folderRank;
    return a.number - b.number || a.name.localeCompare(b.name, root.KinoI18n.locale, { numeric: true });
  }

  /** The name of a season: its folder name when it has one of its own (« Livre I »), else « Saison 2 ». */
  function seasonName(number, eps, names) {
    if (number === SPECIALS) return t('Bonus');
    const own = [eps.find((ep) => ep.folder)?.folder, names.get(number)].find((n) => n && !GENERIC_SEASON.test(n));
    return own || t('Saison {number}', { number });
  }

  /**
   * Episodes grouped by season, in watching order: [{ number, name, episodes }].
   * @param {object[]} episodes from toEpisode
   * @param {{IndexNumber?: number, Name?: string}[]} seasonItems the server's seasons, for their names
   */
  function seasonsOf(episodes, seasonItems = []) {
    const names = new Map(seasonItems.filter((s) => Number.isInteger(s.IndexNumber)).map((s) => [s.IndexNumber, s.Name]));
    const groups = new Map();
    [...episodes].sort(byOrder).forEach((ep) => groups.set(ep.season, [...(groups.get(ep.season) || []), ep]));
    return [...groups.entries()].map(([number, eps]) => ({ number, name: seasonName(number, eps, names), episodes: eps }));
  }

  const regular = (episodes) => {
    const main = episodes.filter((ep) => ep.season !== SPECIALS);
    return [...(main.length ? main : episodes)].sort(byOrder);
  };

  /** The episode after `id` in watching order (bonus episodes aside), or null. */
  function nextAfter(episodes, id) {
    const list = regular(episodes);
    const i = list.findIndex((ep) => ep.id === id);
    return i >= 0 ? list[i + 1] || null : null;
  }

  /** The episode before `id` in watching order (bonus episodes aside), or null. */
  function prevBefore(episodes, id) {
    const list = regular(episodes);
    const i = list.findIndex((ep) => ep.id === id);
    return i > 0 ? list[i - 1] : null;
  }

  /**
   * Random play, as { order, history, at }: `order` the episodes drawn at random (each once),
   * `history` those watched so far in this session, in that order, `at` the place of the current one.
   * @returns the state at the first of `order`
   */
  function randomStart(order) {
    return order.length ? { order, history: [order[0]], at: 0 } : null;
  }

  /**
   * « Suivant » in random play: an episode not watched yet in this session, never one seen before
   * (even after going back with « précédent »). Null once every episode has been watched.
   */
  function randomNext(state) {
    const fresh = state.order.find((ep) => !state.history.includes(ep));
    if (!fresh) return null;
    return { order: state.order, history: [...state.history, fresh], at: state.history.length };
  }

  /** « Précédent » in random play: the episode watched before the current one, or null. */
  function randomPrev(state) {
    return state.at > 0 ? { ...state, at: state.at - 1 } : null;
  }

  /**
   * What to watch now: { episode, mode } or null for a series without episodes.
   * mode: 'resume' (stopped in the middle), 'next' (the one after the last watched), 'start' (never
   * started), 'again' (all watched: from the first one).
   */
  function upNext(episodes) {
    const list = regular(episodes);
    if (!list.length) return null;
    const touched = list.filter((ep) => ep.lastPlayed || ep.played || ep.positionTicks)
      .sort((a, b) => b.lastPlayed - a.lastPlayed || byOrder(b, a));
    const last = touched[0];
    if (!last) return { episode: list[0], mode: 'start' };
    // Left before the end: that episode again (from where it stopped, if the server kept a point).
    if (!last.played) return { episode: last, mode: last.positionTicks ? 'resume' : 'next' };
    const next = list.slice(list.indexOf(last) + 1).find((ep) => !ep.played) || list.find((ep) => !ep.played);
    return next ? { episode: next, mode: 'next' } : { episode: list[0], mode: 'again' };
  }

  /**
   * The same episodes in a random order (Fisher–Yates), as a new list. `random` returns [0, 1),
   * like Math.random; the tests pass their own to get a known order.
   */
  function shuffled(list, random = Math.random) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** An episode in the shape the player takes for a title (player.js). */
  function toPlayable(series, ep) {
    return {
      id: ep.id,
      kind: 'episode',
      title: ep.name || label(ep),
      original: `${series.title} · ${label(ep)}`,
      year: '',
      dir: '_unknown',
      tech: null,
      color: series.color,
      runtime: ep.runtime,
      positionTicks: ep.positionTicks,
      progress: Math.round(ep.positionTicks / TICKS_PER_MINUTE),
      seriesId: series.id,
      // Audio and subtitle choices are remembered for the whole series, not episode by episode.
      trackKey: `series:${series.id}`,
      // The player updates the series' resume point (resumeAtOf) when it closes.
      episode: ep,
    };
  }

  /**
   * Where the viewer stopped in a series, for « Reprendre » on the home page:
   * { episodeId, season, number, label, name, positionTicks, runtimeTicks, lastPlayed }, or null
   * when the episode is not in progress (never started, or watched to the end).
   */
  function resumeAtOf(ep, positionTicks = ep.positionTicks, lastPlayed = ep.lastPlayed) {
    if (!positionTicks || ep.played) return null;
    return {
      episodeId: ep.id, season: ep.season, number: ep.number, label: label(ep), name: ep.name,
      positionTicks, runtimeTicks: ep.runtimeTicks, lastPlayed,
    };
  }

  /** From the server's list of episodes in progress: the last one of each series, as Map(seriesId → resumeAtOf). */
  function resumeBySeries(items, base) {
    const out = new Map();
    items.map((it) => toEpisode(it, base))
      .sort((a, b) => b.lastPlayed - a.lastPlayed)
      .forEach((ep) => {
        const at = ep.seriesId && !out.has(ep.seriesId) ? resumeAtOf(ep) : null;
        if (at) out.set(ep.seriesId, at);
      });
    return out;
  }

  /**
   * From the server's « next up » list (most recently watched series first): the next episode of each
   * series, as Map(seriesId → { episodeId, label, name, runtime, image, rank }). rank keeps the server
   * order; sync puts a series just watched first. Bonus videos are never « next ».
   */
  function nextUpBySeries(items, base) {
    const out = new Map();
    items.map((it) => toEpisode(it, base)).forEach((ep) => {
      if (!ep.seriesId || ep.season === SPECIALS || out.has(ep.seriesId)) return;
      out.set(ep.seriesId, {
        episodeId: ep.id, label: label(ep), name: ep.name, runtime: ep.runtime, image: ep.image, rank: out.size,
      });
    });
    return out;
  }

  /**
   * Asks the server again where the viewer is in a series (after watching or marking episodes) and
   * updates it in the library: resumeAt for « Reprendre », nextUp for « À suivre ».
   */
  async function sync(seriesId) {
    const server = root.KinoServer;
    const store = root.KinoStore;
    const { userId, url } = server.current();
    const user = encodeURIComponent(userId);
    const id = encodeURIComponent(seriesId);
    const [resume, next] = await Promise.all([
      server.api(`/UserItems/Resume?userId=${user}&ParentId=${id}&IncludeItemTypes=Episode&Fields=Path&Limit=20`),
      server.api(`/Shows/NextUp?userId=${user}&seriesId=${id}&Fields=Path&EnableResumable=false&EnableRewatching=false&Limit=1`),
    ]);
    const nextUp = nextUpBySeries(next?.Items || [], url).get(seriesId);
    const update = {
      resumeAt: resumeBySeries(resume?.Items || [], url).get(seriesId) || null,
      nextUp: nextUp ? { ...nextUp, rank: -Date.now() } : null,
    };
    store.setLibrary({
      directors: store.directors,
      films: store.films.map((f) => (f.id === seriesId ? { ...f, ...update } : f)),
    });
  }

  /**
   * The episodes with those of `ids` marked seen (or not), as a new list; the others are kept as they
   * are. Seen: no resume point, watched `now`. Not seen: as if never started, like the server does.
   */
  function withSeen(episodes, ids, seen, now = Date.now()) {
    const marked = new Set(ids);
    return episodes.map((ep) => (marked.has(ep.id)
      ? { ...ep, played: seen, positionTicks: 0, lastPlayed: seen ? now : 0 }
      : ep));
  }

  const SAVE_AT_ONCE = 6;   // requests sent together when a whole season is marked

  /** Marks episodes seen or not on the server, a few at a time. Throws the first failure. */
  async function saveSeen(ids, seen) {
    const server = root.KinoServer;
    const user = encodeURIComponent(server.current().userId);
    for (let i = 0; i < ids.length; i += SAVE_AT_ONCE) {
      await Promise.all(ids.slice(i, i + SAVE_AT_ONCE).map((id) =>
        server.api(`/UserPlayedItems/${encodeURIComponent(id)}?userId=${user}`, { method: seen ? 'POST' : 'DELETE' })));
    }
  }

  /** Seasons and episodes of a series from the server: { seasons, episodes }. */
  async function load(series) {
    const server = root.KinoServer;
    const { userId, url } = server.current();
    const id = encodeURIComponent(series.id);
    const user = encodeURIComponent(userId);
    const [seasonRes, episodeRes] = await Promise.all([
      server.api(`/Shows/${id}/Seasons?userId=${user}`),
      server.api(`/Shows/${id}/Episodes?userId=${user}&Fields=Overview,Path&EnableImageTypes=Primary&ImageTypeLimit=1`),
    ]);
    const episodes = normalize((episodeRes?.Items || []).filter((it) => it.LocationType !== 'Virtual').map((it) => toEpisode(it, url)));
    return { seasons: seasonsOf(episodes, seasonRes?.Items || []), episodes };
  }

  /**
   * The request page of a series of the library (pages-requests.js « Demander d'autres épisodes »),
   * or '' without a plain TMDb id. Pure, tested.
   * @param {{tmdbId?: string|number}} series
   */
/**
   * Whether the library already has every episode of a finished series, as TMDb counts them (its seasons with
   * at least one episode): then « Demander d'autres épisodes » has nothing to ask for. A series still running
   * may get more, so it never counts as complete. Pure, tested.
   * @param {{ airing?: boolean, seasons?: { number: number, episodes: number }[] }|null} details TMDb (requests service)
   * @param {{ season: number, number: number }[]} episodes the library's
   */
  function hasAllEpisodes(details, episodes) {
    const seasons = (details?.seasons || []).filter((x) => x.number > 0 && x.episodes > 0);
    if (!details || details.airing || !seasons.length) return false;
    const have = new Map();
    for (const ep of episodes || []) {
      if (ep.season > 0 && ep.number > 0) have.set(ep.season, (have.get(ep.season) || new Set()).add(ep.number));
    }
    return seasons.every((x) => (have.get(x.number)?.size || 0) >= x.episodes);
  }

  function askMoreHref(series) {
    const id = String(series?.tmdbId ?? '');
    return /^\d+$/.test(id) ? `#/decouvrir/tv/${id}` : '';
  }

  /**
   * The seasons a request asks for (pages-requests.js): the seasons ticked, whatever the radio says (ticking one
   * means « these »); none ticked: the whole series, or nothing (null) when « Certaines saisons » is chosen.
   * @param {'all'|'some'} scope @param {number[]} picked @returns {'all'|number[]|null}
   */
  function seasonsAsked(scope, picked) {
    const list = [...new Set(picked)].sort((a, b) => a - b);
    if (list.length) return list;
    return scope === 'all' ? 'all' : null;
  }

  root.KinoSeries = { askMoreHref, seasonsAsked, hasAllEpisodes, load, toEpisode, normalize, cleanName, seasonsOf, upNext, nextAfter, prevBefore, randomStart, randomNext, randomPrev, shuffled, label, toPlayable, resumeAtOf, resumeBySeries, withSeen, saveSeen, nextUpBySeries, sync };
})(typeof window !== 'undefined' ? window : globalThis);
