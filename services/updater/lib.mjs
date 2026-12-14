// Kino updater, the parts that need no Docker: where Kino lives on the host, the update script, and what a run
// says about itself. The update runs in its own short-lived container (kino-update-run) so it survives Kino's
// containers being restarted, this one included.

export const REPO = "https://github.com/Oxbaxer/Kino";
export const RUN_NAME = "kino-update-run";
// Kino's own services, whose code comes from the Kino folder: restarted so they run the new code.
export const CODE_SERVICES = ["kino-web", "kino-ratings", "kino-keys", "kino-backup", "kino-cleanup", "kino-requests", "kino-updater"];
import { KEEP, KEEP_FUNCTIONS, jobEnv, stampOf } from "./programs.mjs";

const REASONS = new Set(["modified", "network", "archive", "copy", "git", "pull", "save", "rollback", "missing", "start", "restart"]);
const PROGRAM_TARGET = /^program:[a-z]+:(?:update|rollback)$/;
export const PROGRAMS = "programs";
export const VERSION = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;

/** Whether version a comes after b (« 2026.12.06.2 » after « 2026.12.06 »). */
export function isNewer(a, b) {
  const parts = (v) => String(v).split(".").map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

/**
 * The versions one can install: GitHub's tags « v2026.12.06.3 » (made by .github/workflows/release.yml), newest first.
 * @param {{ name: string }[]} tags GitHub's /repos/…/tags
 * @returns {string[]}
 */
export function versionsOf(tags) {
  const list = (Array.isArray(tags) ? tags : [])
    .map((t) => /^v(.+)$/.exec(String(t?.name || ""))?.[1])
    .filter((v) => v && VERSION.test(v));
  return [...new Set(list)].sort((a, b) => (isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : 0));
}

/** What to fetch: the latest (branch main), one version's tag, or nothing (« programs »: newer images only). */
export function refOf(version) {
  if (version === null || version === undefined || version === "") return "refs/heads/main";
  if (version === PROGRAMS) return "none";
  if (!VERSION.test(String(version))) throw new Error("bad version");
  return `refs/tags/v${version}`;
}

/** Splits a Docker image reference into repository name and tag, keeping registry ports intact. */
export function splitImage(image) {
  const s = String(image || "");
  const slash = s.lastIndexOf("/");
  const colon = s.lastIndexOf(":");
  if (colon > slash) return { name: s.slice(0, colon), tag: s.slice(colon + 1) || "latest" };
  return { name: s, tag: "latest" };
}

/**
 * Which commit a git copy is on, from its .git folder (no git needed): { branch, commit } or null.
 * @param {(path: string) => string|null} read reads a file inside .git, null when missing
 */
export function gitHead(read) {
  const head = read("HEAD")?.trim();
  if (!head) return null;
  const ref = /^ref: (refs\/heads\/[\w./-]+)$/.exec(head)?.[1];
  if (!ref || ref.includes("..")) return /^[0-9a-f]{40}$/.test(head) ? { branch: null, commit: head.slice(0, 7) } : null;
  let sha = read(ref)?.trim();
  if (!sha) sha = (read("packed-refs") || "").split("\n").map((l) => l.split(" ")).find(([, name]) => name === ref)?.[0];
  return /^[0-9a-f]{40}$/.test(sha || "") ? { branch: ref.slice("refs/heads/".length), commit: sha.slice(0, 7) } : null;
}

/**
 * A host folder as Docker sees it from inside a container: Docker Desktop for Windows shows the drives under
 * /run/desktop/mnt/host; a Linux or NAS path stays as it is.
 * @param {string} p e.g. « C:\Kino\docker » or « /volume1/kino/docker »
 * @returns {string}
 */
export function hostPath(p) {
  const s = String(p || "").trim();
  const win = /^([A-Za-z]):[\\/]*(.*)$/.exec(s);
  if (win) return `/run/desktop/mnt/host/${win[1].toLowerCase()}/${win[2].replace(/\\/g, "/")}`.replace(/\/+$/, "");
  if (!s.startsWith("/")) throw new Error("not an absolute path");
  return s.replace(/\/+$/, "");
}

/**
 * How Kino was started, read from Docker Compose's labels on this container: the project, the Kino folder and
 * the compose files (several when downloads or remote access are added).
 * @param {Record<string, string>} labels
 * @returns {{ project: string, root: string, files: string[] }}
 */
export function planOf(labels) {
  const project = labels?.["com.docker.compose.project"];
  const dir = labels?.["com.docker.compose.project.working_dir"];
  if (!project || !/^[a-z0-9][a-z0-9_-]*$/.test(project) || !dir) throw new Error("not started by docker compose");
  const docker = hostPath(dir);
  const root = docker.replace(/\/[^/]+$/, "") || "/";
  const files = String(labels["com.docker.compose.project.config_files"] || "")
    .split(",").map((f) => f.trim()).filter(Boolean).map(hostPath);
  if ([root, ...files].some((f) => f.includes(":"))) throw new Error("unexpected path");
  return { project, root, files: files.length ? files : [`${docker}/compose.yaml`] };
}

/**
 * The update, as a shell script for the docker:cli image: new files (git pull, or GitHub's ZIP copied over the
 * folder; .env and the Docker volumes are never touched), newer images, containers started again, Kino's
 * own services restarted. Each step prints « KINO_STEP name »; a failure prints « KINO_FAIL reason ».
 */
export function updateScript() {
  const restartable = CODE_SERVICES.join("|");
  return `set -u
step() { echo "KINO_STEP $1"; }
fail() { echo "KINO_FAIL $1"; exit 1; }
${KEEP_FUNCTIONS}
cd "$KINO_DIR" || fail copy
# « none »: the programs only (newer images), Kino's own files stay as they are.
if [ "$KINO_REF" = "none" ]; then
  :
elif [ -d .git ]; then
  step files
  # Everything is fetched and checked before a single file of Kino changes.
  apk add --no-cache -q git >/dev/null 2>&1 || fail network
  git config --global --add safe.directory '*'
  git config --global core.autocrlf true
  git config --global core.filemode false
  git update-index -q --refresh >/dev/null 2>&1
  [ -z "$(git status --porcelain --untracked-files=no)" ] || fail modified
  git fetch -q "$KINO_REPO.git" "$KINO_REF" || fail network
  case "$KINO_REF" in
    refs/heads/*)
      branch="\${KINO_REF#refs/heads/}"
      git checkout -q "$branch" 2>/dev/null || git checkout -q -b "$branch" FETCH_HEAD || fail git
      git merge -q --ff-only FETCH_HEAD || fail git ;;
    *) git checkout -q --detach FETCH_HEAD || fail git ;;
  esac
else
  step files
  rm -rf /tmp/kino && mkdir -p /tmp/kino/new
  wget -q -O /tmp/kino/kino.zip "$KINO_REPO/archive/$KINO_REF.zip" || fail network
  unzip -q /tmp/kino/kino.zip -d /tmp/kino/new || fail archive
  src=$(find /tmp/kino/new -mindepth 1 -maxdepth 1 -type d | head -n 1)
  [ -n "$src" ] && [ -f "$src/docker/compose.yaml" ] && [ -f "$src/prototype/version.json" ] || fail archive
  cp -R "$src/." "$KINO_DIR/" || fail copy
fi
if [ "$KINO_REF" != "none" ]; then
  case "$KINO_REF" in
    refs/tags/*) rel="$KINO_REPO/releases/download/\${KINO_REF#refs/tags/}" ;;
    *) rel="$KINO_REPO/releases/latest/download" ;;
  esac
  if wget -q -O /tmp/kino-app.json "$rel/app-version.json" 2>/dev/null && wget -q -O /tmp/kino-tv.apk "$rel/kino-tv.apk" 2>/dev/null; then
    mkdir -p "$KINO_DIR/prototype/tv"
    mv /tmp/kino-tv.apk "$KINO_DIR/prototype/tv/kino-tv.apk"
    cp "$KINO_DIR/prototype/tv/kino-tv.apk" "$KINO_DIR/prototype/tv/kino-android.apk"
    mv /tmp/kino-app.json "$KINO_DIR/prototype/tv/version.json"
  else
    rm -f /tmp/kino-app.json /tmp/kino-tv.apk
  fi
fi
cd docker || fail copy
step pull
docker compose pull -q --ignore-buildable || fail pull
# Each program whose image changed is kept as it was (image and data) before it starts again.
step save
printf '%s\\n' "$KINO_PROGRAMS" > /tmp/kino-programs
while read -r key old ref list data; do
  [ -n "$key" ] || continue
  new=$(docker image inspect -f '{{.Id}}' "$ref" 2>/dev/null < /dev/null) || continue
  [ "$new" = "$old" ] && continue
  keep_program "$key" "$old" "$(echo "$list" | tr ',' ' ')" "$data" < /dev/null || fail save
done < /tmp/kino-programs
step start
docker compose up -d --quiet-pull || fail start
step restart
all=$(docker compose config --services) || fail restart
services=$(echo "$all" | grep -E '^(${restartable})$' | tr '\\n' ' ')
[ -n "$services" ] || fail restart
docker compose restart $services || fail restart
while read -r key rest; do [ -n "$key" ] && forget_old "$key" < /dev/null; done < /tmp/kino-programs
echo "KINO_DONE"
`;
}

/**
 * The container that runs the update (Docker Engine API body).
 * @param {object[]} programs the programs installed (programs.mjs programsOf), kept when their image changes
 */
export function runSpec(plan, image, version = null, programs = [], now = new Date()) {
  return {
    Image: image,
    Cmd: ["sh", "-c", updateScript()],
    WorkingDir: plan.root,
    Env: [`KINO_DIR=${plan.root}`, `KINO_REPO=${REPO}`, `KINO_REF=${refOf(version)}`, `COMPOSE_PROJECT_NAME=${plan.project}`, `COMPOSE_FILE=${plan.files.join(":")}`,
      `KINO_PROGRAMS=${jobEnv(programs)}`, `KINO_STAMP=${stampOf(now)}`, `KINO_KEEP=${KEEP}`, `KINO_RUN_IMAGE=${image}`],
    Labels: { "kino.update": "1", "kino.version": version || "latest" },
    HostConfig: { Binds: ["/var/run/docker.sock:/var/run/docker.sock", `${plan.root}:${plan.root}`] },
  };
}

/**
 * Docker's log stream (8-byte header per frame when the container has no terminal) as plain text.
 * @param {Buffer} buf
 */
export function demuxLogs(buf) {
  const parts = [];
  let i = 0;
  while (i + 8 <= buf.length && buf[i] <= 2 && buf[i + 1] === 0 && buf[i + 2] === 0 && buf[i + 3] === 0) {
    const size = buf.readUInt32BE(i + 4);
    parts.push(buf.subarray(i + 8, i + 8 + size).toString("utf8"));
    i += 8 + size;
  }
  return i === 0 ? buf.toString("utf8") : parts.join("");
}

/**
 * Where the last update stands, from its container and its log.
 * @param {object|null} inspect Docker's /containers/{name}/json, null when there was none
 * @param {string} logs
 * @returns {{ state: 'idle'|'running'|'done'|'failed', step: string|null, reason: string|null, startedAt: string|null, finishedAt: string|null }}
 */
export function runView(inspect, logs) {
  if (!inspect) return { state: "idle", step: null, reason: null, startedAt: null, finishedAt: null, target: null };
  const lines = String(logs || "").split(/\r?\n/);
  const steps = lines.map((l) => /^KINO_STEP (\w+)$/.exec(l.trim())?.[1]).filter(Boolean);
  const failed = lines.map((l) => /^KINO_FAIL (\w+)$/.exec(l.trim())?.[1]).filter(Boolean).pop();
  const done = lines.some((l) => l.trim() === "KINO_DONE");
  const same = lines.some((l) => l.trim() === "KINO_SAME");
  const s = inspect.State || {};
  const date = (d) => (d && !String(d).startsWith("0001") ? d : null);
  const target = inspect.Config?.Labels?.["kino.version"];
  const base = {
    step: steps.pop() || null, startedAt: date(s.StartedAt), finishedAt: s.Running ? null : date(s.FinishedAt),
    target: VERSION.test(target || "") || target === PROGRAMS || PROGRAM_TARGET.test(target || "") ? target : "latest",
    same,
  };
  if (s.Running) return { state: "running", reason: null, ...base };
  if (done && s.ExitCode === 0) return { state: "done", reason: null, ...base };
  return { state: "failed", reason: REASONS.has(failed) ? failed : "unknown", ...base };
}
