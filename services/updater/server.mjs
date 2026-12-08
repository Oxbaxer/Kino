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
import { createServer, request } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { createAdminGate } from "../keys/auth.mjs";
import { HttpError } from "../keys/lib.mjs";
import { PROGRAMS, REPO, RUN_NAME, VERSION, demuxLogs, gitHead, planOf, runSpec, runView, splitImage, versionsOf } from "./lib.mjs";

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

async function start(version) {
  if ((await currentRun()).state === "running") return;   // never stop a run under way
  const self = await dockerJson("GET", `/containers/${SELF}/json`);
  const plan = planOf(self?.Config?.Labels || {});
  try {
    await ensureImage();
  } catch (err) {
    throw Object.assign(err, { reason: "network" });
  }
  await dockerJson("DELETE", `/containers/${RUN_NAME}`, undefined, [204, 404]);
  await dockerJson("POST", `/containers/create?name=${RUN_NAME}`, runSpec(plan, IMAGE, version), [201]);
  await dockerJson("POST", `/containers/${RUN_NAME}/start`, undefined, [204, 304]);
  console.log(`updater: update started (project ${plan.project}, ${version || "latest"})`);
}

async function status() {
  if (preparing && !preparing.failed) return { state: "running", step: "prepare", reason: null, target: preparing.target, startedAt: preparing.at, finishedAt: null };
  if (preparing?.failed) return { state: "failed", step: "prepare", reason: preparing.reason, target: preparing.target, startedAt: preparing.at, finishedAt: preparing.failed };
  return currentRun();
}

async function route(req, url) {
  if (req.method === "GET" && url.pathname === "/health") return { up: true };
  const known = (req.method === "GET" && url.pathname === "/versions") || (url.pathname === "/update" && ["GET", "POST"].includes(req.method));
  if (!known) throw new HttpError(404, "Adresse inconnue.");
  await admin(req);
  if (url.pathname === "/versions") return { versions: await versions() };
  const install = existsSync("/kino/.git") ? "git" : "zip";
  if (req.method === "GET") return { install, installed: installed(), run: await status() };
  const body = await readBody(req);
  const asked = body?.programs === true ? PROGRAMS : body?.version ?? null;
  if (asked !== null && asked !== PROGRAMS && (typeof asked !== "string" || !VERSION.test(asked) || !(await versions()).includes(asked))) {
    throw new HttpError(400, "Cette version n’est pas publiée.");
  }
  // Checked and claimed before any wait, so two clicks at once start one update.
  if (preparing && !preparing.failed) throw new HttpError(409, "Une mise à jour est déjà en cours.");
  const claim = { at: new Date().toISOString(), failed: null, reason: null, target: asked || "latest" };
  preparing = claim;
  try {
    if ((await currentRun()).state === "running") throw new HttpError(409, "Une mise à jour est déjà en cours.");
  } catch (err) {
    preparing = null;
    throw err;
  }
  start(asked).then(() => { preparing = null; }, (err) => {
    console.error(`updater: could not start the update (${err.message})`);
    preparing = { ...claim, failed: new Date().toISOString(), reason: err.reason || "prepare" };
  });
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

server.listen(PORT, () => console.log(`updater: listening on ${PORT}`));
