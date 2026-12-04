// Tests of the stack linking helpers: node --test services/requests
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiKeyOf, withFields } from "./link.mjs";

test("apiKeyOf reads the key of a Servarr config.xml", () => {
  assert.equal(apiKeyOf("<Config>\n  <Port>7878</Port>\n  <ApiKey> abc123 </ApiKey>\n</Config>"), "abc123");
  assert.throws(() => apiKeyOf("<Config></Config>"), /no ApiKey/);
});

test("withFields sets fields by name and leaves the schema as it was", () => {
  const schema = { implementation: "QBittorrent", fields: [{ name: "host", value: "localhost" }, { name: "port", value: 8080 }, { name: "useSsl", value: false }] };
  const out = withFields(schema, { host: "gluetun", port: 8085, unknown: 1 });
  assert.deepEqual(out.fields.map((f) => f.value), ["gluetun", 8085, false]);
  assert.equal(schema.fields[0].value, "localhost");
  assert.equal(out.implementation, "QBittorrent");
});
