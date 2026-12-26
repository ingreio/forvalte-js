import { test } from "node:test";
import assert from "node:assert/strict";
import { ForvalteClient, ForvalteError } from "../dist/index.js";

const mock = (status, body, headers = {}) => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  };
  return { calls, fetch };
};
const mk = (m, extra = {}) => new ForvalteClient({ baseUrl: "https://f.test/", apiKey: "sk_x", fetch: m.fetch, ...extra });

test("server key GET with bearer, no user token", async () => {
  const m = mock(200, { plan: "pro" });
  assert.equal((await mk(m).entitlement("c1")).plan, "pro");
  assert.equal(m.calls[0].url, "https://f.test/v1/customers/c1/entitlement");
  assert.equal(m.calls[0].headers.Authorization, "Bearer sk_x");
  assert.equal(m.calls[0].headers["X-Forvalte-User-Token"], undefined);
});
test("publishable key sends X-Forvalte-User-Token", async () => {
  const m = mock(200, { offerings: [] });
  await mk(m, { apiKey: "pk_x", userToken: "ut_1" }).offerings();
  assert.equal(m.calls[0].headers.Authorization, "Bearer pk_x");
  assert.equal(m.calls[0].headers["X-Forvalte-User-Token"], "ut_1");
});
test("customer id is URL-escaped", async () => {
  const m = mock(200, {});
  await mk(m).entitlement("a/b c?d#e");
  assert.equal(m.calls[0].url, "https://f.test/v1/customers/a%2Fb%20c%3Fd%23e/entitlement");
});
test("checkout accepts polar and paddle providers", async () => {
  const m = mock(200, {});
  const c = mk(m);
  await c.checkout("c", { offeringId: "o", provider: "polar" });
  await c.checkout("c", { offeringId: "o", provider: "paddle" });
  assert.deepEqual(m.calls.map((x) => JSON.parse(x.body).provider), ["polar", "paddle"]);
});
test("checkout accepts the square provider", async () => {
  const m = mock(200, {});
  const c = mk(m);
  await c.checkout("c", { offeringId: "o", provider: "square" });
  assert.equal(JSON.parse(m.calls[0].body).provider, "square");
});
test("POST/PUT bodies, methods and idempotency keys", async () => {
  const m = mock(200, {});
  const c = mk(m);
  await c.checkout("c", { offeringId: "o", quantity: 2, email: "a@b.c" });
  await c.checkout("c", { offeringId: "o", quantity: 2, provider: "paypal" });
  await c.portal("c");
  await c.seats("c", { subscriptionId: "s", quantity: 3 });
  await c.updatePlan("c", { subscriptionId: "s", offeringId: "o2" });
  await c.issueLicense("c", { label: "L" });
  await c.release("c");
  assert.deepEqual(m.calls.map((x) => `${x.method} ${new URL(x.url).pathname}`), [
    "POST /v1/customers/c/checkout", "POST /v1/customers/c/checkout", "POST /v1/customers/c/portal", "PUT /v1/customers/c/seats",
    "PUT /v1/customers/c/plan", "POST /v1/customers/c/licenses", "DELETE /v1/customers/c"]);
  assert.deepEqual(JSON.parse(m.calls[0].body), { offeringId: "o", quantity: 2, email: "a@b.c" });
  assert.deepEqual(JSON.parse(m.calls[1].body), { offeringId: "o", quantity: 2, provider: "paypal" });
  assert.equal(m.calls[6].body, undefined);
  assert.equal(new Set(m.calls.map((x) => x.headers["Idempotency-Key"])).size, 7);
});
test("public license endpoints send no credentials", async () => {
  const m = mock(200, { keys: [] });
  const c = mk(m, { userToken: "ut" });
  await c.licenseKeys("my app");
  await c.refreshLicense("my app", "lk_1");
  await c.recoverLicense("my app", "a@b.c");
  assert.equal(m.calls[0].url, "https://f.test/v1/apps/my%20app/license-keys");
  assert.equal(m.calls[1].url, "https://f.test/v1/apps/my%20app/licenses/refresh");
  assert.deepEqual(JSON.parse(m.calls[1].body), { licenseKey: "lk_1" });
  assert.deepEqual(JSON.parse(m.calls[2].body), { email: "a@b.c" });
  for (const x of m.calls) { assert.equal(x.headers.Authorization, undefined); assert.equal(x.headers["X-Forvalte-User-Token"], undefined); }
});
test("direct licensing uses server credentials and preserves an empty expiry", async () => {
  const issue = mock(200, { id: "lic/1", license: "fixture", licenseKey: "fixture", keyId: "k1" });
  const extend = mock(200, { id: "lic/1", license: "new-fixture", keyId: "k1" });
  const revoke = mock(200, { id: "lic/1", revoked: true });
  const request = { planId: "pro", customerId: "buyer", capacity: 3, expiresAt: "2030-01-01T00:00:00Z" };
  const issued = await mk(issue).issueDirectLicense(request, "retry-key");
  const extended = await mk(extend).extendLicense(issued.id, { expiresAt: "", label: "" });
  assert.equal(extended.id, issued.id);
  assert.equal((await mk(revoke).revokeLicense(issued.id)).revoked, true);
  assert.equal(issue.calls[0].headers["Idempotency-Key"], "retry-key");
  assert.deepEqual(JSON.parse(issue.calls[0].body), request);
  assert.deepEqual(JSON.parse(extend.calls[0].body), { expiresAt: "", label: "" });
  assert.equal(revoke.calls[0].body, undefined);
  const calls = [...issue.calls, ...extend.calls, ...revoke.calls];
  assert.deepEqual(calls.map(x => [x.method, new URL(x.url).pathname]), [
    ["POST", "/v1/licenses"], ["PATCH", "/v1/licenses/lic%2F1"], ["DELETE", "/v1/licenses/lic%2F1"],
  ]);
  assert.ok(calls.every(x => x.headers.Authorization === "Bearer sk_x"));
});
test("buyUrl", () => {
  assert.equal(mk(mock(200, {})).buyUrl("my app", "life/time"), "https://f.test/buy/my%20app/life%2Ftime");
});
test("ForvalteError parses the envelope", async () => {
  const m = mock(409, { error: { code: "purchase_unbound", message: "nope", requestId: "r1", nextAction: "finish" } });
  await assert.rejects(mk(m).entitlement("c"), (e) =>
    e instanceof ForvalteError && e.status === 409 && e.code === "purchase_unbound" && e.message === "nope" &&
    e.requestId === "r1" && e.nextAction === "finish" && !e.retryable);
});
test("non-JSON 503 is retryable; header request id used", async () => {
  const m = mock(503, "bad gateway", { "x-request-id": "h1" });
  await assert.rejects(mk(m).offerings(), (e) => e.status === 503 && e.code === "http_503" && e.requestId === "h1" && e.retryable);
});
test("network failure maps to retryable ForvalteError", async () => {
  const c = new ForvalteClient({ baseUrl: "https://f.test", apiKey: "k", fetch: async () => { throw new TypeError("down"); } });
  await assert.rejects(c.offerings(), (e) => e instanceof ForvalteError && e.status === 0 && e.code === "network_error" && e.retryable);
});
test("microsoft purchase context, transaction submit and license exchange", async () => {
  const m = mock(200, { provider: "microsoft", id: "ctx", productId: "9N1", appAccountToken: "ctx", collectionsServiceTicket: "t1", purchaseServiceTicket: "t2" });
  const c = mk(m, { userToken: "ut" });
  const ctx = await c.purchaseContext("c", { offeringId: "o", provider: "microsoft", quantity: 1 });
  assert.equal(ctx.collectionsServiceTicket, "t1");
  assert.equal(ctx.purchaseServiceTicket, "t2");
  const ev = { provider: "microsoft", storeId: "9N1", collectionsId: "col", purchaseId: "pur" };
  await c.submitPurchase("c", { purchaseContextId: "ctx", evidence: ev, trackingId: "trk" }, "microsoft:k");
  await c.submitPurchase("c", { evidence: { provider: "google", purchaseToken: "p" }, trackingId: "ignored" }, "google:k");
  await c.exchangeLicense("my app", ev, "Desk");
  await c.exchangeLicense("my app", { provider: "apple", signedTransaction: "jws" });
  assert.deepEqual(JSON.parse(m.calls[0].body), { offeringId: "o", provider: "microsoft", quantity: 1 });
  assert.equal(m.calls[1].url, "https://f.test/v1/customers/c/microsoft/transactions");
  assert.deepEqual(JSON.parse(m.calls[1].body), { storeId: "9N1", collectionsId: "col", purchaseId: "pur", purchaseContextId: "ctx", trackingId: "trk" });
  assert.equal(m.calls[1].headers["Idempotency-Key"], "microsoft:k");
  assert.equal(m.calls[2].url, "https://f.test/v1/customers/c/purchases");
  assert.deepEqual(JSON.parse(m.calls[2].body), { evidence: { provider: "google", purchaseToken: "p" } });
  assert.equal(m.calls[3].url, "https://f.test/v1/apps/my%20app/licenses/exchange");
  assert.deepEqual(JSON.parse(m.calls[3].body), { provider: "microsoft", storeId: "9N1", collectionsId: "col", purchaseId: "pur", label: "Desk" });
  assert.deepEqual(JSON.parse(m.calls[4].body), { evidence: { provider: "apple", signedTransaction: "jws" } });
  for (const x of m.calls.slice(3)) { assert.equal(x.headers.Authorization, undefined); assert.equal(x.headers["X-Forvalte-User-Token"], undefined); }
});
