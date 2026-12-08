// Tests of the automatic backups' choices (lib.mjs): settings, when, what to remove, which file.
// node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, adoptable, backupView, failureMessage, isDue, localFile, nextRun, parseSettings, settingsOf, toPrune } from "./lib.mjs";

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const on = { ...DEFAULTS, enabled: true };

test("settings: only on/off, day/week/month and 1 to 30 kept are accepted", () => {
  assert.deepEqual(parseSettings({ enabled: true, every: "day", keep: 7 }), { ...DEFAULTS, enabled: true, every: "day", keep: 7 });
  assert.equal(parseSettings({ keep: 2 }, on).enabled, true);
  assert.throws(() => parseSettings({ every: "hour" }), { status: 400 });
  assert.throws(() => parseSettings({ keep: 0 }), { status: 400 });
  assert.throws(() => parseSettings({ keep: 2.5 }), { status: 400 });
  assert.throws(() => parseSettings({ enabled: "yes" }), { status: 400 });
  assert.throws(() => parseSettings(null), { status: 400 });
  assert.deepEqual(settingsOf({ every: "nope" }), DEFAULTS);
  assert.deepEqual(settingsOf(undefined), DEFAULTS);
});

test("the first backup is the next night, then one period after the last success", () => {
  assert.equal(nextRun(DEFAULTS, {}, at(2026, 12, 6)), null);
  assert.equal(nextRun(on, {}, at(2026, 12, 6, 14)), at(2026, 12, 7, 3));
  assert.equal(nextRun(on, {}, at(2026, 12, 6, 1)), at(2026, 12, 6, 3));
  const last = { lastSuccess: new Date(at(2026, 12, 6, 3, 2)).toISOString() };
  assert.equal(nextRun(on, last, at(2026, 12, 8)), at(2026, 12, 13, 3));
  assert.equal(nextRun({ ...on, every: "day" }, last, at(2026, 12, 6, 9)), at(2026, 12, 7, 3));
  assert.equal(isDue(on, last, at(2026, 12, 13, 2, 59)), false);
  assert.equal(isDue(on, last, at(2026, 12, 13, 3)), true);
  // Computer off that night: due as soon as it is back.
  assert.equal(isDue(on, last, at(2026, 12, 20, 18)), true);
});

test("the very first automatic backup becomes due once its scheduled night arrives", () => {
  const armedAfternoon = { enabledAt: new Date(at(2026, 12, 6, 14)).toISOString() };
  assert.equal(nextRun(on, armedAfternoon, at(2026, 12, 6, 20)), at(2026, 12, 7, 3));
  assert.equal(isDue(on, armedAfternoon, at(2026, 12, 7, 2, 59)), false);
  assert.equal(isDue(on, armedAfternoon, at(2026, 12, 7, 3, 0)), true);
  assert.equal(isDue(on, armedAfternoon, at(2026, 12, 8, 12, 0)), true);
  // Enabled after midnight before 03:00: due at 03:00 that same night.
  const armedLate = { enabledAt: new Date(at(2026, 12, 6, 1)).toISOString() };
  assert.equal(nextRun(on, armedLate, at(2026, 12, 6, 2)), at(2026, 12, 6, 3));
  assert.equal(isDue(on, armedLate, at(2026, 12, 6, 3, 5)), true);
});

test("a failure is tried again an hour later", () => {
  const failed = { lastSuccess: new Date(at(2026, 11, 1, 3)).toISOString(), lastAttempt: new Date(at(2026, 12, 6, 3)).toISOString(), lastError: "x" };
  assert.equal(nextRun(on, failed, at(2026, 12, 6, 3, 1)), at(2026, 12, 6, 4));
  assert.equal(isDue(on, failed, at(2026, 12, 6, 3, 30)), false);
});

test("only the newest automatic backups are kept", () => {
  const made = ["a", "b", "c", "d", "e"].map((name) => ({ name }));
  assert.deepEqual(toPrune(made, 3).map((m) => m.name), ["a", "b"]);
  assert.deepEqual(toPrune(made, 5), []);
  assert.deepEqual(toPrune([], 2), []);
});

test("only a .zip in the server's backups folder maps to a file here", () => {
  assert.equal(localFile("/config/data/backups/jellyfin-backup-20261206030000.zip"), "/kino-config/data/backups/jellyfin-backup-20261206030000.zip");
  assert.equal(localFile("/config/data/backups/../jellyfin.db"), null);
  assert.equal(localFile("/config/data/backups/sub/x.zip"), null);
  assert.equal(localFile("/config/data/jellyfin.db"), null);
  assert.equal(localFile("/config/data/backups/x.db"), null);
  assert.equal(localFile("/etc/passwd"), null);
  assert.equal(localFile(null), null);
});

test("the page sees the next run, the last success and a failure only while it is the latest news", () => {
  const now = at(2026, 12, 6, 12);
  const failed = { lastSuccess: new Date(at(2026, 12, 1)).toISOString(), lastAttempt: new Date(at(2026, 12, 6, 3)).toISOString(), lastError: "Le serveur Kino ne répondait pas.", made: [{ name: "a.zip" }] };
  const v = backupView(on, failed, now, { keyReady: true });
  assert.equal(v.lastError, "Le serveur Kino ne répondait pas.");
  assert.deepEqual(v.made, ["a.zip"]);
  assert.equal(v.next, new Date(now).toISOString());   // overdue retry: « as soon as possible »
  assert.equal(backupView(on, { ...failed, lastSuccess: new Date(at(2026, 12, 6, 4)).toISOString() }, now, { keyReady: true }).lastError, null);
  assert.equal(backupView(DEFAULTS, {}, now, { keyReady: false }).next, null);
  assert.match(failureMessage(401), /Clés et services/);
  assert.match(failureMessage(404), /trop ancien/);
  assert.match(failureMessage(null), /ne répondait pas/);
});

test("a backup whose answer was lost is found again, once, only if it is a backup file", () => {
  const since = Date.parse("2026-12-06T03:00:00Z");
  const list = [
    { DateCreated: "2026-12-06T03:20:00Z", Path: "/config/data/backups/late.zip" },
    { DateCreated: "2026-12-06T03:05:00Z", Path: "/config/data/backups/known.zip" },
    { DateCreated: "2026-12-05T18:00:00Z", Path: "/config/data/backups/before.zip" },
    { DateCreated: "2026-12-06T03:30:00Z", Path: "/elsewhere/odd.zip" },
  ];
  assert.deepEqual(adoptable(list, [{ name: "known.zip" }], since).map((m) => m.name), ["late.zip"]);
  assert.deepEqual(adoptable([{ DateCreated: "bad-date", Path: "/config/data/backups/x.zip" }], [], 0), []);
  assert.deepEqual(adoptable(null, [], since), []);
});

test("the page never gets a broken date, and sees the warning", () => {
  const v = backupView(DEFAULTS, { lastSuccess: "garbage", warning: "Attention" }, Date.now(), { keyReady: true });
  assert.equal(v.lastSuccess, null);
  assert.equal(v.warning, "Attention");
});
