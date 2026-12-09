// Tests of the downloads page's choices (downloads.mjs): which ones, named how, in which state.
// node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, createDownloadsRoute, downloadsSummary, downloadsView, groupOf, titleOf } from "./downloads.mjs";

const H1 = "a".repeat(40);
const H2 = "b".repeat(40);
const H3 = "c".repeat(40);
const torrent = (over) => ({ hash: H1, name: "x", category: "radarr", state: "downloading", progress: 0.5, size: 10e9, dlspeed: 2e6, eta: 600, num_seeds: 12, seeding_time: 0, ...over });

test("a title is named after Radarr's or Sonarr's queue, else after its release name", () => {
  assert.equal(titleOf({ movie: { title: "Avatar", year: 2009 } }), "Avatar (2009)");
  assert.equal(titleOf({ series: { title: "Dark" }, episode: { seasonNumber: 1, episodeNumber: 2 } }), "Dark · S01E02");
  assert.equal(titleOf({ series: { title: "Dark" }, seasonNumber: 3 }), "Dark · saison 3");
  assert.equal(cleanName("Avatar.Fire.and.Ash.2025.MULTi.VF2.1080p.WEB"), "Avatar Fire and Ash (2025)");
  assert.equal(cleanName("La Nuit Des Morts-Vivants [REMASTERED] (1968) MULTi"), "La Nuit Des Morts-Vivants [REMASTERED] (1968)");
  assert.equal(cleanName("Some.Show.S01.1080p.WEB"), "Some Show S01");
});

test("only Kino's downloads are shown, those under way first, with their state", () => {
  const torrents = [
    torrent({ hash: H1, name: "Avatar.2009.MULTi.1080p", state: "stalledUP", progress: 1, eta: 8640000, seeding_time: 3600,
      uploaded: 2e9, ratio: 0.2049, num_seeds: 1, num_leechs: 3, num_complete: 1622, num_incomplete: 3, completion_on: Date.UTC(2026, 11, 4, 10) / 1000 }),
    torrent({ hash: H2, name: "Mine.By.Hand.2020", category: "" }),
    torrent({ hash: H3, name: "Dark.S01E02.1080p", category: "sonarr", state: "stoppedDL" }),
  ];
  const queues = { radarr: [], sonarr: [{ id: 7, downloadId: H3.toUpperCase(), series: { title: "Dark" }, episode: { seasonNumber: 1, episodeNumber: 2 }, trackedDownloadStatus: "warning", statusMessages: [{ title: "No files found" }] }] };
  const items = downloadsView(torrents, queues);
  assert.deepEqual(items.map((i) => [i.title, i.state, i.kind, i.done, i.inQueue]), [
    ["Dark · S01E02", "paused", "tv", false, true],
    ["Avatar (2009)", "sharing", "movie", true, false],
  ]);
  assert.equal(items[0].problem, "No files found");
  assert.equal(items[0].left, 5e9);
  assert.equal(items[1].eta, null);
  assert.deepEqual([items[1].uploaded, items[1].ratio, items[1].connected, items[1].swarm], [2e9, 0.2, { seeds: 1, peers: 3 }, { seeds: 1622, peers: 3 }]);
  assert.equal(items[1].completedAt, "2026-12-04T10:00:00.000Z");
});

test("an action on a download that is not Kino's is refused, and pausing asks qBittorrent", async () => {
  const sent = [];
  const qbit = async (route, form) => {
    if (route === "/torrents/info") return [torrent({ hash: H1 }), torrent({ hash: H2, category: "" })];
    sent.push([route, form]);
    return "Ok.";
  };
  const route = createDownloadsRoute({ qbit, app: async () => async () => ({ records: [] }), vpn: async () => "connected" });
  await assert.rejects(() => route({ method: "POST" }, ["downloads", H2, "pause"]), { status: 404 });
  await assert.rejects(() => route({ method: "POST" }, ["downloads", "../x", "pause"]), { status: 404 });
  assert.deepEqual(await route({ method: "POST" }, ["downloads", H1, "pause"]), { paused: true });
  assert.deepEqual(sent, [["/torrents/stop", { hashes: H1 }]]);
  const view = await route({ method: "GET" }, ["downloads"]);
  assert.equal(view.vpn, "connected");
  assert.equal(view.items.length, 1);
});

test("removing a film under way stops it for good: no other source fetched, its files deleted, the request told", async () => {
  const calls = [];
  const removed = [];
  const torrents = [torrent({ hash: H1 }), torrent({ hash: H2, state: "stalledUP", progress: 1 })];
  const qbit = async (route, form) => (route === "/torrents/info" ? torrents : (calls.push(["qbit", route, form]), "Ok."));
  const app = async (service) => async (method, path, body) => {
    if (method === "GET") return { records: service === "radarr" ? [{ id: 4, movieId: 12, downloadId: H1.toUpperCase(), movie: { title: "A" } }] : [] };
    calls.push([service, method, path, body]);
    return null;
  };
  const route = createDownloadsRoute({ qbit, app, vpn: async () => null, onRemoved: async (what) => { removed.push(what); } });
  await route({ method: "DELETE" }, ["downloads", H1]);
  await route({ method: "DELETE" }, ["downloads", H2]);
  assert.deepEqual(calls, [
    // Radarr stops wanting the film first, so nothing comes back by itself (RSS included)…
    ["radarr", "PUT", "/movie/editor", { movieIds: [12], monitored: false }],
    // …then the download leaves its queue without Radarr fetching another one…
    ["radarr", "DELETE", "/queue/4?removeFromClient=true&blocklist=true&skipRedownload=true", undefined],
    // …and qBittorrent drops it with its files, even if Radarr missed them.
    ["qbit", "/torrents/delete", { hashes: H1, deleteFiles: "true" }],
    // A finished one only stops sharing (the library keeps its own copy).
    ["qbit", "/torrents/delete", { hashes: H2, deleteFiles: "true" }],
  ]);
  assert.deepEqual(removed, [{ service: "radarr", titleId: 12, othersQueued: false }]);
});

test("removing one episode of a series stops wanting its episodes only, and says when others still download", async () => {
  const H4 = "d".repeat(40);
  const calls = [];
  const removed = [];
  const qbit = async (route, form) => (route === "/torrents/info" ? [torrent({ hash: H1, category: "sonarr" }), torrent({ hash: H4, category: "sonarr" })] : (calls.push(["qbit", route]), "Ok."));
  const records = [
    { id: 7, seriesId: 3, episodeId: 31, downloadId: H1, series: { title: "Dark" } },
    { id: 8, seriesId: 3, episodeId: 32, downloadId: H1, series: { title: "Dark" } },
    { id: 9, seriesId: 3, episodeId: 33, downloadId: H4, series: { title: "Dark" } },
  ];
  const app = async (service) => async (method, path, body) => {
    if (method === "GET") return { records: service === "sonarr" ? records : [] };
    calls.push([service, method, path, body]);
    return null;
  };
  const route = createDownloadsRoute({ qbit, app, vpn: async () => null, onRemoved: async (what) => { removed.push(what); } });
  await route({ method: "DELETE" }, ["downloads", H1]);
  assert.deepEqual(calls, [
    ["sonarr", "PUT", "/episode/monitor", { episodeIds: [31, 32], monitored: false }],
    ["sonarr", "DELETE", "/queue/7?removeFromClient=true&blocklist=true&skipRedownload=true", undefined],
    ["qbit", "/torrents/delete"],
  ]);
  assert.deepEqual(removed, [{ service: "sonarr", titleId: 3, othersQueued: true }]);
});

test("a finished file not yet filed in the library cannot be removed", async () => {
  const qbit = async (route) => (route === "/torrents/info" ? [torrent({ hash: H1, state: "stalledUP", progress: 1 })] : "Ok.");
  const app = async (service) => async () => ({ records: service === "radarr" ? [{ id: 4, downloadId: H1, movie: { title: "A" } }] : [] });
  const route = createDownloadsRoute({ qbit, app, vpn: async () => null });
  await assert.rejects(() => route({ method: "DELETE" }, ["downloads", H1]), { status: 409 });
});

test("removing a download fails safely if Radarr or Sonarr queues cannot be read", async () => {
  const deleted = [];
  const qbit = async (route, form) => (route === "/torrents/info" ? [torrent({ hash: H1, state: "stalledUP", progress: 1 })] : (deleted.push([route, form]), "Ok."));
  const app = async (service) => {
    if (service === "radarr") throw new Error("radarr down");
    return async () => ({ records: [] });
  };
  const route = createDownloadsRoute({ qbit, app, vpn: async () => null });
  await assert.rejects(() => route({ method: "DELETE" }, ["downloads", H1]), { status: 502 });
  assert.deepEqual(deleted, []);
  // Listing downloads still succeeds even when Radarr is temporarily down.
  const view = await route({ method: "GET" }, ["downloads"]);
  assert.equal(view.items.length, 1);
});

test("downloadsSummary aggregates speeds, remaining bytes, and counts; groupOf extracts series name", () => {
  assert.equal(groupOf("Dark · S01E02", "tv"), "Dark");
  assert.equal(groupOf("9-1-1 · saison 2", "tv"), "9-1-1");
  assert.equal(groupOf("Avatar (2009)", "movie"), null);

  const items = [
    { done: false, state: "downloading", speed: 4e6, upSpeed: 1e5, left: 3e9, size: 6e9, stalled: false },
    { done: false, state: "waiting", speed: 0, upSpeed: 0, left: 2e9, size: 2e9, stalled: true },
    { done: false, state: "paused", speed: 0, upSpeed: 0, left: 1e9, size: 1e9, stalled: false },
    { done: true, state: "sharing", speed: 0, upSpeed: 2e5, left: 0, size: 5e9, stalled: false },
  ];
  assert.deepEqual(downloadsSummary(items), {
    dlSpeed: 4e6, upSpeed: 3e5, activeCount: 3, downloadingCount: 1, waitingCount: 1, pausedCount: 1, errorCount: 0,
    sharedCount: 1, totalLeftBytes: 6e9, totalSharedBytes: 5e9,
  });
});

test("priority, reannounce, bulk pause/resume, clear-shared and speed-mode only touch Kino's torrents", async () => {
  const sent = [];
  let altMode = 0;
  const H4 = "d".repeat(40);
  const torrents = [
    torrent({ hash: H1, state: "pausedDL", progress: 0.4 }),
    torrent({ hash: H4, state: "downloading", progress: 0.2 }),
    torrent({ hash: H2, state: "stalledUP", progress: 1 }),
    torrent({ hash: H3, state: "stalledUP", progress: 1 }), // still in Radarr queue (not yet imported)
    torrent({ hash: "e".repeat(40), category: "", state: "downloading" }), // owner's manual torrent
  ];
  const qbit = async (route, form) => {
    if (route === "/torrents/info") return torrents;
    if (route === "/transfer/speedLimitsMode") return altMode;
    if (route === "/transfer/toggleSpeedLimitsMode") { altMode = altMode ? 0 : 1; sent.push([route, form]); return "Ok."; }
    sent.push([route, form]);
    return "Ok.";
  };
  const app = async (service) => async () => ({
    records: service === "radarr" ? [{ id: 9, downloadId: H3, movie: { title: "Still Importing" } }] : [],
  });
  const route = createDownloadsRoute({ qbit, app, vpn: async () => "connected", freeGb: async () => 250 });

  const view = await route({ method: "GET" }, ["downloads"]);
  assert.equal(view.speedMode, "normal");
  assert.equal(view.freeGb, 250);
  assert.equal(view.summary.activeCount, 2);

  assert.deepEqual(await route({ method: "POST" }, ["downloads", H1, "top"]), { prioritized: true });
  assert.deepEqual(await route({ method: "POST" }, ["downloads", H1, "reannounce"]), { reannounced: true });
  assert.deepEqual(await route({ method: "POST" }, ["downloads", "pause-all"]), { count: 1 });
  assert.deepEqual(await route({ method: "POST" }, ["downloads", "resume-all"]), { count: 1 });
  // clear-shared must ONLY delete H2 (finished & imported), NOT H3 (still inQueue) and NOT manual torrent!
  assert.deepEqual(await route({ method: "POST" }, ["downloads", "clear-shared"]), { count: 1 });
  assert.deepEqual(await route({ method: "POST" }, ["downloads", "speed-mode"]), { speedMode: "limited" });

  assert.deepEqual(sent, [
    ["/torrents/topPrio", { hashes: H1 }],
    ["/torrents/start", { hashes: H1 }],
    ["/torrents/reannounce", { hashes: H1 }],
    ["/torrents/start", { hashes: H1 }],
    ["/torrents/stop", { hashes: H4 }],
    ["/torrents/start", { hashes: H1 }],
    ["/torrents/delete", { hashes: H2, deleteFiles: "true" }],
    ["/transfer/toggleSpeedLimitsMode", undefined],
  ]);
});
