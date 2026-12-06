// Kino requests: the download sources (Prowlarr's indexers), for Administration › Sources de téléchargement.
// Prowlarr searches them and hands them to Radarr and Sonarr by itself (full sync), so adding, switching off
// or removing one here is enough. Its catalogue (600+ sites, about 6 MB) is read once an hour.
// Only what a person must give is asked (a key, a login): every other option keeps the site's default.
// Routes (administrators only, behind /requests-api/):
//   GET    /indexers                 my sources, each with whether it works
//   GET    /indexers/catalog         the sites Prowlarr knows (torrent only: Kino downloads with qBittorrent)
//   GET    /indexers/catalog/:def    what one site asks for
//   POST   /indexers                 { definition, values: { field: value } } → added (Prowlarr tries it first)
//   POST   /indexers/:id/test        tries it now
//   PUT    /indexers/:id             { enabled }
//   DELETE /indexers/:id
import { HttpError, InputError } from "./lib.mjs";

const CATALOG_MS = 60 * 60_000;
const ID = /^\d{1,9}$/;
const DEFINITION = /^[A-Za-z0-9._ ()+-]{1,100}$/;
const VALUE_MAX = 2_000;
// Kino's own settings (sharing time, limits) or options a site works without.
const SKIPPED = /^(baseSettings|torrentBaseSettings)\./;
const HELPFUL_INFO = /key|cookie|pass|login|api|auth|account|user|token|rss/i;
// What identifies the person on the site (required); anything else asked is optional (2FA, filters…).
const CREDENTIAL = /user|pass|cookie|key|token|pid|pin|email|mam|login/i;
const OPTIONAL = /2fa|optional|uploader|agent|alt|filter|language|group|comment|question/i;
const LABELS_FR = {
  "api key": "Clé API", apikey: "Clé API", passkey: "Passkey", "pass key": "Passkey", username: "Nom d’utilisateur",
  password: "Mot de passe", cookie: "Cookie", "rss key": "Clé RSS", pid: "PID", uid: "UID", "api token": "Jeton API",
  "2fa code": "Code de double authentification (si tu l’as activée)", "user-agent": "User-Agent de ton navigateur",
  "cookie user-agent": "User-Agent de ton navigateur", email: "Adresse e-mail", pin: "Code PIN",
};

const isEmpty = (v) => v === null || v === undefined || v === "";
const text = (v, max = 500) => String(v ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const httpsLink = (html) => /href="(https:\/\/[^"]{1,300})"/.exec(String(html || ""))?.[1] || null;

/** Whether a field must be filled by the person: a key, a login, anything with no default. */
function asked(f) {
  if (f.hidden || f.advanced || SKIPPED.test(f.name) || f.name === "baseUrl" || /vip/i.test(f.name)) return false;
  return f.type === "password" || (f.type === "textbox" && isEmpty(f.value));
}

/** The sites one can add (torrent, not the generic connectors), each marked when already added. */
export function catalogView(schema, existing) {
  const added = new Set((existing || []).map((i) => i.definitionName));
  return (Array.isArray(schema) ? schema : [])
    .filter((e) => e.protocol === "torrent" && e.implementation !== "Torznab" && !/^generic/i.test(e.name || ""))
    .map((e) => ({
      id: e.definitionName, name: text(e.name, 100), description: text(e.description, 200),
      language: text(e.language, 20), privacy: e.privacy, url: e.indexerUrls?.[0] || null, added: added.has(e.definitionName),
    }));
}

/** What one site asks for: its fields in plain form, the help it gives, what may stop it from working. */
export function formOf(entry) {
  const fields = (entry.fields || []).filter(asked).map((f) => {
    const words = `${f.name} ${text(f.label)}`;
    return {
      name: f.name,
      type: f.type === "password" || /pass|cookie/i.test(f.name) ? "password" : "text",
      label: LABELS_FR[text(f.label).toLowerCase()] || text(f.label, 80) || f.name,
      required: CREDENTIAL.test(words) && !OPTIONAL.test(words),
    };
  });
  const help = (entry.fields || [])
    .filter((f) => f.type === "info" && HELPFUL_INFO.test(f.name) && !/flaresolverr/i.test(f.name))
    .map((f) => ({ text: text(f.value), link: httpsLink(f.value) }));
  const types = new Set((entry.fields || []).map((f) => f.type));
  return {
    id: entry.definitionName, name: text(entry.name, 100), privacy: entry.privacy, url: entry.indexerUrls?.[0] || null,
    fields, help, captcha: types.has("cardigannCaptcha"),
    cloudflare: (entry.fields || []).some((f) => /flaresolverr/i.test(f.name)),
  };
}

/** The body Prowlarr wants for a new source: the site's defaults, the first address, the person's values. */
export function buildIndexer(entry, values, appProfileId) {
  const given = (n) => String(values?.[n] ?? "").trim().slice(0, VALUE_MAX);
  const form = formOf(entry).fields;
  if (form.some((f) => f.required && !given(f.name))) throw new InputError("Remplis les champs obligatoires demandés par le site.");
  const filled = new Set(form.filter((f) => given(f.name)).map((f) => f.name));
  const fields = (entry.fields || []).map((f) => {
    if (f.name === "baseUrl") return { ...f, value: entry.indexerUrls?.[0] ?? f.value };
    return filled.has(f.name) ? { ...f, value: given(f.name) } : f;
  });
  return { ...entry, enable: true, appProfileId, priority: 25, fields, tags: [] };
}

/** A source added through a generic connector (« Generic Torznab ») is named after its site. */
function displayName(i) {
  const name = text(i.name, 100);
  if (!/^generic/i.test(name)) return name;
  try {
    return new URL(i.indexerUrls?.[0] || "").hostname.replace(/^www\./, "") || name;
  } catch {
    return name;
  }
}

/** My sources, with Prowlarr's own failure record (it pauses a failing site for a while). */
export function indexerView(list, statuses, now = Date.now()) {
  const byId = new Map((statuses || []).map((s) => [s.indexerId, s]));
  return (list || []).map((i) => {
    const s = byId.get(i.id);
    const until = Date.parse(s?.disabledTill);
    return {
      id: i.id, name: displayName(i), definition: i.definitionName, enabled: Boolean(i.enable),
      privacy: i.privacy, url: i.indexerUrls?.[0] || null,
      failing: s && (Number.isFinite(until) ? until > now : Boolean(s.mostRecentFailure))
        ? { since: s.initialFailure || s.mostRecentFailure || null, until: Number.isFinite(until) ? s.disabledTill : null } : null,
    };
  });
}

/** Prowlarr's refusal, said in French with its own words (they name the site's problem). */
export function prowlarrMessage(err) {
  let details = [];
  try {
    const parsed = JSON.parse(err?.body || "null");
    details = (Array.isArray(parsed) ? parsed : [parsed]).map((p) => text(p?.errorMessage || p?.message, 300)).filter(Boolean);
  } catch {
    details = [];
  }
  const said = [...new Set(details)].join(" ");
  if (err?.status === 400) return said ? `Le site a refusé : ${said}` : "Le site a refusé ces informations.";
  if (err?.status === 404) return "Cette source n’existe plus.";
  return "Prowlarr ne répond pas. Réessaie dans un instant.";
}

/** The routes above, given a Prowlarr caller (link.mjs prowlarrClient) and the service's body reader. */
export function createIndexersRoute({ prowlarr, readJson }) {
  let catalog = null;   // { schema, until }

  async function schema(call) {
    if (catalog && catalog.until > Date.now()) return catalog.schema;
    catalog = { schema: await call("GET", "/indexer/schema", undefined, 60_000), until: Date.now() + CATALOG_MS };
    return catalog.schema;
  }

  async function entryOf(call, definition) {
    if (!DEFINITION.test(definition || "")) throw new InputError("Site inconnu.");
    const entry = (await schema(call)).find((e) => e.definitionName === definition);
    if (!entry) throw new HttpError(404, "Prowlarr ne connaît pas ce site.");
    return entry;
  }

  async function add(call, body) {
    const entry = await entryOf(call, body?.definition);
    const profiles = await call("GET", "/appprofile");
    const indexer = buildIndexer(entry, body?.values || {}, profiles?.[0]?.id ?? 1);
    const created = await call("POST", "/indexer", indexer, 60_000);
    return { id: created?.id ?? null };
  }

  async function act(call, req, id, rest) {
    if (req.method === "POST" && rest === "test") {
      await call("POST", "/indexer/test", await call("GET", `/indexer/${id}`), 60_000);
      return { works: true };
    }
    if (req.method === "PUT" && !rest) {
      const enabled = (await readJson(req))?.enabled;
      if (typeof enabled !== "boolean") throw new InputError("Demande illisible.");
      await call("PUT", "/indexer/bulk", { ids: [Number(id)], enable: enabled });
      return { enabled };
    }
    if (req.method === "DELETE" && !rest) {
      await call("DELETE", `/indexer/${id}`);
      return { removed: true };
    }
    throw new HttpError(404, "Adresse inconnue.");
  }

  async function handle(req, parts) {
    const call = await prowlarr();
    if (req.method === "GET" && parts.length === 1) {
      const [list, statuses] = await Promise.all([call("GET", "/indexer"), call("GET", "/indexerstatus")]);
      return indexerView(list, statuses);
    }
    if (req.method === "POST" && parts.length === 1) return add(call, await readJson(req));
    if (req.method === "GET" && parts[1] === "catalog" && parts.length === 2) {
      return catalogView(await schema(call), await call("GET", "/indexer"));
    }
    if (req.method === "GET" && parts[1] === "catalog" && parts.length === 3) return formOf(await entryOf(call, parts[2]));
    if (ID.test(parts[1] || "") && parts.length <= 3) return act(call, req, parts[1], parts[2]);
    throw new HttpError(404, "Adresse inconnue.");
  }

  return async function indexersRoute(req, parts) {
    try {
      return await handle(req, parts);
    } catch (err) {
      if (err instanceof HttpError || err instanceof InputError) throw err;
      if (err?.code === "ENOENT") throw new HttpError(503, "Prowlarr n’est pas installé sur ce serveur.");
      // Only the status or the error's kind: Prowlarr's answers may repeat what was typed (keys, passwords).
      console.error(`indexers: ${req.method} /${parts.join("/").replace(/\/\d+/g, "/:id")}: ${err?.status ?? err?.code ?? err?.name}`);
      if (err?.status) throw new HttpError(err.status === 400 || err.status === 404 ? err.status : 502, prowlarrMessage(err));
      throw new HttpError(502, "Prowlarr ne répond pas. Réessaie dans un instant.");
    }
  };
}
