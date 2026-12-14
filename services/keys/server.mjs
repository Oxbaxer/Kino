// Kino keys service: lets administrators save, test and create the keys of Kino's services from
// Administration › Clés et services, instead of editing docker/.env. Zero dependencies, Node 24.
// Keys are written to one small file read by kino-ratings and kino-requests; they are never sent back
// to the page, never logged.
//   GET  /health
//   GET  /keys                 (admin) where each key comes from, VPN and remote access status
//   PUT  /keys/:id {value}     (admin) save a key ("" goes back to docker/.env)
//   POST /keys/:id/test {value?} (admin) try a key (the one given, or the one in use)
//   POST /keys/kino/create     (admin) create the server key and save it
// Invitations (invites.mjs): a link to send, used once to create one's own account with the limits chosen.
//   GET  /invites              (admin) the invitations and the public address for their links
//   POST /invites {note, preset, policy}  (admin) a new invitation
//   DELETE /invites/:id        (admin) cancel or forget one
//   GET  /invitation/:code     (anyone with the link) whether it can still be used
//   POST /invitation/:code {name, password}  (anyone with the link) create the account; limited per address
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { KEYS, KEYS_FILE, effectiveEnv, parseStored } from "./stored.mjs";
import { createAdminGate, createRateLimit } from "./auth.mjs";
import {
  INVITE, parseInviteInput, newInvite, inviteState, adminView, publicView, parseAccept, findByCode, markUsed, pruneInvites,
  publicBase,
} from "./invites.mjs";
import { createInvitedAccount } from "./accounts.mjs";
import { HttpError, CREATED_APP, keysView, parseKeyInput, testRequest, verdict, newestCreated, olderCreated } from "./lib.mjs";

const PORT = Number(process.env.KEYS_PORT) || 8091;
const KINO_URL = (process.env.KINO_URL || "http://kino:8096").replace(/\/+$/, "");
const HTTP_TIMEOUT_MS = 10_000;
const BODY_MAX = 8_192;

// ---------- Storage: one JSON file, written whole, one write at a time, readable by root only ----------

let writing = Promise.resolve();

async function readStored() {
  try {
    return parseStored(await readFile(KEYS_FILE, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`keys: unreadable ${KEYS_FILE} (${err.code || err.message})`);
    return {};
  }
}

function saveKey(id, value) {
  // A failed write (disk full…) must not block the next ones: start from a settled chain.
  writing = writing.catch(() => {}).then(async () => {
    const current = await readStored();
    const next = { ...current };
    if (value) next[id] = value; else delete next[id];
    const tmp = `${KEYS_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(next), { mode: 0o600 });
    await rename(tmp, KEYS_FILE);
  });
  return writing;
}

// ---------- Invitations: one JSON file next to the keys, written whole, one change at a time ----------

const INVITES_FILE = path.join(path.dirname(KEYS_FILE), "invites.json");
let invitesChain = Promise.resolve();

async function readInvites() {
  try {
    const list = JSON.parse(await readFile(INVITES_FILE, "utf8"));
    return Array.isArray(list) ? list.filter((i) => i && typeof i.code === "string" && typeof i.id === "string") : [];
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`keys: unreadable ${INVITES_FILE} (${err.code || err.message})`);
    return [];
  }
}

/** Runs `change(list)` alone (no two uses of one link at once) and saves the list it returns with its result. */
function withInvites(change) {
  const run = invitesChain.catch(() => {}).then(async () => {
    const { list, result } = await change(pruneInvites(await readInvites(), Date.now()));
    const tmp = `${INVITES_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(list), { mode: 0o600 });
    await rename(tmp, INVITES_FILE);
    return result;
  });
  invitesChain = run;
  return run;
}

async function invitesView() {
  const now = Date.now();
  const list = pruneInvites(await readInvites(), now);
  const sorted = [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { invites: sorted.map((i) => adminView(i, now)), publicBase: publicBase(keysView(process.env, await readStored())) };
}

const UNKNOWN_LINK = "Ce lien d’invitation n’existe pas. Vérifie qu’il est complet, ou demande-en un nouveau.";
const LINK_STATE = {
  used: "Ce lien a déjà servi à créer un compte. Si c’est le tien, connecte-toi ; sinon, demande un nouveau lien.",
  expired: "Ce lien a expiré : demande-en un nouveau à la personne qui te l’a envoyé.",
};

function acceptInvitation(code, body) {
  const who = parseAccept(body);
  return withInvites(async (list) => {
    const invite = findByCode(list, code);
    if (!invite) throw new HttpError(404, UNKNOWN_LINK);
    const state = inviteState(invite, Date.now());
    if (state !== "open") throw new HttpError(410, LINK_STATE[state]);
    const apiKey = effectiveEnv(process.env, await readStored()).KINO_API_KEY || "";
    const user = await createInvitedAccount({ fetchFn: fetch, kinoUrl: KINO_URL, apiKey }, who, invite.policy);
    console.log(`keys: invitation ${invite.id} used`);
    return { list: list.map((i) => (i.id === invite.id ? markUsed(i, user, Date.now()) : i)), result: { name: user.name } };
  });
}

// Anyone with a link may call these: limited per address (a code has 192 random bits, this only stops floods).
const limitLink = createRateLimit({ windowMs: 60_000, max: 10 });

async function invitationRoute(req, parts) {
  limitLink(`ip:${req.headers["x-real-ip"] || req.socket.remoteAddress}`);
  const code = parts[1];
  if (parts.length !== 2 || typeof code !== "string" || code.length > 64) throw new HttpError(404, UNKNOWN_LINK);
  if (req.method === "GET") {
    const invite = findByCode(await readInvites(), code);
    if (!invite) throw new HttpError(404, UNKNOWN_LINK);
    return publicView(invite, Date.now());
  }
  if (req.method === "POST") {
    // Unknown codes are turned away before waiting for the other uses of links.
    if (!findByCode(await readInvites(), code)) throw new HttpError(404, UNKNOWN_LINK);
    return acceptInvitation(code, await readJson(req));
  }
  throw new HttpError(404, "Adresse inconnue.");
}

async function invitesRoute(req, parts, user) {
  if (parts.length === 1 && req.method === "GET") return invitesView();
  if (parts.length === 1 && req.method === "POST") {
    const input = parseInviteInput(await readJson(req));
    const made = await withInvites(async (list) => {
      if (list.filter((i) => inviteState(i, Date.now()) === "open").length >= INVITE.maxOpen) {
        throw new HttpError(409, "Il y a déjà 20 invitations en attente : annules-en avant d’en créer une autre.");
      }
      const invite = newInvite(input, user, Date.now(), randomBytes);
      return { list: [...list, invite], result: invite };
    });
    return { invite: adminView(made, Date.now()), ...(await invitesView()) };
  }
  if (parts.length === 2 && req.method === "DELETE") {
    await withInvites(async (list) => ({ list: list.filter((i) => i.id !== parts[1]), result: null }));
    return invitesView();
  }
  throw new HttpError(404, "Adresse inconnue.");
}

// ---------- Who is asking: only the server's administrators (auth.mjs) ----------

const admin = createAdminGate({ kinoUrl: KINO_URL, refused: "Seuls les administrateurs règlent les clés." });

// ---------- Actions ----------

async function testKey(id, given) {
  const key = given || effectiveEnv(process.env, await readStored())[KEYS[id].env];
  if (!key) return { ok: false, message: "Aucune clé à tester pour l’instant." };
  const { url, headers } = testRequest(id, key, KINO_URL);
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }).catch(() => null);
  if (!res) return { ok: false, message: `${KEYS[id].label} ne répond pas : vérifie la connexion Internet du serveur, puis réessaie.` };
  const body = await res.json().catch(() => null);
  return verdict(id, res.status, body);
}

let creating = null;   // one creation at a time, so two clicks never keep each other's key

/** Creates a server key with the administrator's own session, then keeps it for Kino's services. */
function createServerKey(token) {
  if (!creating) creating = createOnce(token).finally(() => { creating = null; });
  return creating;
}

async function createOnce(token) {
  const auth = { Authorization: `MediaBrowser Token="${token}"` };
  const made = await fetch(`${KINO_URL}/Auth/Keys?app=${encodeURIComponent(CREATED_APP)}`, {
    method: "POST", headers: auth, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  }).catch(() => null);
  if (!made?.ok) throw new HttpError(502, "Le serveur Kino n’a pas pu créer la clé : réessaie dans un instant.");
  const list = await fetch(`${KINO_URL}/Auth/Keys`, { headers: auth, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const key = newestCreated(list);
  if (!key) throw new HttpError(502, "La clé a été créée mais Kino ne la retrouve pas : réessaie.");
  await saveKey("kino", key);
  // The keys Kino created before are no longer used: remove them so they do not pile up.
  await Promise.all(olderCreated(list, key).map((old) => fetch(`${KINO_URL}/Auth/Keys/${encodeURIComponent(old)}`, {
    method: "DELETE", headers: auth, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  }).catch(() => null)));
  return { ok: true, message: "Clé du serveur créée et enregistrée." };
}

// ---------- HTTP ----------

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_MAX) throw new HttpError(413, "Demande trop longue.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"); } catch { throw new HttpError(400, "Demande illisible."); }
}

async function route(req, url) {
  const parts = url.pathname.split("/").filter(Boolean);
  if (req.method === "GET" && url.pathname === "/health") return { up: true };
  if (parts[0] === "invitation") return invitationRoute(req, parts);
  if (parts[0] === "invites") return invitesRoute(req, parts, await admin(req));
  if (parts[0] !== "keys") throw new HttpError(404, "Adresse inconnue.");
  const user = await admin(req);
  if (parts.length === 1 && req.method === "GET") return keysView(process.env, await readStored());
  const id = parts[1];
  if (!Object.hasOwn(KEYS, id)) throw new HttpError(404, "Clé inconnue.");
  if (parts.length === 2 && req.method === "PUT") {
    await saveKey(id, parseKeyInput(await readJson(req)));
    return keysView(process.env, await readStored());
  }
  if (parts[2] === "test" && parts.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    return testKey(id, body?.value ? parseKeyInput(body) : "");
  }
  if (id === "kino" && parts[2] === "create" && parts.length === 3 && req.method === "POST") return createServerKey(user.token);
  throw new HttpError(404, "Adresse inconnue.");
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    send(res, 200, { ok: true, data: await route(req, new URL(req.url, "http://keys")) });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { ok: false, error: err.message });
    console.error(`keys: ${req.method} ${req.url?.split("?")[0]}: ${err.message}`);
    send(res, 500, { ok: false, error: "Le service des clés a rencontré un problème. Réessaie dans un instant." });
  }
});

await mkdir(path.dirname(KEYS_FILE), { recursive: true });
server.listen(PORT, () => console.log(`keys: listening on ${PORT}`));
