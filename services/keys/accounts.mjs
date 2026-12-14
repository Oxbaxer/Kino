// The account an invitation creates on the Kino server (invites.mjs, server.mjs), with the server key: the name
// and password the invited person chose, then the limits the administrator chose. If those limits cannot be
// applied, the new account is removed again: a fresh account has full access, it must never stay like that.
import { HttpError } from "./lib.mjs";

const HTTP_TIMEOUT_MS = 10_000;
const DOWN = "Le serveur Kino ne répond pas : réessaie dans un instant.";

/** Removes the new account (twice if needed); if it cannot, disables it, so it never stays with full access. */
async function undo(call, id) {
  const path = `/Users/${encodeURIComponent(id)}`;
  for (let i = 0; i < 2; i++) {
    const res = await call("DELETE", path).catch(() => null);
    if (res?.ok) return;
  }
  const res = await call("POST", `${path}/Policy`, { IsAdministrator: false, IsDisabled: true, EnableAllFolders: false, EnabledFolders: [] })
    .catch(() => null);
  console.error(`keys: invited account ${id} could not be removed${res?.ok ? "; it was disabled" : " nor disabled: remove it in Administration › Utilisateurs"}`);
}

/**
 * @param {{ fetchFn: typeof fetch, kinoUrl: string, apiKey: string }} server
 * @param {{ name: string, password: string }} who parseAccept's result
 * @param {object} policy cleanPolicy's result
 * @returns {Promise<{ id: string, name: string }>}
 */
export async function createInvitedAccount({ fetchFn, kinoUrl, apiKey }, who, policy) {
  if (!apiKey) throw new HttpError(503, "Kino n’a pas encore de clé du serveur : préviens ton administrateur.");
  const call = async (method, path, body) => {
    const res = await fetchFn(`${kinoUrl}${path}`, {
      method,
      headers: { Authorization: `MediaBrowser Token="${apiKey}"`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch(() => null);
    if (!res) throw new HttpError(503, DOWN);
    return res;
  };
  const json = async (res) => (await res.text().then((t) => (t ? JSON.parse(t) : null)).catch(() => null));

  const list = await call("GET", "/Users");
  if (!list.ok) throw new HttpError(503, DOWN);
  const taken = ((await json(list)) || []).some((u) => String(u.Name).toLocaleLowerCase("fr") === who.name.toLocaleLowerCase("fr"));
  if (taken) throw new HttpError(409, "Ce nom est déjà pris sur ce serveur : choisis-en un autre.");

  const made = await call("POST", "/Users/New", { Name: who.name, Password: who.password });
  const user = made.ok ? await json(made) : null;
  if (!user?.Id) throw new HttpError(502, "Le serveur Kino n’a pas pu créer ton compte : réessaie dans un instant.");
  const id = String(user.Id);

  try {
    const current = await call("GET", `/Users/${encodeURIComponent(id)}`);
    const base = current.ok ? (await json(current))?.Policy : null;
    if (!base) throw new Error("no policy");
    const saved = await call("POST", `/Users/${encodeURIComponent(id)}/Policy`, { ...base, ...policy });
    if (!saved.ok) throw new Error(`policy ${saved.status}`);
  } catch {
    await undo(call, id);
    throw new HttpError(502, "Le serveur Kino n’a pas pu préparer ton compte : réessaie dans un instant.");
  }
  return { id, name: String(user.Name || who.name) };
}
