import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyWebhook } from "../dist/index.js";

const v = JSON.parse(readFileSync(new URL("../testdata/webhook-vectors.json", import.meta.url)));

for (const c of v.cases) {
  test(`vector ${c.name}`, async () => {
    assert.equal(await verifyWebhook(c.body, c.header, v.secret, v.now, v.toleranceSeconds), c.valid);
  });
}
test("raw bytes body and default tolerance", async () => {
  const c = v.cases.find((x) => x.name === "valid");
  assert.equal(await verifyWebhook(new TextEncoder().encode(c.body), c.header, v.secret, v.now), true);
  assert.equal(await verifyWebhook(c.body, c.header, v.secret + "x", v.now), false);
  assert.equal(await verifyWebhook(c.body, "", v.secret, v.now), false);
});
