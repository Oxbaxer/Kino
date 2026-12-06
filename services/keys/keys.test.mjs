// Tests of the keys saved from Kino (stored.mjs) and of the keys service's helpers (lib.mjs).
// node --test services/keys
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseStored, effectiveEnv, keySource, createReader, validKey } from "./stored.mjs";
import { keysView, parseKeyInput, testRequest, verdict, newestCreated, olderCreated, CREATED_APP } from "./lib.mjs";

test("only known keys with a key-like value are read from the file", () => {
  assert.deepEqual(parseStored('{"omdb":"abcd1234","evil":"abcd1234","tmdb":"has space here"}'), { omdb: "abcd1234" });
  assert.deepEqual(parseStored("not json"), {});
  assert.deepEqual(parseStored("[]"), {});
  assert.equal(validKey("short"), false);
  assert.equal(validKey("eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJ4In0.sig_part-1"), true);
});

test("a key saved in Kino wins over .env, and .env stays the fallback", () => {
  const env = { OMDB_API_KEY: "fromenv1", TMDB_API_KEY: "tmdbenv1", OTHER: "kept" };
  const out = effectiveEnv(env, { omdb: "fromkino" });
  assert.equal(out.OMDB_API_KEY, "fromkino");
  assert.equal(out.TMDB_API_KEY, "tmdbenv1");
  assert.equal(out.OTHER, "kept");
  assert.equal(env.OMDB_API_KEY, "fromenv1");
  assert.equal(keySource(env, { omdb: "fromkino" }, "omdb"), "kino");
  assert.equal(keySource(env, {}, "tmdb"), "env");
  assert.equal(keySource(env, {}, "mdblist"), null);
});

test("the reader follows the file as it changes, and a missing file means no saved key", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kino-keys-"));
  const file = path.join(dir, "keys.json");
  try {
    const read = createReader(file);
    assert.deepEqual(read(), {});
    writeFileSync(file, '{"kino":"abcdef0123456789"}');
    assert.deepEqual(read(), { kino: "abcdef0123456789" });
    writeFileSync(file, '{"kino":"abcdef0123456789","mdblist":"mdbkey123456"}');
    assert.equal(read().mdblist, "mdbkey123456");
    rmSync(file);
    assert.deepEqual(read(), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the admin page sees where keys come from, never their values", () => {
  const view = keysView({ OMDB_API_KEY: "secretenv", KINO_VPN_SET: "yes", KINO_DUCKDNS_NAME: "monkino", KINO_DUCKDNS_SET: "" }, { tmdb: "secretkino" });
  assert.equal(JSON.stringify(view).includes("secret"), false);
  assert.deepEqual(view.keys.map((k) => [k.id, k.source]), [["omdb", "env"], ["mdblist", null], ["tmdb", "kino"], ["kino", null]]);
  assert.deepEqual(view.vpn, { set: true });
  assert.deepEqual(view.remote, { name: "monkino", set: false });
});

test("what the page sends is checked: empty removes, odd values are refused", () => {
  assert.equal(parseKeyInput({ value: "  abcd1234  " }), "abcd1234");
  assert.equal(parseKeyInput({ value: "" }), "");
  assert.throws(() => parseKeyInput({ value: "abc def ghi" }), /ressemble/);
  assert.throws(() => parseKeyInput({}), /illisible/);
  assert.throws(() => parseKeyInput(null), /illisible/);
});

test("each key is tested against its own service only", () => {
  assert.match(testRequest("omdb", "k1234567", "http://kino:8096").url, /^https:\/\/www\.omdbapi\.com\/\?i=tt\d+&apikey=k1234567$/);
  assert.match(testRequest("mdblist", "k1234567", "").url, /^https:\/\/api\.mdblist\.com\//);
  assert.equal(testRequest("tmdb", "eyJabc.def", "").headers.Authorization, "Bearer eyJabc.def");
  assert.match(testRequest("tmdb", "v3key123", "").url, /api_key=v3key123$/);
  const kino = testRequest("kino", "abcdef0123456789", "http://kino:8096");
  assert.equal(kino.url, "http://kino:8096/System/Info");
  assert.equal(kino.headers.Authorization, 'MediaBrowser Token="abcdef0123456789"');
  assert.throws(() => testRequest("other", "k1234567", ""), /inconnue/);
});

test("test answers become plain French verdicts", () => {
  assert.equal(verdict("omdb", 200, { Response: "True" }).ok, true);
  assert.equal(verdict("omdb", 401, { Response: "False", Error: "Invalid API key!" }).ok, false);
  assert.equal(verdict("omdb", 200, { Response: "False", Error: "Invalid API key!" }).ok, false);
  const quota = verdict("omdb", 401, { Error: "Request limit reached!" });
  assert.equal(quota.ok, true);
  assert.match(quota.message, /quota/);
  assert.equal(verdict("mdblist", 429, null).ok, true);
  assert.equal(verdict("tmdb", 401, { status_message: "Invalid API key" }).ok, false);
  assert.equal(verdict("kino", 200, {}).ok, true);
  assert.equal(verdict("kino", 500, null).ok, false);
});

test("the server key Kino created is found among the others", () => {
  const list = { Items: [
    { AppName: "Autre", AccessToken: "other", DateCreated: "2026-12-06T10:00:00Z" },
    { AppName: CREATED_APP, AccessToken: "old", DateCreated: "2026-01-01T10:00:00Z" },
    { AppName: CREATED_APP, AccessToken: "new", DateCreated: "2026-12-06T09:00:00Z" },
  ] };
  assert.equal(newestCreated(list), "new");
  assert.equal(newestCreated({ Items: [] }), null);
  assert.equal(newestCreated(null), null);
  assert.deepEqual(olderCreated(list, "new"), ["old"]);
  assert.deepEqual(olderCreated(null, "new"), []);
});
