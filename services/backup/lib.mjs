// Kino automatic backups: the pure choices (settings, when the next backup is due, which old ones to remove,
// where a backup's file is). Used by server.mjs, tested by backup.test.mjs. No network, no disk.
import path from "node:path";
import { HttpError } from "../keys/lib.mjs";

export const EVERY = Object.freeze({ day: 1, week: 7, month: 30 });
export const DEFAULTS = Object.freeze({ enabled: false, every: "week", keep: 4, hour: 3 });
const KEEP_MAX = 30;
const RETRY_MS = 60 * 60_000;            // after a failure, try again an hour later
const DAY_MS = 24 * 60 * 60_000;

/** The settings sent by the page: { enabled, every, keep }. Throws HttpError 400 on anything else. */
export function parseSettings(input, current = DEFAULTS) {
  if (!input || typeof input !== "object") throw new HttpError(400, "Réglages illisibles.");
  const enabled = input.enabled ?? current.enabled;
  const every = input.every ?? current.every;
  const keep = input.keep ?? current.keep;
  if (typeof enabled !== "boolean") throw new HttpError(400, "Choisis si la sauvegarde automatique est activée.");
  if (!Object.hasOwn(EVERY, every)) throw new HttpError(400, "Choisis chaque jour, chaque semaine ou chaque mois.");
  if (!Number.isInteger(keep) || keep < 1 || keep > KEEP_MAX) throw new HttpError(400, `Garde entre 1 et ${KEEP_MAX} sauvegardes.`);
  return { ...current, enabled, every, keep };
}

/** Saved settings from the state file, falling back to the defaults for anything missing or wrong. */
export function settingsOf(stored) {
  try {
    return parseSettings(stored || {}, DEFAULTS);
  } catch {
    return { ...DEFAULTS };
  }
}

const atHour = (time, hour) => {
  const d = new Date(time);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

/**
 * When the next automatic backup should run (ms), or null when it is off. At night (settings.hour, local
 * time of the container): the first one the next night, then every day / week / month after the last
 * success. A failure is retried an hour later. A time in the past means « as soon as possible ».
 */
export function nextRun(settings, state, now) {
  if (!settings.enabled) return null;
  const success = Date.parse(state.lastSuccess) || 0;
  const attempt = Date.parse(state.lastAttempt) || 0;
  if (attempt > success && state.lastError) return attempt + RETRY_MS;
  if (!success) {
    const base = Date.parse(state.enabledAt) || now;
    const tonight = atHour(base, settings.hour);
    return tonight > base ? tonight : atHour(base + DAY_MS, settings.hour);
  }
  return atHour(success + EVERY[settings.every] * DAY_MS, settings.hour);
}

export function isDue(settings, state, now) {
  const next = nextRun(settings, state, now);
  return next !== null && now >= next;
}

/** The automatic backups to remove so only the `keep` newest stay (made is oldest first). */
export function toPrune(made, keep) {
  return made.slice(0, Math.max(0, made.length - keep));
}

const BACKUP_NAME = /^[A-Za-z0-9._-]+\.zip$/;

/**
 * Where a backup the server reports (manifest Path, inside its container, e.g.
 * /config/data/backups/jellyfin-backup-….zip) is in this container, or null if it is anything else.
 */
export function localFile(serverPath, { serverRoot = "/config", mountRoot = "/kino-config" } = {}) {
  if (typeof serverPath !== "string") return null;
  const clean = path.posix.normalize(serverPath);
  const dir = path.posix.join(serverRoot, "data", "backups");
  if (path.posix.dirname(clean) !== dir || !BACKUP_NAME.test(path.posix.basename(clean))) return null;
  return path.posix.join(mountRoot, "data", "backups", path.posix.basename(clean));
}

/**
 * The server's backups (GET /Backup manifests) made since `since` (ms) that are not tracked yet: after a
 * create whose answer was lost (timeout, restart of this service), the zip exists all the same and must be
 * counted, or it would never be removed and the next try would make another one.
 */
export function adoptable(list, made, since) {
  if (!Array.isArray(list)) return [];
  const known = new Set(made.map((m) => m.name));
  return list
    .filter((b) => {
      const created = Date.parse(b?.DateCreated);
      return typeof b?.Path === "string" && Number.isFinite(created) && created >= since && localFile(b.Path);
    })
    .map((b) => ({ name: path.posix.basename(b.Path), path: b.Path, at: new Date(Date.parse(b.DateCreated)).toISOString() }))
    .filter((m) => !known.has(m.name))
    .sort((a, b) => a.at.localeCompare(b.at));
}

const isoOrNull = (value) => (Number.isFinite(Date.parse(value)) ? new Date(Date.parse(value)).toISOString() : null);

/** What the page sees. */
export function backupView(settings, state, now, { keyReady }) {
  const failing = Boolean(state.lastError) && (Date.parse(state.lastAttempt) || 0) > (Date.parse(state.lastSuccess) || 0);
  const next = nextRun(settings, state, now);
  return {
    settings: { enabled: settings.enabled, every: settings.every, keep: settings.keep },
    keyReady,
    next: next === null ? null : new Date(Math.max(next, now)).toISOString(),
    lastSuccess: isoOrNull(state.lastSuccess),
    lastError: failing ? String(state.lastError) : null,
    warning: typeof state.warning === "string" ? state.warning : null,
    made: (state.made || []).map((m) => m.name),
  };
}

/** A French sentence for a failed backup, from the server's answer (status) or null when it did not answer. */
export function failureMessage(status) {
  if (status === null) return "Le serveur Kino ne répondait pas.";
  if (status === 401 || status === 403) return "Le serveur a refusé la clé de Kino : recrée-la dans « Clés et services ».";
  if (status === 404) return "Ce serveur est trop ancien pour faire des sauvegardes : mets Kino à jour.";
  return `Le serveur a répondu par une erreur (${status}).`;
}
