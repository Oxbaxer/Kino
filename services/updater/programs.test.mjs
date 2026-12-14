// Tests of the per-program versions, updates and rollbacks (programs.mjs): node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROGRAM_DEFS, CHECK_EVERY_MS, versionOf, programsOf, rollbacksOf, stampOf, isStamp, jobEnv, programScript, programSpec, isNewer, checkDue } from "./programs.mjs";

const ID = (c) => `sha256:${c.repeat(64)}`;
/** A container as Docker's /containers/json lists it. */
const container = (name, service, image, imageId, mounts = []) => ({
  Names: [`/${name}`], Image: image, ImageID: imageId,
  Labels: { "com.docker.compose.service": service, "com.docker.compose.project": "kino" },
  Mounts: mounts.map(([Name, Destination]) => ({ Type: "volume", Name, Destination })),
});
const image = (id, { tags = [], labels = {}, env = [], created = "2026-12-14T06:54:00Z" } = {}) => ({
  Id: id, RepoTags: tags, Created: created, Config: { Labels: labels, Env: env },
});

test("versionOf reads the program's own version, without the packager's suffix", () => {
  assert.equal(versionOf(image(ID("a"), { labels: { "org.opencontainers.image.version": "7.0.3.10918-ls331" } })), "7.0.3.10918");
  assert.equal(versionOf(image(ID("a"), { labels: { "org.opencontainers.image.version": "5.3.1_v2.1.3-ls494" } })), "5.3.1");
  assert.equal(versionOf(image(ID("a"), { labels: { "org.opencontainers.image.version": "v2.11.9" } })), "2.11.9");
  assert.equal(versionOf(image(ID("a"), { env: ["PATH=/bin", "NGINX_VERSION=1.29.3"] })), "1.29.3");
  assert.equal(versionOf(image(ID("a"), { env: ["NODE_VERSION=24.12.0"] })), "24.12.0");
  assert.equal(versionOf(image(ID("a"), { tags: ["jellyfin/jellyfin:12.4"] })), "12.4");
  assert.equal(versionOf(null), "");
});

test("programsOf groups Kino's containers by program, with what each one runs and keeps", () => {
  const containers = [
    container("kino-radarr", "radarr", "lscr.io/linuxserver/radarr:latest", ID("1"), [["kino_kino-radarr", "/config"]]),
    container("kino", "kino", "jellyfin/jellyfin:12.4", ID("2"), [["kino_kino-cache", "/cache"], ["kino_kino-config", "/config"]]),
    container("kino-keys", "kino-keys", "node:24-alpine", ID("3")),
    container("kino-updater", "kino-updater", "node:24-alpine", ID("3")),
    container("stranger", "other", "busybox", ID("9")),
  ];
  const images = { [ID("1")]: image(ID("1"), { labels: { "org.opencontainers.image.version": "7.0.3.10918-ls331" } }),
    [ID("3")]: image(ID("3"), { env: ["NODE_VERSION=24.12.0"] }) };
  const list = programsOf(containers, images);
  assert.deepEqual(list.map((p) => p.key), ["jellyfin", "radarr", "node"], "in a fixed order, only those installed");
  const radarr = list.find((p) => p.key === "radarr");
  assert.deepEqual(radarr.services, ["radarr"]);
  assert.equal(radarr.image, "lscr.io/linuxserver/radarr:latest");
  assert.equal(radarr.imageId, ID("1"));
  assert.equal(radarr.version, "7.0.3.10918");
  assert.equal(radarr.dataVolume, "kino_kino-radarr");
  assert.equal(list.find((p) => p.key === "jellyfin").dataVolume, "kino_kino-config", "the settings, not the cache");
  const node = list.find((p) => p.key === "node");
  assert.deepEqual(node.services, ["kino-keys", "kino-updater"]);
  assert.equal(node.dataVolume, null, "Kino's own data is not the program's");
});

test("rollbacksOf lists a program's saved versions, newest first, with their saved data", () => {
  const images = [
    image(ID("a"), { tags: ["kino-rollback/radarr:20261214-114527"], labels: { "org.opencontainers.image.version": "6.9.0-ls300" } }),
    image(ID("b"), { tags: ["kino-rollback/radarr:20261201-090000", "kino-rollback/radarr:20261210-090000"] }),
    image(ID("c"), { tags: ["kino-rollback/sonarr:20261214-114527"] }),
    image(ID("d"), { tags: ["kino-rollback/radarr:not-a-stamp"] }),
  ];
  const volumes = ["kino-rollback-radarr-20261214-114527"];
  const list = rollbacksOf("radarr", images, volumes);
  assert.deepEqual(list.map((r) => r.stamp), ["20261214-114527", "20261210-090000", "20261201-090000"]);
  assert.equal(list[0].version, "6.9.0");
  assert.equal(list[0].savedAt, "2026-12-14T11:45:27");
  assert.equal(list[0].data, true);
  assert.equal(list[1].data, false);
  assert.equal(list[1].imageId, ID("b"));
});

test("stamps are plain dates, and only those are accepted back from the page", () => {
  assert.equal(stampOf(new Date("2026-12-14T11:45:27.900Z")), "20261214-114527");
  assert.equal(isStamp("20261214-114527"), true);
  assert.equal(isStamp("20261214-114527; rm -rf /"), false);
  assert.equal(isStamp("../x"), false);
});

test("jobEnv describes each program to the script, refusing anything unexpected", () => {
  const p = { key: "radarr", imageId: ID("1"), image: "lscr.io/linuxserver/radarr:latest", services: ["radarr"], dataVolume: "kino_kino-radarr" };
  assert.equal(jobEnv([p]), `radarr ${ID("1")} lscr.io/linuxserver/radarr:latest radarr kino_kino-radarr`);
  assert.equal(jobEnv([{ ...p, dataVolume: null, services: ["kino-keys", "kino-updater"] }]),
    `radarr ${ID("1")} lscr.io/linuxserver/radarr:latest kino-keys,kino-updater -`);
  assert.throws(() => jobEnv([{ ...p, image: "evil image" }]));
  assert.throws(() => jobEnv([{ ...p, imageId: "sha256:zz" }]));
  assert.throws(() => jobEnv([{ ...p, services: ["a;b"] }]));
  assert.throws(() => jobEnv([{ ...p, key: "nope" }]));
});

test("the script saves before changing, keeps the last versions, and marks each step", () => {
  const s = programScript();
  for (const step of ["pull", "save", "rollback", "start", "clean"]) assert.match(s, new RegExp(`step ${step}`));
  assert.match(s, /KINO_DONE/);
  assert.match(s, /kino-rollback\//);
  assert.ok(s.indexOf("step save") < s.indexOf("step start"), "data saved before the new version starts");
});

test("programSpec runs one fixed action on one program, labelled for the page", () => {
  const plan = { project: "kino", root: "/run/desktop/mnt/host/c/kino", files: ["/run/desktop/mnt/host/c/kino/docker/compose.yaml"] };
  const p = { key: "radarr", imageId: ID("1"), image: "lscr.io/linuxserver/radarr:latest", services: ["radarr"], dataVolume: "kino_kino-radarr" };
  const spec = programSpec(plan, "docker:cli", p, "update", null, new Date("2026-12-14T11:45:27Z"));
  assert.equal(spec.Labels["kino.version"], "program:radarr:update");
  assert.ok(spec.Env.includes("KINO_ACTION=update"));
  assert.ok(spec.Env.includes("KINO_STAMP=20261214-114527"));
  assert.ok(spec.Env.includes("KINO_RUN_IMAGE=docker:cli"));
  const back = programSpec(plan, "docker:cli", p, "rollback", "20261201-090000", new Date("2026-12-14T11:45:27Z"));
  assert.ok(back.Env.includes("KINO_TO=20261201-090000"));
  assert.throws(() => programSpec(plan, "docker:cli", p, "rollback", "bad", new Date()));
  assert.throws(() => programSpec(plan, "docker:cli", p, "delete", null, new Date()));
  const server = { ...p, key: "jellyfin", image: "jellyfin/jellyfin:12.4" };
  assert.throws(() => programSpec(plan, "docker:cli", server, "update", null, new Date()), /pinned/, "the server changes only with Kino");
  assert.equal(programSpec(plan, "docker:cli", server, "rollback", "20261201-090000", new Date()).Labels["kino.version"], "program:jellyfin:rollback");
});

test("every program Kino knows has a key, a French label and containers", () => {
  for (const d of PROGRAM_DEFS) {
    assert.match(d.key, /^[a-z]+$/);
    assert.ok(d.label && d.what && d.containers.length);
  }
});

test("a newer version is out when the registry's digest is not the installed image's", () => {
  const installed = { RepoDigests: [`lscr.io/linuxserver/radarr@sha256:${"a".repeat(64)}`] };
  const ref = "lscr.io/linuxserver/radarr:latest";
  assert.equal(isNewer(ref, installed, `sha256:${"a".repeat(64)}`), false);
  assert.equal(isNewer(ref, installed, `sha256:${"b".repeat(64)}`), true);
  assert.equal(isNewer(ref, installed, null), null, "not checked yet, or the registry did not answer");
  assert.equal(isNewer("nginx:1.29-alpine", { RepoDigests: [`docker.io/library/nginx@sha256:${"c".repeat(64)}`] }, `sha256:${"c".repeat(64)}`), false, "Docker Hub's long names count too");
  assert.equal(isNewer(ref, { RepoDigests: [] }, `sha256:${"a".repeat(64)}`), null, "an image built here or put back by a rollback before any pull: unknown");
});

test("the check runs at start and then every 12 hours", () => {
  assert.equal(CHECK_EVERY_MS, 12 * 60 * 60_000);
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.equal(checkDue(null, now), true);
  assert.equal(checkDue("2026-12-14T01:00:00Z", now), false);
  assert.equal(checkDue("2026-12-13T23:59:00Z", now), true);
  assert.equal(checkDue("not a date", now), true);
});
