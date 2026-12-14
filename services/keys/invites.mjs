// Invitations (pure helpers of the keys service, server.mjs): the administrator creates a link
// (Administration › Utilisateurs), the person it is sent to opens it, picks a name and a password, and gets their
// own account with the limits the administrator chose (Adulte, Enfant, Invité). A link works once, for 7 days, and
// never gives the administrator role.
import { createHash, timingSafeEqual } from "node:crypto";
import { HttpError } from "./lib.mjs";

const DAY_MS = 86_400_000;

export const INVITE = {
  codeBytes: 24,        // 192 random bits: nobody guesses a code
  validDays: 7,
  keepDays: 30,         // used or expired ones stay that long in the administrator's list
  maxOpen: 20,
  noteMax: 60,
  nameMax: 40,
  passwordMin: 8,
  passwordMax: 128,
  foldersMax: 100,
};

/** The profile types an invitation can give (users-policy.js PRESETS, without « Administrateur »). */
export const INVITE_PRESETS = { adult: "Adulte", child: "Enfant", guest: "Invité" };

// The server's user policy fields an invitation may set, with their type. Anything else is dropped, so a crafted
// request cannot change how the account signs in (AuthenticationProviderId…) or make it an administrator.
const BOOL = (v) => typeof v === "boolean";
const NUMBER = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const NUMBER_OR_NULL = (v) => v === null || NUMBER(v);
const STRINGS = (v) => Array.isArray(v);
const DAYS = ["Everyday", "Weekday", "Weekend", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HOUR = (v) => typeof v === "number" && v >= 0 && v <= 24;
const SCHEDULES_MAX = 20;

/** Allowed hours (Contrôle parental): a known day and hours of the day, nothing else. */
function cleanSchedules(list) {
  return list.filter((s) => s && DAYS.includes(s.DayOfWeek) && HOUR(s.StartHour) && HOUR(s.EndHour))
    .slice(0, SCHEDULES_MAX).map((s) => ({ DayOfWeek: s.DayOfWeek, StartHour: s.StartHour, EndHour: s.EndHour }));
}
const POLICY_FIELDS = {
  EnableAllFolders: BOOL, EnabledFolders: STRINGS, MaxParentalRating: NUMBER_OR_NULL, MaxParentalSubRating: NUMBER_OR_NULL,
  BlockedTags: STRINGS, BlockUnratedItems: STRINGS, EnableContentDownloading: BOOL, EnableCollectionManagement: BOOL,
  EnableSubtitleManagement: BOOL, EnableVideoPlaybackTranscoding: BOOL, EnableAudioPlaybackTranscoding: BOOL,
  EnablePlaybackRemuxing: BOOL, ForceRemoteSourceTranscoding: BOOL, RemoteClientBitrateLimit: NUMBER,
  MaxActiveSessions: NUMBER, EnableRemoteAccess: BOOL, AccessSchedules: Array.isArray,
  SyncPlayAccess: (v) => ["CreateAndJoinGroups", "JoinGroups", "None"].includes(v),
};
const NEVER = { IsAdministrator: false, IsDisabled: false, EnableContentDeletion: false };
const SHORT_TEXT = /^[^\u0000-\u001f\u007f]{1,64}$/;

/** The limits of the invited account: only known fields, of the right type, never an administrator. */
export function cleanPolicy(policy) {
  const src = policy && typeof policy === "object" && !Array.isArray(policy) ? policy : {};
  const kept = Object.entries(POLICY_FIELDS)
    .filter(([key, ok]) => Object.hasOwn(src, key) && ok(src[key]))
    .map(([key]) => [key, key === "AccessSchedules" ? cleanSchedules(src[key]) : STRINGS(src[key])
      ? src[key].filter((x) => typeof x === "string" && SHORT_TEXT.test(x)).slice(0, INVITE.foldersMax)
      : src[key]]);
  return { ...Object.fromEntries(kept), ...NEVER };
}

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What the administrator sends: { note, preset, policy }. Throws HttpError 400. */
export function parseInviteInput(body) {
  const preset = body?.preset;
  if (!Object.hasOwn(INVITE_PRESETS, preset)) throw new HttpError(400, "Choisis le type de profil : Adulte, Enfant ou Invité.");
  if (!body.policy || typeof body.policy !== "object" || Array.isArray(body.policy)) {
    throw new HttpError(400, "Les réglages du profil manquent : recharge la page et réessaie.");
  }
  return { note: text(body.note, INVITE.noteMax), preset, policy: cleanPolicy(body.policy) };
}

const idOf = (code) => createHash("sha256").update(code).digest("base64url").slice(0, 12);

/** A new invitation. `randomBytes(n)` is node:crypto's (a fixed one in tests). */
export function newInvite(input, admin, now, randomBytes) {
  const code = randomBytes(INVITE.codeBytes).toString("base64url");
  return {
    id: idOf(code), code, note: input.note, preset: input.preset, policy: input.policy, createdBy: admin.id,
    createdAt: new Date(now).toISOString(), expiresAt: new Date(now + INVITE.validDays * DAY_MS).toISOString(),
    usedAt: null, usedBy: null,
  };
}

/** 'open', 'used' or 'expired'. */
export function inviteState(invite, now) {
  if (invite.usedAt) return "used";
  return Date.parse(invite.expiresAt) > now ? "open" : "expired";
}

export function adminView(invite, now) {
  return {
    id: invite.id, code: invite.code, note: invite.note, preset: invite.preset, label: INVITE_PRESETS[invite.preset] || "",
    createdAt: invite.createdAt, expiresAt: invite.expiresAt, state: inviteState(invite, now), usedBy: invite.usedBy?.name || "",
  };
}

/** What the person who opens the link may see: nothing but its state once it can no longer be used. */
export function publicView(invite, now) {
  const state = inviteState(invite, now);
  if (state !== "open") return { state };
  return { state, note: invite.note, label: INVITE_PRESETS[invite.preset] || "", expiresAt: invite.expiresAt };
}

/** The invitation with this exact code, or null (compared in constant time). */
export function findByCode(list, code) {
  if (typeof code !== "string" || !code) return null;
  const wanted = Buffer.from(code);
  return list.find((inv) => {
    const have = Buffer.from(String(inv.code));
    return have.length === wanted.length && timingSafeEqual(have, wanted);
  }) || null;
}

// The server's own rule for user names: letters, digits, spaces, - _ ' . @ +, no space at either end.
const USER_NAME = /^(?!\s)[\p{L}\p{N}_ \-'.@+]+(?<!\s)$/u;

/** What the invited person sends: { name, password }. Throws HttpError 400, in plain French. */
export function parseAccept(body) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!name) throw new HttpError(400, "Indique ton prénom (ou le nom que tu veux voir sur ton profil).");
  if (name.length > INVITE.nameMax) throw new HttpError(400, `Ton nom doit faire 40 caractères au plus.`);
  if (!USER_NAME.test(name)) throw new HttpError(400, "Ton nom peut contenir des lettres, des chiffres, des espaces et - _ ' . seulement.");
  if (password.length < INVITE.passwordMin) throw new HttpError(400, "Choisis un mot de passe d’au moins 8 caractères.");
  if (password.length > INVITE.passwordMax) throw new HttpError(400, "Ce mot de passe est trop long (128 caractères au plus).");
  return { name, password };
}

export function markUsed(invite, user, now) {
  return { ...invite, usedAt: new Date(now).toISOString(), usedBy: { id: String(user.id), name: String(user.name) } };
}

/** Drops invitations used or expired more than 30 days ago. */
export function pruneInvites(list, now) {
  const limit = now - INVITE.keepDays * DAY_MS;
  return list.filter((inv) => {
    const state = inviteState(inv, now);
    if (state === "open") return true;
    return Date.parse(state === "used" ? inv.usedAt : inv.expiresAt) > limit;
  });
}

/** The address an invitation link should use: the public one when remote access is set (keysView().remote). */
export function publicBase(view) {
  const name = view?.remote?.set ? String(view.remote.name || "") : "";
  return /^[a-z0-9-]{1,63}$/i.test(name) ? `https://${name.toLowerCase()}.duckdns.org` : "";
}
