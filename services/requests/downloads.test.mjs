// Tests of the downloads page's choices (downloads.mjs): which ones, named how, in which state.
// node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, createDownloadsRoute, downloadsView, titleOf } from "./downloads.mjs";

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

test("removing one under way sets its source aside in Radarr; a finished one only stops sharing", async () => {
  const calls = [];
  const torrents = [torrent({ hash: H1 }), torrent({ hash: H2, state: "stalledUP", progress: 1 })];
  const qbit = async (route, form) => (route === "/torrents/info" ? torrents : (calls.push(["qbit", route, form]), "Ok."));
  const app = async (service) => async (method, path) => {
    if (method === "GET") return { records: service === "radarr" ? [{ id: 4, downloadId: H1.toUpperCase(), movie: { title: "A" } }] : [] };
    calls.push([service, method, path]);
    return null;
  };
  const route = createDownloadsRoute({ qbit, app, vpn: async () => null });
  await route({ method: "DELETE" }, ["downloads", H1]);
  await route({ method: "DELETE" }, ["downloads", H2]);
  assert.deepEqual(calls, [
    ["radarr", "DELETE", "/queue/4?removeFromClient=true&blocklist=true"],
    ["qbit", "/torrents/delete", { hashes: H2, deleteFiles: "true" }],
  ]);
});

test("a finished file not yet filed in the library cannot be removed", async () => {
  const qbit = async (route) => (route === "/torrents/info" ? [torrent({ hash: H1, state: "stalledUP", progress: 1 })] : "Ok.");
  const app = async (service) => async () => ({ records: service === "radarr" ? [{ id: 4, downloadId: H1, movie: { title: "A" } }] : [] });
  const route = createDownloadsRoute({ qbit, app, vpn: async () => null });
  await assert.rejects(() => route({ method: "DELETE" }, ["downloads", H1]), { status: 409 });
});
