// Kino ratings collector: reads the library from the Kino server, asks OMDb for IMDb /
// Rotten Tomatoes ratings within a daily budget, and writes ratings.json (see
// docs/design/ratings-contract.md). Zero dependencies, Node 24. Keys are never logged or stored.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createReader, effectiveEnv } from "../keys/stored.mjs";
import {
  MESSAGES, loadConfig, readLibrary, parseOmdb, pickDue, rollDay, computeCoverage,
  parseMdblist, mergeOmdb, withRt, pickRtDue,
} from "./lib.mjs";

const CALL_DELAY_MS = 250;
const SAVE_EVERY = 25;
const HTTP_TIMEOUT_MS = 20_000;
const LIBRARY_TIMEOUT_MS = 60_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");

async function loadState(file) {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    return {
      items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
      today: parsed.today,
      todayRt: parsed.rtSource?.today,
    };
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`ratings: ignoring unreadable state (${err.name})`);
    return { items: {}, today: undefined, todayRt: undefined };
  }
}

async function writeAtomic(file, data) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, file);
}

async function fetchLibrary(cfg) {
  const url = `${cfg.kinoUrl}/Items?Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds,DateCreated`;
  const res = await fetch(url, {
    headers: { Authorization: `MediaBrowser Token="${cfg.kinoKey}"` },
    signal: AbortSignal.timeout(LIBRARY_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Kino server answered HTTP ${res.status}`);
  return readLibrary(await res.json());
}

/** One OMDb call. Returns a parseOmdb outcome, or {kind:"network"} when OMDb is unreachable. */
async function fetchOmdb(cfg, id, now) {
  const url = `https://www.omdbapi.com/?i=${encodeURIComponent(id)}&tomatoes=true&apikey=${encodeURIComponent(cfg.omdbKey)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    const body = await res.json().catch(() => null);
    return parseOmdb(body, res.status, iso(now));
  } catch {
    return { kind: "network" };
  }
}

/** One MDBList call (Rotten Tomatoes score only). Returns a parseMdblist outcome, or {kind:"network"}. */
async function fetchMdblist(cfg, id, kind) {
  // MDBList's docs list "any" as a media type, but the API answers 400 to it: the route needs movie or show.
  const url = `https://api.mdblist.com/imdb/${kind === "show" ? "show" : "movie"}/${encodeURIComponent(id)}/?apikey=${encodeURIComponent(cfg.mdblistKey)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    const body = await res.json().catch(() => null);
    return parseMdblist(body, res.status);
  } catch {
    return { kind: "network" };
  }
}

/** Second pass: Rotten Tomatoes scores from MDBList, within its own daily budget. */
async function collectRt(cfg, items, ids, kinds, todayRt, save) {
  let next = items;
  let used = todayRt.used;
  let stop = "";
  let fetched = 0;
  for (const id of ids) {
    const out = await fetchMdblist(cfg, id, kinds.get(id));
    if (out.kind === "rt") {
      next = { ...next, [id]: withRt(next[id], out.rt, iso(Date.now())) };
      used += 1;
      fetched += 1;
      if (fetched % SAVE_EVERY === 0) await save(next, used);
    } else {
      stop = out.kind;
      if (out.kind === "quota") used = Math.max(used, todayRt.budget);
      if (out.kind === "error") console.error(`ratings: MDBList error for ${id}: ${out.message}`);
      break;
    }
    await sleep(CALL_DELAY_MS);
  }
  return { items: next, used, stop, fetched };
}

function buildDoc(cfg, state, library, status, message, now, today, rtSource) {
  return {
    version: 1,
    status,
    message: message ?? MESSAGES[status] ?? "",
    updatedAt: iso(now),
    nextRunAt: iso(now + cfg.everyMinutes * 60_000),
    refreshDays: cfg.refreshDays,
    today,
    ...(rtSource ? { rtSource } : {}),
    coverage: computeCoverage(library.entries, library.total, state.items, now, cfg.refreshDays),
    items: state.items,
  };
}

/** Fetch due titles until the budget, a quota answer, or a failure stops the run. */
async function collect(cfg, state, ids, today, save) {
  const items = { ...state.items };
  let used = today.used;
  let stop = "";
  let fetched = 0;
  for (const id of ids) {
    const out = await fetchOmdb(cfg, id, Date.now());
    if (out.kind === "item") {
      items[id] = mergeOmdb(items[id], out.item);
      used += 1;
      fetched += 1;
      if (fetched % SAVE_EVERY === 0) await save(items, used);
    } else {
      stop = out.kind === "quota" ? "quota" : out.kind === "bad-key" ? "bad-key" : "omdb-down";
      if (out.kind === "quota") used = Math.max(used, today.budget);
      if (out.kind === "error") console.error(`ratings: OMDb error for ${id}: ${out.message}`);
      break;
    }
    await sleep(CALL_DELAY_MS);
  }
  return { items, used, stop, fetched };
}

async function runOnce(cfg) {
  const file = path.join(cfg.dir, "ratings.json");
  await mkdir(cfg.dir, { recursive: true });
  const state = await loadState(file);
  const now = Date.now();
  let today = rollDay(state.today, now, cfg.dailyBudget);
  let rtSource = cfg.mdblistKey ? { status: "ok", today: rollDay(state.todayRt, now, cfg.mdblistBudget) } : undefined;
  const emptyLib = { entries: [], total: 0 };
  const finish = async (status, lib, message) => {
    const doc = buildDoc(cfg, state, lib, status, message, Date.now(), today, rtSource);
    await writeAtomic(file, doc);
    return doc;
  };

  if (!cfg.omdbKey) return finish("no-key", emptyLib);
  if (!cfg.kinoKey) return finish("no-server-key", emptyLib);

  let library;
  try {
    library = await fetchLibrary(cfg);
  } catch (err) {
    console.error(`ratings: library unavailable (${err.name})`);
    return finish("server-error", emptyLib);
  }

  const ids = pickDue(library.entries, state.items, now, cfg.refreshDays, today.budget - today.used);
  const save = async (items, used) => {
    const snapshot = { ...state, items };
    const doc = buildDoc(cfg, snapshot, library, "ok", "", Date.now(), { ...today, used }, rtSource);
    await writeAtomic(file, doc);
  };
  const result = await collect(cfg, state, ids, today, save);
  state.items = result.items;
  today = { ...today, used: result.used };

  let rtFetched = 0;
  if (rtSource && result.stop !== "bad-key") {
    const rtToday = rtSource.today;
    const rtIds = pickRtDue(library.entries, state.items, Date.now(), cfg.refreshDays, rtToday.budget - rtToday.used);
    const saveRt = async (items, used) => {
      const snapshot = { ...state, items };
      const doc = buildDoc(cfg, snapshot, library, "ok", "", Date.now(), today, { status: "ok", today: { ...rtToday, used } });
      await writeAtomic(file, doc);
    };
    const kinds = new Map(library.entries.map((e) => [e.id, e.kind]));
    const rt = await collectRt(cfg, state.items, rtIds, kinds, rtToday, saveRt);
    state.items = rt.items;
    rtFetched = rt.fetched;
    const rtStatus = rt.stop === "bad-key" ? "bad-key" : rt.stop === "quota" ? "quota" : rt.stop ? "down" : "ok";
    rtSource = { status: rtStatus, today: { ...rtToday, used: rt.used } };
  }

  const remaining = pickDue(library.entries, state.items, Date.now(), cfg.refreshDays, 1).length;
  const exhausted = today.used >= today.budget && remaining > 0;
  const status = result.stop === "bad-key" ? "bad-key" : result.stop === "quota" || exhausted ? "quota" : "ok";
  const message = status !== "ok" ? undefined
    : result.stop === "omdb-down" ? MESSAGES["omdb-down"]
    : rtSource?.status === "bad-key" ? MESSAGES["mdblist-bad-key"]
    : undefined;
  const doc = await finish(status, library, message);
  console.log(`ratings: ${doc.status} fetched=${result.fetched} used=${today.used}/${today.budget} rated=${doc.coverage.rated}/${doc.coverage.withImdb} due=${doc.coverage.due}${rtSource ? ` rt=${rtSource.status} rtFetched=${rtFetched} rtUsed=${rtSource.today.used}/${rtSource.today.budget}` : ""}`);
  return doc;
}

// Keys saved in Kino (Administration › Clés et services) are read at every run, no restart needed.
const readKeys = createReader();
const configNow = () => loadConfig(effectiveEnv(process.env, readKeys()));

/** Waits until the next run, or less if a key was just changed in Kino. */
async function waitNextRun(minutes) {
  const before = JSON.stringify(readKeys());
  for (let i = 0; i < minutes; i += 1) {
    await sleep(60_000);
    if (JSON.stringify(readKeys()) !== before) return;
  }
}

async function main() {
  let cfg;
  try {
    cfg = configNow();
  } catch (err) {
    console.error(`ratings: ${err.message}`);
    process.exit(1);
  }
  // Writes are atomic (tmp + rename), so exiting immediately never leaves a half-written file.
  const stop = () => { console.log("ratings: stopped"); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);

  for (;;) {
    try {
      cfg = configNow();
      await runOnce(cfg);
    } catch (err) {
      console.error(`ratings: run failed (${err.name}: ${err.message})`);
    }
    await waitNextRun(cfg.everyMinutes);
  }
}

await main();
