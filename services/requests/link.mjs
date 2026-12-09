// Kino requests: links the download programs together (docs/design/requests-contract.md).
// Idempotent: run it again any time, it only adds what is missing. Zero dependencies, Node 24.
//   - qBittorrent: first settings (downloads folder, VPN interface only, no password inside Docker),
//     sharing stopped after the days chosen in Administration › Téléchargements (2 by default)
//   - Radarr / Sonarr: library folders, qBittorrent as download client, server library refresh,
//     Sonarr's season folders (« Saison 01 »), Radarr's profiles open to every language
//   - Prowlarr: sends its indexers to Radarr and Sonarr
// Keys are read from each program's own config file and are never printed.
import { access, chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createReader } from "../keys/stored.mjs";

const STACK = process.env.KINO_STACK_DIR || "/stack";
const MEDIA = "/media";
const DOWNLOADS = `${MEDIA}/Telechargements`;
const QBIT = { host: "gluetun", port: 8085 };
export const APPS = {
  radarr: { url: "http://radarr:7878", api: "/api/v3", root: `${MEDIA}/Film`, category: "radarr", categoryField: "movieCategory" },
  sonarr: { url: "http://sonarr:8989", api: "/api/v3", root: `${MEDIA}/serie`, category: "sonarr", categoryField: "tvCategory" },
};
const PROWLARR = { url: "http://prowlarr:9696", api: "/api/v1" };
// The server key saved in Kino (Administration › Clés et services) wins over docker/.env.
const readKeys = createReader();
const SERVER = {
  host: "kino",
  port: 8096,
  get apiKey() { return readKeys().kino || process.env.KINO_API_KEY || ""; },
};
const NAME = "Kino";
const ANY_LANGUAGE = { id: -1, name: "Any" };
const HTTP_TIMEOUT_MS = 20_000;
export const DEFAULT_SEEDING_DAYS = 2;   // a finished download is shared 2 days unless chosen otherwise
const STOP_TORRENT = 0;                    // qBittorrent's « stop » once the limit is reached
const DAY_MINUTES = 24 * 60;

const log = (msg) => console.log(`link: ${msg}`);

/** The API key in a Servarr config.xml (Radarr, Sonarr, Prowlarr). */
export function apiKeyOf(xml) {
  const match = /<ApiKey>([^<]+)<\/ApiKey>/.exec(xml);
  if (!match) throw new Error("no ApiKey in config.xml");
  return match[1].trim();
}

/** A schema from /downloadclient/schema or /notification/schema with its fields set by name. */
export function withFields(schema, values) {
  return {
    ...schema,
    fields: schema.fields.map((f) => (f.name in values ? { ...f, value: values[f.name] } : f)),
  };
}

async function readKey(app) {
  return apiKeyOf(await readFile(path.join(STACK, app, "config.xml"), "utf8"));
}

function client(base, key) {
  return async (method, route, body, timeoutMs = HTTP_TIMEOUT_MS) => {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: { "X-Api-Key": key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const text = await res.text();
      throw Object.assign(new Error(`${method} ${route}: HTTP ${res.status} ${text.slice(0, 300)}`), { status: res.status, body: text.slice(0, 4000) });
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  };
}

/** A caller of Radarr's or Sonarr's API (id: radarr | sonarr), its key read from its own config file. */
export async function appClient(id) {
  return client(`${APPS[id].url}${APPS[id].api}`, await readKey(id));
}

/** A caller of Prowlarr's API, its key read from its own config file. */
export async function prowlarrClient() {
  return client(`${PROWLARR.url}${PROWLARR.api}`, await readKey("prowlarr"));
}

// ---------- qBittorrent ----------

/**
 * Calls qBittorrent's Web API (no password inside Docker: see QBIT_CONF). A form body makes it a POST.
 * @returns {Promise<any>} parsed JSON, or the text (« Ok. ») when it is not JSON
 */
export async function qbitCall(route, form) {
  const res = await fetch(`http://${QBIT.host}:${QBIT.port}/api/v2${route}`, {
    method: form ? "POST" : "GET",
    body: form ? new URLSearchParams(form) : undefined,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`qBittorrent ${route}: HTTP ${res.status}`), { status: res.status });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return text; }
}

/** Uploads raw .torrent bytes directly to qBittorrent in `category` (immune to VPN DNS quirks). */
export async function qbitUploadTorrent(bytes, category, filename = "pack.torrent") {
  const form = new FormData();
  form.append("torrents", new Blob([bytes], { type: "application/x-bittorrent" }), filename);
  if (category) form.append("category", category);
  const res = await fetch(`http://${QBIT.host}:${QBIT.port}/api/v2/torrents/add`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`qBittorrent /torrents/add: HTTP ${res.status}`), { status: res.status });
  return res.text();
}

const QBIT_CONF = `[BitTorrent]
Session\\DefaultSavePath=${DOWNLOADS}
Session\\TempPathEnabled=true
Session\\TempPath=${DOWNLOADS}/en-cours
Session\\Interface=tun0
Session\\InterfaceName=tun0

[Preferences]
WebUI\\Port=${QBIT.port}
WebUI\\AuthSubnetWhitelistEnabled=true
WebUI\\AuthSubnetWhitelist=172.16.0.0/12, 192.168.65.0/24, 127.0.0.1/32
WebUI\\LocalHostAuth=false
WebUI\\HostHeaderValidation=false
`;

/** First settings of qBittorrent, written only before its first start (it keeps its own file after). */
async function seedQbittorrent() {
  const file = path.join(STACK, "qbittorrent", "qBittorrent", "qBittorrent.conf");
  try {
    await access(file);
    log("qBittorrent: settings already there, kept");
  } catch {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, QBIT_CONF);
    log("qBittorrent: first settings written (downloads folder, VPN only)");
  }
  // This script runs as root; qBittorrent, Radarr and Sonarr do not: the folder must stay writable by them.
  const inProgress = `${DOWNLOADS}/en-cours`;
  await mkdir(inProgress, { recursive: true });
  await chmod(inProgress, 0o777);
}

const VPN_STATES = ["connected", "firewalled", "disconnected"];

/** How qBittorrent reaches the outside, through the VPN: one of VPN_STATES, or null when it does not answer. */
export async function vpnState() {
  try {
    const res = await fetch(`http://${QBIT.host}:${QBIT.port}/api/v2/transfer/info`, { signal: AbortSignal.timeout(5_000) });
    const info = res.ok ? await res.json() : null;
    return VPN_STATES.includes(info?.connection_status) ? info.connection_status : null;
  } catch {
    return null;
  }
}

/**
 * qBittorrent stops sharing a finished download after 2 days. Radarr and Sonarr then take it out of
 * qBittorrent and of the downloads folder; the library keeps its own copy (a hard link, no space lost).
 * Skipped quietly while qBittorrent waits for the VPN: the next run sets it.
 */
/** qBittorrent's settings for sharing `days` days, then stopping (0: no limit, shared until removed by hand). */
export function seedingPrefs(days) {
  return days > 0
    ? { max_seeding_time_enabled: true, max_seeding_time: days * DAY_MINUTES, max_ratio_act: STOP_TORRENT }
    : { max_seeding_time_enabled: false };
}

/** Sets qBittorrent's sharing time (it applies to the files already shared too). Resolves whether it is set. */
export async function ensureSeedingLimit(days = DEFAULT_SEEDING_DAYS) {
  const wanted = seedingPrefs(days);
  const said = days > 0 ? `after ${days} day(s)` : "never (no limit)";
  try {
    const prefs = await qbitCall("/app/preferences");
    if (Object.entries(wanted).every(([k, v]) => prefs?.[k] === v)) {
      log(`qBittorrent: sharing already stops ${said}`);
      return true;
    }
    await qbitCall("/app/setPreferences", { json: JSON.stringify(wanted) });
    log(`qBittorrent: sharing now stops ${said}`);
    return true;
  } catch (err) {
    log(`qBittorrent: sharing limit not set yet (${err.message}); next run`);
    return false;
  }
}

// ---------- Radarr / Sonarr ----------

async function ensureRoot(call, root) {
  const roots = await call("GET", "/rootfolder");
  if (roots.some((r) => r.path.replace(/\/$/, "") === root)) return log(`${root}: library folder already there`);
  await call("POST", "/rootfolder", { path: root });
  log(`${root}: library folder added`);
}

/**
 * qBittorrent as download client. It is saved switched off (Radarr and Sonarr test a client only
 * when it is on, and qBittorrent waits for the VPN), then switched on at the first run where it answers.
 */
async function ensureDownloadClient(call, app) {
  const existing = (await call("GET", "/downloadclient")).find((c) => c.name === `${NAME} qBittorrent`);
  let current = existing;
  if (!current) {
    const schema = (await call("GET", "/downloadclient/schema")).find((s) => s.implementation === "QBittorrent");
    current = await call("POST", "/downloadclient", withFields(
      { ...schema, name: `${NAME} qBittorrent`, enable: false, priority: 1, removeCompletedDownloads: true, removeFailedDownloads: true },
      { host: QBIT.host, port: QBIT.port, useSsl: false, username: "", password: "", [app.categoryField]: app.category },
    ));
    log(`${app.category}: qBittorrent added`);
  }
  if (current.enable) return log(`${app.category}: qBittorrent linked and on`);
  try {
    await call("PUT", `/downloadclient/${current.id}`, { ...current, enable: true });
    log(`${app.category}: qBittorrent switched on`);
  } catch {
    log(`${app.category}: qBittorrent does not answer yet (it starts once the VPN key is in .env); it will be switched on at the next start`);
  }
}

const DELETE_EVENTS = ["onMovieFileDelete", "onMovieDelete", "onEpisodeFileDelete", "onSeriesDelete"];

/**
 * The notification, also sent when Radarr / Sonarr see a file or a title deleted (by hand included, at their
 * next look at the folder), so the server drops it from the library. Only the events this program supports.
 */
export function withDeleteEvents(notification) {
  return DELETE_EVENTS.reduce((n, event) => {
    const supported = n[`supports${event[0].toUpperCase()}${event.slice(1)}`];
    return event in n && supported !== false ? { ...n, [event]: true } : n;
  }, notification);
}

const syncedServerKey = new Map();

async function ensureServerRefresh(call, app) {
  if (!SERVER.apiKey) return log(`${app.category}: no KINO_API_KEY, the server library will be refreshed by Kino instead`);
  const mine = (await call("GET", "/notification")).find((n) => n.name === `${NAME} serveur`);
  if (mine) {
    const withEvents = withDeleteEvents(mine);
    const needsEvents = DELETE_EVENTS.some((e) => withEvents[e] !== mine[e]);
    const needsKey = syncedServerKey.get(app.category) !== SERVER.apiKey;
    if (!needsEvents && !needsKey) return log(`${app.category}: server refresh already set`);
    await call("PUT", `/notification/${mine.id}?forceSave=true`, withFields(withEvents, { apiKey: SERVER.apiKey }));
    syncedServerKey.set(app.category, SERVER.apiKey);
    return log(`${app.category}: server refresh updated`);
  }
  const schema = (await call("GET", "/notification/schema")).find((s) => s.implementation === "MediaBrowser");
  const body = withFields(
    withDeleteEvents({ ...schema, name: `${NAME} serveur`, onDownload: true, onUpgrade: true, onRename: true }),
    { host: SERVER.host, port: SERVER.port, useSsl: false, apiKey: SERVER.apiKey, notify: false, updateLibrary: true },
  );
  await call("POST", "/notification?forceSave=true", body);
  syncedServerKey.set(app.category, SERVER.apiKey);
  log(`${app.category}: the server refreshes its library after each import and deletion`);
}

/** Sonarr: episodes in « Saison 01 » folders, files named with their S01E02 code. */
async function ensureSeasonFolders(call) {
  const naming = await call("GET", "/config/naming");
  const wanted = { ...naming, renameEpisodes: true, seasonFolderFormat: "Saison {season:00}" };
  if (naming.renameEpisodes && naming.seasonFolderFormat === wanted.seasonFolderFormat) return log("sonarr: season folders already set");
  await call("PUT", `/config/naming/${naming.id ?? 1}`, wanted);
  log("sonarr: episodes filed in « Saison NN » folders");
}

/**
 * Radarr: every quality profile accepts any language. Its default (« Original ») refuses MULTI and
 * VF releases of foreign films; Kino ranks French audio first itself (sources.mjs).
 */
async function ensureAnyLanguage(call) {
  const profiles = await call("GET", "/qualityprofile");
  const wrong = profiles.filter((p) => p.language && p.language.id !== ANY_LANGUAGE.id);
  for (const profile of wrong) await call("PUT", `/qualityprofile/${profile.id}`, { ...profile, language: ANY_LANGUAGE });
  log(wrong.length ? `radarr: ${wrong.length} quality profiles now accept any language` : "radarr: quality profiles already accept any language");
}

// ---------- Prowlarr ----------

async function ensureProwlarrApp(call, name, app, appKey) {
  const existing = await call("GET", "/applications");
  if (existing.some((a) => a.implementation === name)) return log(`prowlarr: ${name} already linked`);
  const schema = (await call("GET", "/applications/schema")).find((s) => s.implementation === name);
  const body = withFields(
    { ...schema, name, syncLevel: "fullSync" },
    { prowlarrUrl: PROWLARR.url, baseUrl: app.url, apiKey: appKey },
  );
  await call("POST", "/applications", body);
  log(`prowlarr: sends its indexers to ${name}`);
}

export async function linkStack({ seedingDays = DEFAULT_SEEDING_DAYS } = {}) {
  await seedQbittorrent();
  await ensureSeedingLimit(seedingDays);
  const keys = {};
  for (const [id, app] of Object.entries(APPS)) {
    keys[id] = await readKey(id);
    const call = client(`${app.url}${app.api}`, keys[id]);
    await ensureRoot(call, app.root);
    await ensureDownloadClient(call, app);
    await ensureServerRefresh(call, app);
    if (id === "sonarr") await ensureSeasonFolders(call);
    if (id === "radarr") await ensureAnyLanguage(call);
  }
  const prowlarr = client(`${PROWLARR.url}${PROWLARR.api}`, await readKey("prowlarr"));
  await ensureProwlarrApp(prowlarr, "Radarr", APPS.radarr, keys.radarr);
  await ensureProwlarrApp(prowlarr, "Sonarr", APPS.sonarr, keys.sonarr);
  log("done");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  linkStack().catch((err) => {
    console.error(`link: ${err.message}`);
    process.exitCode = 1;
  });
}
