// Tests of the version a registry has (registry.mjs): node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRef, challengeUrl, pickManifest, remoteVersion } from "./registry.mjs";

test("an image reference gives its registry, repository and tag", () => {
  assert.deepEqual(parseRef("lscr.io/linuxserver/radarr:latest"), { host: "lscr.io", name: "linuxserver/radarr", tag: "latest" });
  assert.deepEqual(parseRef("nginx:1.29-alpine"), { host: "registry-1.docker.io", name: "library/nginx", tag: "1.29-alpine" });
  assert.deepEqual(parseRef("qmcgaw/gluetun:v3"), { host: "registry-1.docker.io", name: "qmcgaw/gluetun", tag: "v3" });
  assert.deepEqual(parseRef("docker.io/library/node:24-alpine"), { host: "registry-1.docker.io", name: "library/node", tag: "24-alpine" });
  assert.deepEqual(parseRef("caddy"), { host: "registry-1.docker.io", name: "library/caddy", tag: "latest" });
  assert.equal(parseRef("evil host/x:1"), null);
  assert.equal(parseRef("x@sha256:abc"), null);
});

test("the registry's sign-in challenge becomes the address of an anonymous token, https only", () => {
  const url = challengeUrl('Bearer realm="https://auth.docker.io/token",service="registry.docker.io",scope="repository:library/nginx:pull"');
  assert.equal(url, "https://auth.docker.io/token?service=registry.docker.io&scope=repository%3Alibrary%2Fnginx%3Apull");
  assert.equal(challengeUrl('Bearer realm="http://auth.example/token"'), null);
  assert.equal(challengeUrl("Basic realm=x"), null);
  assert.equal(challengeUrl(null), null);
});

test("a multi-platform index gives the manifest of the installed platform", () => {
  const index = { manifests: [
    { digest: "sha256:arm", platform: { os: "linux", architecture: "arm64" } },
    { digest: "sha256:amd", platform: { os: "linux", architecture: "amd64" } },
    { digest: "sha256:att", platform: { os: "unknown", architecture: "unknown" } },
  ] };
  assert.equal(pickManifest(index, { os: "linux", architecture: "amd64" }), "sha256:amd");
  assert.equal(pickManifest(index, { os: "linux", architecture: "arm64" }), "sha256:arm");
  assert.equal(pickManifest(index, { os: "linux", architecture: "s390x" }), null);
});

/** A fake registry: asks for a token once, then serves an index, a manifest and a config. */
const AMD = `sha256:${"a".repeat(64)}`;
const CFG = `sha256:${"c".repeat(64)}`;

function fakeRegistry(config) {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    calls.push(String(url));
    const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
    if (String(url).startsWith("https://auth.example/")) return json({ token: "t" });
    if (opts.headers?.Authorization !== "Bearer t") return json({}, 401, { "www-authenticate": 'Bearer realm="https://auth.example/token",scope="repository:linuxserver/radarr:pull"' });
    if (String(url).endsWith("/manifests/latest")) return json({ manifests: [{ digest: AMD, platform: { os: "linux", architecture: "amd64" } }] });
    if (String(url).endsWith(`/manifests/${AMD}`)) return json({ config: { digest: CFG } });
    if (String(url).endsWith(`/blobs/${CFG}`)) return json(config);
    return json({}, 404);
  };
  return { fetchFn, calls };
}

test("the version a registry has is read from the image's description, without downloading it", async () => {
  const { fetchFn, calls } = fakeRegistry({ config: { Labels: { "org.opencontainers.image.version": "7.1.0.11000-ls340" } } });
  assert.equal(await remoteVersion("lscr.io/linuxserver/radarr:latest", { os: "linux", architecture: "amd64" }, fetchFn), "7.1.0.11000");
  assert.ok(calls.every((u) => !u.includes("/blobs/") || u.endsWith(CFG)), "only the small description is fetched");
  const env = fakeRegistry({ config: { Env: ["PATH=/bin", "NGINX_VERSION=1.29.9"] } });
  assert.equal(await remoteVersion("lscr.io/linuxserver/radarr:latest", { os: "linux", architecture: "amd64" }, env.fetchFn), "1.29.9");
});

test("no version when the registry does not answer as expected", async () => {
  const down = async () => { throw new Error("offline"); };
  assert.equal(await remoteVersion("nginx:1.29-alpine", { os: "linux", architecture: "amd64" }, down), "");
  const { fetchFn } = fakeRegistry({ config: {} });
  assert.equal(await remoteVersion("lscr.io/linuxserver/radarr:latest", { os: "linux", architecture: "amd64" }, fetchFn), "");
  assert.equal(await remoteVersion("lscr.io/linuxserver/radarr:latest", { os: "linux", architecture: "riscv" }, fetchFn), "");
});
