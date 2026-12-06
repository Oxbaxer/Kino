// Tests of the download sources' choices (indexers.mjs): what is offered, what is asked, what is sent.
// node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndexer, catalogView, formOf, indexerView, prowlarrMessage } from "./indexers.mjs";
import { InputError } from "./lib.mjs";

const base = (name, value = null) => ({ name, type: "number", value, advanced: true });
const c411 = {
  definitionName: "c411", name: "C411", description: "C411 is a <b>FRENCH</b> Private Torrent Tracker", language: "fr-FR",
  privacy: "private", protocol: "torrent", implementation: "Cardigann", indexerUrls: ["https://c411.org/"],
  fields: [
    { name: "definitionFile", type: "textbox", value: "c411", hidden: "hidden" },
    { name: "baseUrl", type: "select", value: null },
    base("baseSettings.queryLimit"), base("torrentBaseSettings.seedRatio"),
    { name: "apikey", type: "textbox", label: "API Key", value: null },
    { name: "info_key", type: "info", label: "About your API key", value: "Find it on the <a href=\"https://c411.org/user/integrations\" target=\"_blank\">C411 API</a> page." },
    { name: "info_flaresolverr", type: "info", value: "May need FlareSolverr" },
    { name: "apiurl", type: "textbox", label: "API URL", value: "api.c411.org" },
    { name: "multilang", type: "checkbox", value: false },
  ],
};

test("the catalogue keeps torrent sites a person can add, and marks those already there", () => {
  const schema = [
    c411,
    { ...c411, definitionName: "nzb", name: "Some Usenet", protocol: "usenet" },
    { ...c411, definitionName: "Torznab", name: "Generic Torznab", implementation: "Torznab" },
  ];
  const view = catalogView(schema, [{ definitionName: "c411" }]);
  assert.equal(view.length, 1);
  assert.deepEqual(view[0], {
    id: "c411", name: "C411", description: "C411 is a FRENCH Private Torrent Tracker", language: "fr-FR",
    privacy: "private", url: "https://c411.org/", added: true,
  });
});

test("a site asks only for what has no default, in French, with its help link", () => {
  const form = formOf(c411);
  assert.deepEqual(form.fields, [{ name: "apikey", type: "text", label: "Clé API", required: true }]);
  assert.deepEqual(form.help, [{ text: "Find it on the C411 API page.", link: "https://c411.org/user/integrations" }]);
  assert.equal(form.cloudflare, true);
  assert.equal(form.captcha, false);
});

test("a filter or a 2FA code may stay empty, a login may not", () => {
  const site = { ...c411, fields: [
    { name: "username", type: "textbox", label: "Username", value: null },
    { name: "2facode", type: "textbox", label: "2FA code", value: null },
    { name: "uploader", type: "textbox", label: "Filter by Uploader", value: null },
  ] };
  assert.deepEqual(formOf(site).fields.map((f) => [f.label, f.required]),
    [["Nom d’utilisateur", true], ["Code de double authentification (si tu l’as activée)", false], ["Filter by Uploader", false]]);
  const body = buildIndexer(site, { username: "moi" }, 1);
  assert.equal(body.fields.find((f) => f.name === "2facode").value, null);
});

test("a new source keeps the site's defaults, its first address and the given values", () => {
  const body = buildIndexer(c411, { apikey: "  abc123  " }, 3);
  const value = (n) => body.fields.find((f) => f.name === n).value;
  assert.equal(value("apikey"), "abc123");
  assert.equal(value("baseUrl"), "https://c411.org/");
  assert.equal(value("apiurl"), "api.c411.org");
  assert.equal(body.enable, true);
  assert.equal(body.appProfileId, 3);
  assert.throws(() => buildIndexer(c411, {}, 1), InputError);
});

test("my sources say which ones Prowlarr paused after failures", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const list = [
    { id: 1, name: "C411", definitionName: "c411", enable: true, privacy: "private", indexerUrls: ["https://c411.org"] },
    { id: 2, name: "Torrent9", definitionName: "torrent9", enable: false, privacy: "public", indexerUrls: [] },
  ];
  const statuses = [{ indexerId: 1, initialFailure: "2026-12-06T10:00:00Z", mostRecentFailure: "2026-12-06T11:50:00Z", disabledTill: "2026-12-06T12:30:00Z" }];
  const [one, two] = indexerView(list, statuses, now);
  assert.deepEqual(one.failing, { since: "2026-12-06T10:00:00Z", until: "2026-12-06T12:30:00Z" });
  assert.equal(two.failing, null);
  assert.equal(two.enabled, false);
  assert.equal(indexerView([{ ...list[0], name: "Generic Torznab", indexerUrls: ["https://www.c411.org"] }], [], now)[0].name, "c411.org");
  assert.equal(indexerView(list, [{ ...statuses[0], disabledTill: "2026-12-06T11:00:00Z" }], now)[0].failing, null);
});

test("Prowlarr's refusals are said in French with the site's own words", () => {
  const err = { status: 400, body: JSON.stringify([{ propertyName: "", errorMessage: "Unable to connect to indexer. 401 Unauthorized" }]) };
  assert.equal(prowlarrMessage(err), "Le site a refusé : Unable to connect to indexer. 401 Unauthorized");
  assert.equal(prowlarrMessage({ status: 400, body: "oops" }), "Le site a refusé ces informations.");
  assert.equal(prowlarrMessage({ status: 500 }), "Prowlarr ne répond pas. Réessaie dans un instant.");
});
