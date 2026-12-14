// Kino updater: which version a registry has for a program's tag, read without downloading the program. The
// registry's API (https://distribution.github.io/distribution/spec/api/) gives the tag's manifest, the manifest
// names the image's description (a few kilobytes of JSON), and that description carries the version label. The
// hosts come only from the image references in Kino's compose files; anonymous read-only tokens, https only.
import { versionOf } from "./programs.mjs";

const ACCEPT = [
  "application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");
const DOCKER_HUB = "registry-1.docker.io";
const HOST = /^[a-z0-9.-]+(?::\d+)?$/;
const NAME = /^[a-z0-9]+(?:[._/-][a-z0-9]+)*$/;
const TAG = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 1_000_000;

/** « nginx:1.29-alpine » → { host: registry-1.docker.io, name: library/nginx, tag }; null when not a plain tag. */
export function parseRef(ref) {
  const s = String(ref || "");
  if (s.includes("@")) return null;
  const slash = s.lastIndexOf("/");
  const colon = s.lastIndexOf(":");
  let name = colon > slash ? s.slice(0, colon) : s;
  const tag = colon > slash ? s.slice(colon + 1) : "latest";
  const first = name.split("/")[0];
  let host = DOCKER_HUB;
  if (name.includes("/") && /[.:]/.test(first)) {
    host = first === "docker.io" ? DOCKER_HUB : first;
    name = name.slice(first.length + 1);
  }
  if (host === DOCKER_HUB && !name.includes("/")) name = `library/${name}`;
  return HOST.test(host) && NAME.test(name) && TAG.test(tag) ? { host, name, tag } : null;
}

/** The anonymous token's address from a « WWW-Authenticate: Bearer realm=…,service=…,scope=… » challenge. */
export function challengeUrl(header) {
  const m = /^Bearer\s+(.*)$/i.exec(String(header || ""));
  if (!m) return null;
  const kv = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
  if (!/^https:\/\//.test(kv.realm || "")) return null;
  const url = new URL(kv.realm);
  if (kv.service) url.searchParams.set("service", kv.service);
  if (kv.scope) url.searchParams.set("scope", kv.scope);
  return url.toString();
}

/** In a multi-platform index, the manifest for this server's platform ({ os, architecture }); null when none. */
export function pickManifest(index, platform) {
  const m = (index?.manifests || []).find((x) => x.platform?.os === platform?.os && x.platform?.architecture === platform?.architecture);
  return m?.digest || null;
}

async function readJson(res) {
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("too large");
  return JSON.parse(text);
}

/**
 * The program's version in the registry for this reference, as versionOf reads it ('' when unknown).
 * @param {string} ref the compose image reference
 * @param {{ os: string, architecture: string }} platform the installed image's (Docker's Os / Architecture)
 * @param {typeof fetch} fetchFn
 */
export async function remoteVersion(ref, platform, fetchFn = fetch) {
  const where = parseRef(ref);
  if (!where) return "";
  let token = null;
  const get = async (path, accept) => {
    const url = `https://${where.host}/v2/${where.name}/${path}`;
    const headers = () => ({ Accept: accept, ...(token ? { Authorization: `Bearer ${token}` } : {}) });
    let res = await fetchFn(url, { headers: headers(), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 401 && !token) {
      const auth = challengeUrl(res.headers.get("www-authenticate"));
      if (!auth) throw new Error("no token");
      const answer = await readJson(await fetchFn(auth, { signal: AbortSignal.timeout(TIMEOUT_MS) }));
      token = answer.token || answer.access_token;
      if (!token) throw new Error("no token");
      res = await fetchFn(url, { headers: headers(), signal: AbortSignal.timeout(TIMEOUT_MS) });
    }
    if (!res.ok) throw new Error(`registry ${res.status}`);
    return readJson(res);
  };
  try {
    let manifest = await get(`manifests/${where.tag}`, ACCEPT);
    if (manifest.manifests) {
      const digest = pickManifest(manifest, platform);
      if (!DIGEST.test(digest || "")) return "";
      manifest = await get(`manifests/${digest}`, ACCEPT);
    }
    const config = manifest.config?.digest;
    if (!DIGEST.test(config || "")) return "";
    const description = await get(`blobs/${config}`, "application/json, */*");
    return versionOf({ Config: description.config || {} });
  } catch {
    return "";
  }
}
