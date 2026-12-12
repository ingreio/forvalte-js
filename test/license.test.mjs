import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyLicense, LicenseError } from "../dist/index.js";

const v = JSON.parse(readFileSync(new URL("../testdata/license-vectors.json", import.meta.url)));
const keys = [{ keyId: v.keyId, publicKey: v.publicKey }];
const now = v.verificationTime;
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const reject = (p, reason) => assert.rejects(p, (e) => e instanceof LicenseError && e.reason === reason);

for (const c of v.cases) {
  test(`vector ${c.name}`, async () => {
    if (c.valid) assert.equal((await verifyLicense(c.license, "vector-app", keys, now)).app, "vector-app");
    else await assert.rejects(verifyLicense(c.license, "vector-app", keys, now), LicenseError);
  });
}
test("vector reasons", async () => {
  const by = Object.fromEntries(v.cases.map((c) => [c.name, c.license]));
  await reject(verifyLicense(by.tampered, "vector-app", keys, now), "invalid_signature");
  await reject(verifyLicense(by.expired, "vector-app", keys, now), "expired");
  await reject(verifyLicense(by.subscription, "other-app", keys, now), "app_mismatch");
  await reject(verifyLicense(by.subscription, "vector-app", [{ keyId: "x", publicKey: v.publicKey }], now), "unknown_key");
});
test("one-time license has no exp and verifies at any time", async () => {
  const c = v.cases.find((x) => x.name === "one_time");
  assert.equal((await verifyLicense(c.license, "vector-app", keys, 9e12)).exp, undefined);
});
test("wrong alg, typ, malformed token are rejected before signature use", async () => {
  const [h, p, s] = v.cases[1].license.split(".");
  const hdr = JSON.parse(Buffer.from(h, "base64url"));
  for (const [patch, reason] of [[{ alg: "HS256" }, "unsupported_algorithm"], [{ typ: "JWT" }, "invalid_type"], [{ kid: "nope" }, "unknown_key"]]) {
    await reject(verifyLicense(`${b64u({ ...hdr, ...patch })}.${p}.${s}`, "vector-app", keys, now), reason);
  }
  await reject(verifyLicense("a.b", "vector-app", keys, now), "malformed_token");
  await reject(verifyLicense(`${h}.${p}.`, "vector-app", keys, now), "malformed_token");
});
