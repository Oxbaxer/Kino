// Kino updater, one program at a time: which version of each program Kino installs (Jellyfin, Radarr,
// qBittorrent…), updating one of them, and going back to a version kept aside. No Docker here, only the facts
// and the script: server.mjs reads Docker and runs the script in its short-lived container (kino-update-run).
//
// Before a program changes (its own update, Kino's « Mettre à jour les programmes », or a rollback), the
// version it runs is kept: its image is tagged « kino-rollback/<key>:<stamp> » and its data volume is copied
// to « kino-rollback-<key>-<stamp> », the program stopped meanwhile so the copy is whole. Going back puts both
// back. The last KEEP versions of each program are kept; older ones are removed.

export const KEEP = 3;
export const ROLLBACK_REPO = "kino-rollback";
const STAMP = /^\d{8}-\d{6}$/;
const IMAGE_ID = /^sha256:[0-9a-f]{64}$/;
const IMAGE_REF = /^[a-z0-9][a-z0-9._/-]*(?::[0-9]+)?[a-z0-9._/-]*(?::[A-Za-z0-9._-]+)?$/;
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
export const ACTIONS = new Set(["update", "rollback"]);

/**
 * The programs Kino installs, in the order the page shows them. `containers`: the container names
 * (compose.yaml container_name); `data`: where the program keeps its settings (copied before a change).
 */
export const PROGRAM_DEFS = [
  // The server keeps the version Kino chose (docker/compose.yaml): it changes with Kino, never on its own.
  { key: "jellyfin", label: "Jellyfin", what: "Le serveur : bibliothèque, comptes et lecture.", containers: ["kino"], data: "/config", pinned: true },
  { key: "radarr", label: "Radarr", what: "Trouve et range les films demandés.", containers: ["kino-radarr"], data: "/config" },
  { key: "sonarr", label: "Sonarr", what: "Trouve et range les épisodes des séries demandées.", containers: ["kino-sonarr"], data: "/config" },
  { key: "prowlarr", label: "Prowlarr", what: "Les sources où chercher les téléchargements.", containers: ["kino-prowlarr"], data: "/config" },
  { key: "qbittorrent", label: "qBittorrent", what: "Télécharge les fichiers.", containers: ["kino-qbittorrent"], data: "/config" },
  { key: "gluetun", label: "Gluetun", what: "Le VPN par lequel passent les téléchargements.", containers: ["kino-vpn"], data: "/gluetun" },
  { key: "caddy", label: "Caddy", what: "L’accès à distance en HTTPS.", containers: ["kino-caddy"], data: "/data" },
  { key: "duckdns", label: "DuckDNS", what: "Garde ton adresse à distance à jour.", containers: ["kino-duckdns"], data: null },
  { key: "nginx", label: "nginx", what: "Sert les pages de Kino.", containers: ["kino-web"], data: null },
  { key: "node", label: "Node.js", what: "Fait tourner les services de Kino (demandes, clés, sauvegardes…).",
    containers: ["kino-ratings", "kino-keys", "kino-backup", "kino-cleanup", "kino-requests", "kino-updater"], data: null },
];
const DEFS = new Map(PROGRAM_DEFS.map((d) => [d.key, d]));
export const isProgram = (key) => DEFS.has(key);
export const isPinned = (key) => DEFS.get(key)?.pinned === true;
export const isStamp = (s) => typeof s === "string" && STAMP.test(s);

/**
 * The program's own version, from its image: the OCI label, else the version its base image records
 * (NGINX_VERSION, NODE_VERSION…), else the tag. Packager suffixes (« -ls331 », « _v2.1.3 ») and a leading
 * « v » are dropped. '' when unknown.
 * @param {{ RepoTags?: string[], Config?: { Labels?: object, Env?: string[] } }|null} image Docker's image inspect
 */
export function versionOf(image) {
  if (!image) return "";
  const label = image.Config?.Labels?.["org.opencontainers.image.version"];
  const env = (image.Config?.Env || []).map((e) => /^(?:NGINX|NODE|CADDY|JELLYFIN)_VERSION=(.+)$/.exec(e)?.[1]).find(Boolean);
  const tag = (image.RepoTags || []).map((t) => t.slice(t.lastIndexOf(":") + 1)).find((t) => t && t !== "latest" && !STAMP.test(t));
  const raw = String(label || env || tag || "");
  return raw.replace(/-ls\d+$/, "").replace(/_v[\d.]+$/, "").replace(/^v(?=\d)/, "");
}

/**
 * The programs installed, from Kino's containers (Docker's /containers/json) and their images (by id).
 * @returns {{ key, label, what, services: string[], containers: string[], image: string, imageId: string,
 *   version: string, created: string|null, dataVolume: string|null }[]}
 */
export function programsOf(containers, images = {}) {
  const byName = new Map((containers || []).map((c) => [String(c.Names?.[0] || "").replace(/^\//, ""), c]));
  const out = [];
  for (const def of PROGRAM_DEFS) {
    const found = def.containers.map((n) => byName.get(n)).filter(Boolean);
    if (!found.length) continue;
    const first = found[0];
    const mount = def.data ? (first.Mounts || []).find((m) => m.Type === "volume" && m.Destination === def.data) : null;
    const image = images[first.ImageID] || null;
    out.push({
      key: def.key, label: def.label, what: def.what,
      services: found.map((c) => c.Labels?.["com.docker.compose.service"]).filter(Boolean),
      containers: found.map((c) => c.Names[0].replace(/^\//, "")),
      image: first.Image, imageId: first.ImageID, version: versionOf(image), created: image?.Created || null,
      dataVolume: mount?.Name || null, repoDigests: image?.RepoDigests || [],
      platform: { os: image?.Os || "linux", architecture: image?.Architecture || "amd64" },
    });
  }
  return out;
}

/** « 20261214-114527 » → « 2026-12-14T11:45:27 » (the server's clock, UTC). */
const stampDate = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}`;

/**
 * The versions of one program kept aside, newest first.
 * @param {string} key
 * @param {object[]} images Docker's image inspects of the kino-rollback images
 * @param {string[]} volumes names of the kino-rollback data volumes
 */
export function rollbacksOf(key, images, volumes = []) {
  const prefix = `${ROLLBACK_REPO}/${key}:`;
  const have = new Set(volumes);
  const out = [];
  for (const image of images || []) {
    for (const tag of image.RepoTags || []) {
      const stamp = tag.startsWith(prefix) ? tag.slice(prefix.length) : "";
      if (!isStamp(stamp)) continue;
      out.push({ stamp, savedAt: stampDate(stamp), imageId: image.Id, version: versionOf(image),
        data: have.has(`kino-rollback-${key}-${stamp}`) });
    }
  }
  return out.sort((a, b) => b.stamp.localeCompare(a.stamp));
}

/** A date as a stamp: « 20261214-114527 » (UTC). */
export function stampOf(date) {
  return new Date(date).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

/**
 * The programs as the script reads them, one per line: « key imageId image services(,) dataVolume|- ».
 * Everything is checked here: nothing reaches the shell that is not a known key, an id, a name or a reference.
 */
export function jobEnv(programs) {
  return programs.map((p) => {
    if (!isProgram(p.key)) throw new Error("unknown program");
    if (!IMAGE_ID.test(p.imageId || "")) throw new Error("bad image id");
    if (!IMAGE_REF.test(p.image || "")) throw new Error("bad image");
    if (!p.services?.length || !p.services.every((s) => NAME.test(s))) throw new Error("bad service");
    if (p.dataVolume && !NAME.test(p.dataVolume)) throw new Error("bad volume");
    return `${p.key} ${p.imageId} ${p.image} ${p.services.join(",")} ${p.dataVolume || "-"}`;
  }).join("\n");
}

/**
 * The shell functions both scripts share (lib.mjs updateScript and programScript): keep a program as it is
 * (image tag and data copy), put a data copy back, and remove the oldest kept versions.
 */
export const KEEP_FUNCTIONS = `
# copy a volume into another one (both mounted in a throwaway container of the same image)
copy_volume() {
  docker run --rm -v "$1:/from:ro" -v "$2:/to" "$KINO_RUN_IMAGE" sh -c 'find /to -mindepth 1 -maxdepth 1 -exec rm -rf {} + ; cp -a /from/. /to/'
}
# keep_program key imageId services dataVolume: the image and (program stopped) its data, under KINO_STAMP
keep_program() {
  docker tag "$2" "${ROLLBACK_REPO}/$1:$KINO_STAMP" || return 1
  [ "$4" = "-" ] && return 0
  docker compose stop $3 >/dev/null 2>&1 || return 1
  docker volume create --label kino.rollback="$1" "kino-rollback-$1-$KINO_STAMP" >/dev/null || return 1
  copy_volume "$4" "kino-rollback-$1-$KINO_STAMP"
}
# forget_old key: only the last KINO_KEEP kept versions stay
forget_old() {
  docker images "${ROLLBACK_REPO}/$1" --format '{{.Tag}}' | sort -r | tail -n +$((KINO_KEEP + 1)) > /tmp/kino-old || return 0
  while read -r t; do
    docker rmi "${ROLLBACK_REPO}/$1:$t" >/dev/null 2>&1
    docker volume rm "kino-rollback-$1-$t" >/dev/null 2>&1
  done < /tmp/kino-old
}
`;

/** The job for one program: « update » (newer image, kept the old one first) or « rollback » (to KINO_TO). */
export function programScript() {
  return `set -u
step() { echo "KINO_STEP $1"; }
fail() { echo "KINO_FAIL $1"; exit 1; }
cd "$KINO_DIR/docker" || fail copy
${KEEP_FUNCTIONS}
set -- $KINO_PROGRAMS
key=$1; old=$2; ref=$3; services=$(echo "$4" | tr ',' ' '); data=$5
if [ "$KINO_ACTION" = "update" ]; then
  step pull
  docker compose pull -q $services || fail pull
  new=$(docker image inspect -f '{{.Id}}' "$ref") || fail pull
  if [ "$new" = "$old" ]; then echo "KINO_SAME"; echo "KINO_DONE"; exit 0; fi
  step save
  keep_program "$key" "$old" "$services" "$data" || fail save
  step start
  docker compose up -d $services || fail start
else
  docker image inspect "${ROLLBACK_REPO}/$key:$KINO_TO" >/dev/null 2>&1 || fail missing
  step save
  keep_program "$key" "$old" "$services" "$data" || fail save
  step rollback
  if [ "$data" != "-" ] && docker volume inspect "kino-rollback-$key-$KINO_TO" >/dev/null 2>&1; then
    copy_volume "kino-rollback-$key-$KINO_TO" "$data" || fail rollback
  fi
  docker tag "${ROLLBACK_REPO}/$key:$KINO_TO" "$ref" || fail rollback
  step start
  docker compose up -d --pull never $services || fail start
fi
step clean
forget_old "$key"
echo "KINO_DONE"
`;
}

/** The container that runs one program's job (Docker Engine API body), like lib.mjs runSpec. */
export function programSpec(plan, runImage, program, action, to, now) {
  if (!ACTIONS.has(action)) throw new Error("bad action");
  if (action === "update" && isPinned(program.key)) throw new Error("pinned");
  if (action === "rollback" && !isStamp(to)) throw new Error("bad stamp");
  return {
    Image: runImage,
    Cmd: ["sh", "-c", programScript()],
    WorkingDir: plan.root,
    Env: [`KINO_DIR=${plan.root}`, `COMPOSE_PROJECT_NAME=${plan.project}`, `COMPOSE_FILE=${plan.files.join(":")}`,
      `KINO_PROGRAMS=${jobEnv([program])}`, `KINO_ACTION=${action}`, `KINO_TO=${to || ""}`, `KINO_STAMP=${stampOf(now)}`,
      `KINO_KEEP=${KEEP}`, `KINO_RUN_IMAGE=${runImage}`],
    Labels: { "kino.update": "1", "kino.version": `program:${program.key}:${action}` },
    HostConfig: { Binds: ["/var/run/docker.sock:/var/run/docker.sock", `${plan.root}:${plan.root}`] },
  };
}

/** How often the registries are asked whether a newer version is out (a short request each, nothing downloaded). */
export const CHECK_EVERY_MS = 12 * 60 * 60_000;

/** Whether the last check is older than CHECK_EVERY_MS (or never ran). */
export function checkDue(lastAt, now = Date.now()) {
  const at = Date.parse(lastAt || "");
  return !Number.isFinite(at) || now - at >= CHECK_EVERY_MS;
}

/** « docker.io/library/nginx » and « nginx » are the same repository. */
const repoName = (name) => String(name).replace(/^docker\.io\//, "").replace(/^library\//, "");

/**
 * Whether the registry has a newer version than the one installed: its digest for the reference (Docker's
 * /distribution/{ref}/json) is not among the installed image's RepoDigests. null when unknown.
 * @param {string} ref the compose image reference, e.g. « lscr.io/linuxserver/radarr:latest »
 * @param {{ RepoDigests?: string[] }|null} image the installed image
 * @param {string|null} remoteDigest
 */
export function isNewer(ref, image, remoteDigest) {
  if (!remoteDigest) return null;
  const slash = ref.lastIndexOf("/");
  const colon = ref.lastIndexOf(":");
  const name = repoName(colon > slash ? ref.slice(0, colon) : ref);
  const mine = (image?.RepoDigests || []).filter((d) => repoName(d.split("@")[0]) === name).map((d) => d.split("@")[1]);
  if (!mine.length) return null;
  return !mine.includes(remoteDigest);
}
