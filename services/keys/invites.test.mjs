// Tests of the invitations (invites.mjs): a link the administrator sends, used once to create one's own account.
// node --test services/keys
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INVITE, parseInviteInput, cleanPolicy, newInvite, inviteState, adminView, publicView, parseAccept, findByCode,
  markUsed, pruneInvites, publicBase,
} from "./invites.mjs";

const NOW = Date.parse("2026-12-14T12:00:00Z");
const DAY = 86_400_000;
const ADMIN = { id: "admin1" };
const bytes = (n) => Buffer.alloc(n, 7);   // a fixed « random » source, so the tests know the code

const guestPolicy = {
  IsAdministrator: false, EnableAllFolders: false, EnabledFolders: ["f1a2", "b3c4"], EnableContentDownloading: false,
  RemoteClientBitrateLimit: 8_000_000, MaxActiveSessions: 2, SyncPlayAccess: "JoinGroups", BlockedTags: [],
};

test("an invitation is a profile type and an optional note; the administrator role can never be given", () => {
  assert.deepEqual(parseInviteInput({ note: "  Mamie ", preset: "guest", policy: guestPolicy }),
    { note: "Mamie", preset: "guest", policy: cleanPolicy(guestPolicy) });
  assert.throws(() => parseInviteInput({ preset: "admin", policy: {} }), /type de profil/);
  assert.throws(() => parseInviteInput({ preset: "adult" }), /réglages/);
  assert.throws(() => parseInviteInput({ preset: "adult", policy: [] }), /réglages/);
  assert.throws(() => parseInviteInput(null), /type de profil/);
  assert.equal(parseInviteInput({ note: "x".repeat(200), preset: "adult", policy: {} }).note.length, INVITE.noteMax);
});

test("cleanPolicy keeps only the profile's limits, with the right types, and never an administrator", () => {
  const p = cleanPolicy({
    ...guestPolicy, IsAdministrator: true, IsDisabled: true, EnableContentDeletion: true,
    AuthenticationProviderId: "evil", PasswordResetProviderId: "evil", EnabledFolders: ["ok", 3, "x".repeat(200)],
    MaxActiveSessions: "2", MaxParentalRating: 10,
  });
  assert.equal(p.IsAdministrator, false);
  assert.equal(p.IsDisabled, false);
  assert.equal(p.EnableContentDeletion, false);
  assert.equal("AuthenticationProviderId" in p, false);
  assert.equal("PasswordResetProviderId" in p, false);
  assert.deepEqual(p.EnabledFolders, ["ok"]);
  assert.equal("MaxActiveSessions" in p, false, "a wrong type is dropped, the server keeps its default");
  assert.equal(p.MaxParentalRating, 10);
  assert.equal(p.SyncPlayAccess, "JoinGroups");
  assert.equal(cleanPolicy({ SyncPlayAccess: "Everything" }).SyncPlayAccess, undefined);
  assert.deepEqual(cleanPolicy({ AccessSchedules: [{ DayOfWeek: "Weekend", StartHour: 9, EndHour: 20, Id: 4, UserId: "x" },
    { DayOfWeek: "Someday", StartHour: 9, EndHour: 20 }, { DayOfWeek: "Monday", StartHour: 30, EndHour: 20 }] }).AccessSchedules,
    [{ DayOfWeek: "Weekend", StartHour: 9, EndHour: 20 }], "allowed hours keep only a known day and hours of the day");
});

test("a new invitation has a long random code, lasts 7 days and is not used yet", () => {
  const inv = newInvite({ note: "Mamie", preset: "guest", policy: cleanPolicy(guestPolicy) }, ADMIN, NOW, bytes);
  assert.match(inv.code, /^[A-Za-z0-9_-]{32}$/);
  assert.match(inv.id, /^[A-Za-z0-9_-]{12}$/);
  assert.notEqual(inv.id, inv.code.slice(0, 12), "the id shown in lists says nothing of the code");
  assert.equal(inv.expiresAt, new Date(NOW + INVITE.validDays * DAY).toISOString());
  assert.equal(inv.createdBy, "admin1");
  assert.equal(inv.usedAt, null);
  assert.equal(inviteState(inv, NOW), "open");
  assert.equal(inviteState(inv, NOW + INVITE.validDays * DAY + 1), "expired");
  assert.equal(inviteState(markUsed(inv, { id: "u2", name: "Mamie" }, NOW + 1000), NOW + 2000), "used");
});

test("the administrator sees each invitation with its link code; the invited person sees only what they need", () => {
  const inv = newInvite({ note: "Mamie", preset: "guest", policy: {} }, ADMIN, NOW, bytes);
  assert.deepEqual(adminView(inv, NOW), {
    id: inv.id, code: inv.code, note: "Mamie", preset: "guest", label: "Invité", createdAt: inv.createdAt,
    expiresAt: inv.expiresAt, state: "open", usedBy: "",
  });
  assert.deepEqual(publicView(inv, NOW), { state: "open", note: "Mamie", label: "Invité", expiresAt: inv.expiresAt });
  const used = markUsed(inv, { id: "u2", name: "Mamie" }, NOW + 1000);
  assert.equal(adminView(used, NOW).usedBy, "Mamie");
  assert.deepEqual(publicView(used, NOW), { state: "used" }, "a used link says nothing more");
  assert.deepEqual(publicView(inv, NOW + 8 * DAY), { state: "expired" });
});

test("a code is found only when it matches exactly", () => {
  const a = newInvite({ note: "", preset: "adult", policy: {} }, ADMIN, NOW, bytes);
  const b = { ...a, id: "other", code: "B".repeat(32) };
  assert.equal(findByCode([b, a], a.code), a);
  assert.equal(findByCode([a, b], a.code.slice(0, 31)), null);
  assert.equal(findByCode([a, b], `${a.code}x`), null);
  assert.equal(findByCode([a], ""), null);
  assert.equal(findByCode([a], 42), null);
});

test("the invited person picks a name the server accepts and a password of 6 characters or more", () => {
  assert.deepEqual(parseAccept({ name: "  Marie-Claude ", password: "secret12" }), { name: "Marie-Claude", password: "secret12" });
  assert.deepEqual(parseAccept({ name: "Zoé O'Neil", password: "abcdefgh" }).name, "Zoé O'Neil");
  assert.throws(() => parseAccept({ name: "", password: "abcdefgh" }), /prénom/);
  assert.throws(() => parseAccept({ name: "a<b>", password: "abcdefgh" }), /lettres/);
  assert.throws(() => parseAccept({ name: "x".repeat(41), password: "abcdefgh" }), /40/);
  assert.throws(() => parseAccept({ name: "Léa", password: "abc" }), /8 caractères/);
  assert.throws(() => parseAccept({ name: "Léa", password: "x".repeat(129) }), /long/);
  assert.throws(() => parseAccept(null), /prénom/);
});

test("used or expired invitations are kept 30 days for the list, then forgotten", () => {
  const open = newInvite({ note: "", preset: "adult", policy: {} }, ADMIN, NOW, bytes);
  const oldUsed = markUsed({ ...open, id: "u" }, { id: "x", name: "X" }, NOW - 31 * DAY);
  const recentUsed = markUsed({ ...open, id: "r" }, { id: "y", name: "Y" }, NOW - 2 * DAY);
  const longExpired = { ...open, id: "e", expiresAt: new Date(NOW - 31 * DAY).toISOString() };
  assert.deepEqual(pruneInvites([open, oldUsed, recentUsed, longExpired], NOW).map((i) => i.id), [open.id, "r"]);
});

test("the link points to the public address when remote access is set, else to the page's own address", () => {
  assert.equal(publicBase({ remote: { name: "monkino", set: true } }), "https://monkino.duckdns.org");
  assert.equal(publicBase({ remote: { name: "", set: false } }), "");
  assert.equal(publicBase({ remote: { name: "bad name!", set: true } }), "");
});
