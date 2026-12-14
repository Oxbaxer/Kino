// Tests of the account an invitation creates on the Kino server (accounts.mjs), against a fake server.
// node --test services/keys
import { test } from "node:test";
import assert from "node:assert/strict";
import { createInvitedAccount } from "./accounts.mjs";

const KINO = "http://kino:8096";
const KEY = "a".repeat(32);

/** A fake server: records each call, answers from `routes` ("METHOD /path" → { status, body }). */
function fakeServer(routes) {
  const calls = [];
  const fetchFn = async (url, options = {}) => {
    const path = String(url).slice(KINO.length).split("?")[0];
    const key = `${options.method || "GET"} ${path}`;
    calls.push({ key, body: options.body ? JSON.parse(options.body) : null, auth: options.headers?.Authorization });
    const answer = routes[key] || { status: 404, body: null };
    return new Response(answer.body == null ? null : JSON.stringify(answer.body), { status: answer.status });
  };
  return { calls, fetchFn };
}

const ok = (body) => ({ status: 200, body });
const policy = { EnableAllFolders: false, EnabledFolders: ["f1"], IsAdministrator: false, IsDisabled: false, EnableContentDeletion: false };

test("creates the account with its password, then gives it the invitation's limits", async () => {
  const server = fakeServer({
    "GET /Users": ok([{ Name: "Toi" }]),
    "POST /Users/New": ok({ Id: "u2", Name: "Léa" }),
    "GET /Users/u2": ok({ Id: "u2", Policy: { IsAdministrator: false, EnableAllFolders: true, AuthenticationProviderId: "default" } }),
    "POST /Users/u2/Policy": { status: 204, body: null },
  });
  const user = await createInvitedAccount({ fetchFn: server.fetchFn, kinoUrl: KINO, apiKey: KEY }, { name: "Léa", password: "secret12" }, policy);
  assert.deepEqual(user, { id: "u2", name: "Léa" });
  assert.deepEqual(server.calls.map((c) => c.key), ["GET /Users", "POST /Users/New", "GET /Users/u2", "POST /Users/u2/Policy"]);
  assert.deepEqual(server.calls[1].body, { Name: "Léa", Password: "secret12" });
  assert.deepEqual(server.calls[3].body, { IsAdministrator: false, EnableAllFolders: false, AuthenticationProviderId: "default",
    EnabledFolders: ["f1"], IsDisabled: false, EnableContentDeletion: false });
  assert.ok(server.calls.every((c) => c.auth === `MediaBrowser Token="${KEY}"`));
});

test("a name already taken (whatever the case) is refused before anything is created", async () => {
  const server = fakeServer({ "GET /Users": ok([{ Name: "LÉA" }]) });
  await assert.rejects(createInvitedAccount({ fetchFn: server.fetchFn, kinoUrl: KINO, apiKey: KEY }, { name: "léa", password: "secret12" }, policy),
    (err) => err.status === 409 && /déjà pris/.test(err.message));
  assert.deepEqual(server.calls.map((c) => c.key), ["GET /Users"]);
});

test("if the limits cannot be applied, the new account is removed: it never stays with full access", async () => {
  const server = fakeServer({
    "GET /Users": ok([]),
    "POST /Users/New": ok({ Id: "u2", Name: "Léa" }),
    "GET /Users/u2": ok({ Id: "u2", Policy: {} }),
    "POST /Users/u2/Policy": { status: 500, body: null },
    "DELETE /Users/u2": { status: 204, body: null },
  });
  await assert.rejects(createInvitedAccount({ fetchFn: server.fetchFn, kinoUrl: KINO, apiKey: KEY }, { name: "Léa", password: "secret12" }, policy),
    (err) => err.status === 502);
  assert.equal(server.calls.at(-1).key, "DELETE /Users/u2");
});

test("if removing it fails too, it is disabled: it can never be used with full access", async () => {
  const server = fakeServer({
    "GET /Users": ok([]),
    "POST /Users/New": ok({ Id: "u2", Name: "Léa" }),
    "GET /Users/u2": ok({ Id: "u2", Policy: { EnableAllFolders: true } }),
    "DELETE /Users/u2": { status: 500, body: null },
  });
  let policyCalls = 0;
  const fetchFn = async (url, o = {}) => {
    if (String(url).endsWith("/Policy")) return new Response(null, { status: policyCalls++ === 0 ? 500 : 204 });
    return server.fetchFn(url, o);
  };
  await assert.rejects(createInvitedAccount({ fetchFn, kinoUrl: KINO, apiKey: KEY }, { name: "Léa", password: "secret12" }, policy),
    (err) => err.status === 502);
  assert.equal(server.calls.filter((c) => c.key === "DELETE /Users/u2").length, 2, "removal is tried twice");
  assert.equal(policyCalls, 2, "then the account is disabled");
});

test("no server key, or a server that does not answer: a plain French error, nothing created", async () => {
  await assert.rejects(createInvitedAccount({ fetchFn: async () => { throw new Error("x"); }, kinoUrl: KINO, apiKey: "" }, { name: "Léa", password: "secret12" }, policy),
    (err) => err.status === 503 && /administrateur/.test(err.message));
  await assert.rejects(createInvitedAccount({ fetchFn: async () => { throw new Error("down"); }, kinoUrl: KINO, apiKey: KEY }, { name: "Léa", password: "secret12" }, policy),
    (err) => err.status === 503 && /ne répond pas/.test(err.message));
});
