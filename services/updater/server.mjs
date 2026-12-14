// Kino updater: « Mettre à jour » in Administration › Mise à jour, in one click. Zero dependencies, Node 24.
// It talks to Docker (the socket is mounted) only to start one fixed job, never with anything the page sends:
// a short-lived container (kino-update-run, image docker:cli) that fetches the new Kino from GitHub, pulls the
// newer images and starts Kino again (lib.mjs updateScript). Its progress is read back from that container,
// so it survives this service being restarted by the update itself. Administrators only; no port is published.
//   GET  /health
//   GET  /update   (admin) { install: 'git'|'zip', installed: { version, branch, commit }, run: { state, step, reason, target, … } }
//   POST /update   (admin) { version? } starts an update: to the latest, or to one published version (going back);
//                  { programs: true } only fetches the newer images (qBittorrent, Radarr…), Kino's files unchanged
//   GET  /versions (admin) the versions published on GitHub (tags v…), newest first
//   GET  /programs (admin) each program Kino installs: its version, whether a newer one is out and its number (registries asked
//                  every 12 h, nothing downloaded) and the versions kept aside (programs.mjs)
//   POST /programs/:key/update   (admin) newer version of that one program, the current one kept aside first
//   POST /programs/:key/rollback (admin) { to: stamp } back to a version kept aside
import { createServer, request } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { createAdminGate } from "../keys/auth.mjs";
import { HttpError } from "../keys/lib.mjs";
import { PROGRAMS, REPO, RUN_NAME, VERSION, demuxLogs, gitHead, planOf, runSpec, runView, splitImage, versionsOf } from "./lib.mjs";
import { remoteVersion } from "./registry.mjs";
import { CHECK_EVERY_MS, ROLLBACK_REPO, checkDue, isNewer, isPinned, isProgram, isStamp, jobEnv, programSpec, programsOf, rollbacksOf } from "./programs.mjs";

const PORT = Number(process.env.UPDATER_PORT) || 8094;
const KINO_URL = (process.env.KINO_URL || "http://kino:8096").replace(/\/+$/, "");
const SELF = process.env.UPDATER_CONTAINER || "kino-updater";
const IMAGE = process.env.UPDATER_IMAGE || "docker:cli";
const SOCKET = "/var/run/docker.sock";
const DOCKER_TIMEOUT_MS = 30_000;
const PULL_TIMEOUT_MS = 10 * 60_000;
const TAGS_URL = REPO.replace("https://github.com/", "https://api.github.com/repos/") + "/tags?per_page=100";
const TAGS_MS = 60 * 60_000;
const BODY_MAX = 1_000;

const admin = createAdminGate({ kinoUrl: KINO_URL, refused: "Seuls les administrateurs peuvent mettre Kino à jour." });

/** One call to the Docker Engine API through its socket. */
function docker(method, path, body, timeout = DOCKER_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = request({
      socketPath: SOCKET, method, path, timeout,
      headers: data ? { "Content-Type": "application/json", "Content-Length": data.length } : {},
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on("timeout", () => req.destroy(new Error("docker timeout")));
    req.on("error", reject);
    req.end(data);
  });
}

async function dockerJson(method, path, body, ok = [200, 201, 204]) {
  const res = await docker(method, path, body);
  if (!ok.includes(res.status)) throw Object.assign(new Error(`docker ${method} ${path.split("?")[0]}: ${res.status}`), { status: res.status });
  return res.body.length ? JSON.parse(res.body.toString("utf8")) : null;
}

async function currentRun() {
  const res = await docker("GET", `/containers/${RUN_NAME}/json`);
  if (res.status === 404) return runView(null, "");
  if (res.status !== 200) throw new Error(`docker inspect run: ${res.status}`);
  const logs = await docker("GET", `/containers/${RUN_NAME}/logs?stdout=1&stderr=1&tail=400`);
  return runView(JSON.parse(res.body.toString("utf8")), logs.status === 200 ? demuxLogs(logs.body) : "");
}

/** The image the update runs in: pulled only when missing locally (the answer streams until the pull ends). */
async function ensureImage() {
  const existing = await docker("GET", `/images/${encodeURIComponent(IMAGE)}/json`);
  if (existing.status === 200) return;
  const { name, tag } = splitImage(IMAGE);
  const res = await docker("POST", `/images/create?fromImage=${encodeURIComponent(name)}&tag=${encodeURIComponent(tag)}`, undefined, PULL_TIMEOUT_MS);
  const text = res.body.toString("utf8");
  if (res.status !== 200 || /"error"\s*:/.test(text)) throw new Error(`docker pull ${IMAGE}: ${res.status}`);
}

let preparing = null;   // { at, failed } while the run's container is being set up (pull, create, start)

let tags = null;   // { list, until }: GitHub's tags, read at most once an hour

async function versions() {
  if (tags && tags.until > Date.now()) return tags.list;
  const res = await fetch(TAGS_URL, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "kino-updater" }, signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) throw new HttpError(503, "GitHub ne répond pas pour l’instant : la liste des versions n’est pas disponible.");
  tags = { list: versionsOf(await res.json()), until: Date.now() + TAGS_MS };
  return tags.list;
}

/** This copy's version (its version.json) and, for a git copy, its branch and commit. */
function installed() {
  let version = null;
  try {
    version = JSON.parse(readFileSync("/kino/prototype/version.json", "utf8")).version;
  } catch { /* unreadable: unknown */ }
  const head = gitHead((name) => {
    try { return readFileSync(`/kino/.git/${name}`, "utf8"); } catch { return null; }
  });
  return { version: VERSION.test(version || "") ? version : null, branch: head?.branch ?? null, commit: head?.commit ?? null };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > BODY_MAX) { reject(new HttpError(413, "Demande trop longue.")); req.destroy(); } else chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(new HttpError(400, "Demande illisible.")); }
    });
    req.on("error", reject);
  });
}

const q = (filters) => encodeURIComponent(JSON.stringify(filters));

async function currentPlan() {
  const self = await dockerJson("GET", `/containers/${SELF}/json`);
  return planOf(self?.Config?.Labels || {});
}

/** The programs installed: Kino's containers and, once per image, what that image says about itself. */
async function installedPrograms(plan) {
  const containers = await dockerJson("GET", `/containers/json?all=1&filters=${q({ label: [`com.docker.compose.project=${plan.project}`] })}`);
  const images = {};
  for (const id of new Set(containers.map((c) => c.ImageID))) {
    images[id] = await dockerJson("GET", `/images/${encodeURIComponent(id)}/json`, undefined, [200, 404]);
  }
  // A program whose names would not pass the script's checks is shown nowhere rather than block every update.
  return programsOf(containers, images).filter((p) => {
    try { return jobEnv([p]) !== ""; } catch { return false; }
  });
}

/** What the page shows: each program with the versions kept aside for it. */
async function programsView() {
  const plan = await currentPlan();
  const kept = await dockerJson("GET", `/images/json?filters=${q({ reference: [`${ROLLBACK_REPO}/*`] })}`);
  const images = kept.map((i) => ({ Id: i.Id, RepoTags: i.RepoTags, Config: { Labels: i.Labels || {} } }));
  const volumes = ((await dockerJson("GET", `/volumes?filters=${q({ label: ["kino.rollback"] })}`))?.Volumes || []).map((v) => v.Name);
  return (await installedPrograms(plan)).map((p) => ({
    key: p.key, label: p.label, what: p.what, image: p.image, version: p.version, created: p.created,
    containers: p.containers, saved: rollbacksOf(p.key, images, volumes),
    newer: isPinned(p.key) ? null : isNewer(p.image, { RepoDigests: p.repoDigests }, latest.digests[p.image] || null),
    newVersion: latest.versions[p.image] || "",
    checkedAt: latest.at,
  }));
}

/** Starts the job built by spec(plan, programs) in kino-update-run. */
async function start(spec, what) {
  if ((await currentRun()).state === "running") return;   // never stop a run under way
  const plan = await currentPlan();
  const programs = await installedPrograms(plan);
  try {
    await ensureImage();
  } catch (err) {
    throw Object.assign(err, { reason: "network" });
  }
  await dockerJson("DELETE", `/containers/${RUN_NAME}`, undefined, [204, 404]);
  await dockerJson("POST", `/containers/create?name=${RUN_NAME}`, spec(plan, programs), [201]);
  await dockerJson("POST", `/containers/${RUN_NAME}/start`, undefined, [204, 304]);
  console.log(`updater: update started (project ${plan.project}, ${what})`);
}

async function status() {
  if (preparing && !preparing.failed) return { state: "running", step: "prepare", reason: null, target: preparing.target, startedAt: preparing.at, finishedAt: null };
  if (preparing?.failed) return { state: "failed", step: "prepare", reason: preparing.reason, target: preparing.target, startedAt: preparing.at, finishedAt: preparing.failed };
  return currentRun();
}

/** Claims the one run slot, then starts the job in the background. Checked and claimed before any wait, so two
 * clicks at once start one job. */
async function launch(target, spec) {
  if (preparing && !preparing.failed) throw new HttpError(409, "Une mise à jour est déjà en cours.");
  const claim = { at: new Date().toISOString(), failed: null, reason: null, target };
  preparing = claim;
  try {
    if ((await currentRun()).state === "running") throw new HttpError(409, "Une mise à jour est déjà en cours.");
  } catch (err) {
    preparing = null;
    throw err;
  }
  start(spec, target).then(() => { preparing = null; }, (err) => {
    console.error(`updater: could not start ${target} (${err.message})`);
    preparing = { ...claim, failed: new Date().toISOString(), reason: err.reason || "prepare" };
  });
}

/** POST /programs/:key/(update|rollback): one program, checked against what is installed and kept. */
async function programRoute(req, key, action) {
  if (!isProgram(key)) throw new HttpError(404, "Ce programme n’est pas installé par Kino.");
  if (action === "update" && isPinned(key)) throw new HttpError(400, "Le serveur Kino change avec une nouvelle version de Kino : utilise la page Mise à jour.");
  const body = await readBody(req);
  const to = action === "rollback" ? body?.to : null;
  if (action === "rollback" && !isStamp(to)) throw new HttpError(400, "Choisis une version gardée de côté.");
  const view = (await programsView()).find((p) => p.key === key);
  if (!view) throw new HttpError(404, "Ce programme n’est pas installé sur ce serveur.");
  if (action === "rollback" && !view.saved.some((s) => s.stamp === to)) throw new HttpError(404, "Cette version n’est plus gardée de côté.");
  await launch(`program:${key}:${action}`, (plan, programs) => {
    const program = programs.find((p) => p.key === key);
    if (!program) throw new Error("program gone");
    return programSpec(plan, IMAGE, program, action, to, new Date());
  });
  return { run: await status() };
}

async function route(req, url) {
  if (req.method === "GET" && url.pathname === "/health") return { up: true };
  const program = /^\/programs\/([a-z]+)\/(update|rollback)$/.exec(url.pathname);
  const known = (req.method === "GET" && ["/versions", "/programs"].includes(url.pathname))
    || (url.pathname === "/update" && ["GET", "POST"].includes(req.method)) || (req.method === "POST" && program);
  if (!known) throw new HttpError(404, "Adresse inconnue.");
  await admin(req);
  if (url.pathname === "/versions") return { versions: await versions() };
  if (url.pathname === "/programs") return { programs: await programsView(), run: await status() };
  if (program) return programRoute(req, program[1], program[2]);
  const install = existsSync("/kino/.git") ? "git" : "zip";
  if (req.method === "GET") return { install, installed: installed(), run: await status() };
  const body = await readBody(req);
  const asked = body?.programs === true ? PROGRAMS : body?.version ?? null;
  if (asked !== null && asked !== PROGRAMS && (typeof asked !== "string" || !VERSION.test(asked) || !(await versions()).includes(asked))) {
    throw new HttpError(400, "Cette version n’est pas publiée.");
  }
  await launch(asked || "latest", (plan, programs) => runSpec(plan, IMAGE, asked, programs));
  return { install, installed: installed(), run: await status() };
}

function send(res, code, body) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    send(res, 200, { ok: true, data: await route(req, new URL(req.url, "http://updater")) });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { ok: false, error: err.message });
    console.error(`updater: ${req.method} ${req.url?.split("?")[0]}: ${err.code || err.message}`);
    const noDocker = err.code === "ENOENT" || err.code === "EACCES" || err.code === "ECONNREFUSED";
    send(res, noDocker ? 503 : 500, { ok: false, error: noDocker
      ? "Le service de mise à jour n’a pas accès à Docker."
      : "Le service de mise à jour a rencontré un problème. Réessaie dans un instant." });
  }
});

// Newer versions: the registries are asked for the digest of each program's tag (Docker's distribution
// endpoint, no download), at start and every 12 hours. The page compares it with the installed image.
let latest = { at: null, digests: {}, versions: {} };
let checking = false;
const CHECK_TICK_MS = 15 * 60_000;
const FIRST_CHECK_MS = 60_000;

async function checkNewer() {
  if (checking || !checkDue(latest.at)) return;
  checking = true;
  try {
    const programs = (await installedPrograms(await currentPlan())).filter((p) => !isPinned(p.key));
    const refs = [...new Set(programs.map((p) => p.image))];
    const digests = {};
    for (const ref of refs) {
      const res = await docker("GET", `/distribution/${encodeURIComponent(ref)}/json`).catch(() => null);
      const digest = res?.status === 200 ? JSON.parse(res.body.toString("utf8"))?.Descriptor?.digest : null;
      if (/^sha256:[0-9a-f]{64}$/.test(digest || "")) digests[ref] = digest;
    }
    // Nobody answered (no Internet?): try again at the next tick rather than in 12 hours.
    if (refs.length && !Object.keys(digests).length) throw new Error("no registry answered");
    // For each newer one, its version number, read from the registry's description of it (a few kilobytes).
    const versions = {};
    for (const p of programs) {
      if (versions[p.image] === undefined && isNewer(p.image, { RepoDigests: p.repoDigests }, digests[p.image] || null)) {
        versions[p.image] = await remoteVersion(p.image, p.platform);
      }
    }
    latest = { at: new Date().toISOString(), digests, versions };
    console.log(`updater: newer versions checked (${Object.keys(digests).length}/${refs.length} answered)`);
  } catch (err) {
    console.error(`updater: could not check for newer versions (${err.code || err.message})`);
  } finally {
    checking = false;
  }
}

server.listen(PORT, () => {
  console.log(`updater: listening on ${PORT}`);
  setTimeout(checkNewer, FIRST_CHECK_MS).unref();
  setInterval(checkNewer, Math.min(CHECK_TICK_MS, CHECK_EVERY_MS)).unref();
});
