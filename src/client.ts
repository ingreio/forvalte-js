/** Thin fetch client for the Forvalte API. Open string types: unknown server values pass through. */
export interface ClientOptions {
  baseUrl: string;
  /** Server key, or an app's publishable key when `userToken` is set. */
  apiKey: string;
  /** Sent as X-Forvalte-User-Token so a publishable key can act for one signed-in user. */
  userToken?: string;
  fetch?: typeof fetch;
}

export class ForvalteError extends Error {
  constructor(
    public readonly status: number, public readonly code: string, message: string,
    public readonly requestId = "", public readonly nextAction?: string,
  ) { super(message); this.name = "ForvalteError"; }
  get retryable(): boolean { return this.status === 0 || this.status === 503 || this.nextAction === "retry"; }
}

export type Provider = "stripe" | "apple" | "google" | "microsoft" | "paypal" | "polar" | "paddle" | "square" | (string & {});
export type Status = "trialing" | "active" | "ending" | "grace" | "inactive" | (string & {});
export interface Link { provider: Provider; url: string }
export interface Entitlement { plan: string; status: Status; capacity: number; subscriptions: Array<{ id: string } & Record<string, unknown>>; [k: string]: unknown }
export interface Offering { id: string; plan: string; interval: string; [k: string]: unknown }
export interface IssuedLicense { id?: string; license: string; licenseKey: string; keyId: string; expiresAt?: string }
export interface LicenseChanges { expiresAt?: string; capacity?: number; label?: string }
export type MicrosoftEvidence = { provider: "microsoft"; storeId: string; collectionsId: string; purchaseId?: string };
export type Evidence = { provider: "apple"; signedTransaction: string } | { provider: "google"; purchaseToken: string };
/** Evidence accepted by submitPurchase and exchangeLicense; Microsoft Store has no restore drain. */
export type StoreEvidence = Evidence | MicrosoftEvidence;
export interface PurchaseContext {
  provider: Provider; id: string; productId: string; appAccountToken: string; capacity?: number;
  basePlanId?: string; offerId?: string; replacement?: { oldPurchaseToken: string; replacementMode: string };
  /** Microsoft Store only: short-lived service tickets for the Windows client. */
  collectionsServiceTicket?: string; purchaseServiceTicket?: string;
}
export interface PurchaseResult { state: "verified" | (string & {}); entitlement: Entitlement }
export interface CustomerRelease { released: boolean; [k: string]: unknown }

const uuid = () => globalThis.crypto.randomUUID();

export class ForvalteClient {
  private readonly base: string;
  constructor(private readonly o: ClientOptions) { this.base = o.baseUrl.replace(/\/+$/, ""); }

  private async send<T>(method: string, path: string, body?: unknown, o: { auth?: boolean; idem?: boolean | string } = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (o.auth !== false) {
      headers.Authorization = `Bearer ${this.o.apiKey}`;
      if (this.o.userToken) headers["X-Forvalte-User-Token"] = this.o.userToken;
    }
    if (o.idem) headers["Idempotency-Key"] = typeof o.idem === "string" ? o.idem : uuid();
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res: Response;
    try {
      res = await (this.o.fetch ?? globalThis.fetch)(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) { throw new ForvalteError(0, "network_error", String(e), "", "retry"); }
    const text = await res.text();
    const reqId = res.headers.get("x-request-id") ?? "";
    let data: any;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
    if (res.ok) return data as T;
    const e = data?.error;
    throw new ForvalteError(res.status, e?.code ?? `http_${res.status}`, e?.message ?? (text || res.statusText), e?.requestId ?? reqId,
      e?.nextAction ?? (res.status === 503 ? "retry" : undefined));
  }

  private c = (id: string, suffix = "") => `/v1/customers/${encodeURIComponent(id)}${suffix}`;
  private a = (app: string, suffix: string) => `/v1/apps/${encodeURIComponent(app)}${suffix}`;

  offerings() { return this.send<{ offerings: Offering[] }>("GET", "/v1/offerings"); }
  entitlement(customerId: string) { return this.send<Entitlement>("GET", this.c(customerId, "/entitlement")); }
  checkout(customerId: string, req: { offeringId: string; quantity?: number; email?: string; provider?: "stripe" | "paypal" | "polar" | "paddle" | "square" }) { return this.send<Link>("POST", this.c(customerId, "/checkout"), req, { idem: true }); }
  purchaseContext(customerId: string, req: { offeringId: string; provider: "apple" | "google" | "microsoft"; quantity?: number }) { return this.send<PurchaseContext>("POST", this.c(customerId, "/purchase-contexts"), req, { idem: true }); }
  /** Pass a key derived from the evidence so a retried submit replays instead of re-running. Microsoft evidence goes to its transactions endpoint. */
  submitPurchase(customerId: string, req: { purchaseContextId?: string; evidence: StoreEvidence; trackingId?: string }, idempotencyKey: string) {
    if (req.evidence.provider === "microsoft") {
      const { provider: _, ...ev } = req.evidence;
      return this.send<PurchaseResult>("POST", this.c(customerId, "/microsoft/transactions"), { ...ev, purchaseContextId: req.purchaseContextId, trackingId: req.trackingId }, { idem: idempotencyKey });
    }
    return this.send<PurchaseResult>("POST", this.c(customerId, "/purchases"), { purchaseContextId: req.purchaseContextId, evidence: req.evidence }, { idem: idempotencyKey });
  }
  submitRestore(customerId: string, req: { evidence: Evidence }, idempotencyKey: string) { return this.send<PurchaseResult>("POST", this.c(customerId, "/restores"), req, { idem: idempotencyKey }); }
  portal(customerId: string) { return this.send<Link>("POST", this.c(customerId, "/portal"), {}, { idem: true }); }
  seats(customerId: string, req: { subscriptionId: string; quantity: number }) { return this.send<Entitlement>("PUT", this.c(customerId, "/seats"), req, { idem: true }); }
  updatePlan(customerId: string, req: { subscriptionId: string; offeringId: string; quantity?: number }) { return this.send<Entitlement>("PUT", this.c(customerId, "/plan"), req, { idem: true }); }
  issueLicense(customerId: string, req: { planId?: string; label?: string } = {}) { return this.send<IssuedLicense>("POST", this.c(customerId, "/licenses"), req, { idem: true }); }
  issueDirectLicense(req: LicenseChanges & { planId: string; customerId?: string }, idempotencyKey?: string) {
    return this.send<IssuedLicense & { id: string }>("POST", "/v1/licenses", req, { idem: idempotencyKey ?? true });
  }
  extendLicense(id: string, req: LicenseChanges) {
    return this.send<Omit<IssuedLicense, "licenseKey"> & { id: string }>("PATCH", `/v1/licenses/${encodeURIComponent(id)}`, req);
  }
  revokeLicense(id: string) {
    return this.send<{ id: string; revoked: true }>("DELETE", `/v1/licenses/${encodeURIComponent(id)}`);
  }
  /** Registers or updates a customer's name and email (omitted keeps, "" clears). Call at signup/login; it never grants access. */
  identify(req: { id: string; name?: string; email?: string }) {
    const { id, name, email } = req;
    return this.send<{ id: string }>("PUT", this.c(id), { name, email });
  }
  release(customerId: string) { return this.send<CustomerRelease>("DELETE", this.c(customerId), undefined, { idem: true }); }
  refreshLicense(app: string, licenseKey: string) { return this.send<Omit<IssuedLicense, "licenseKey">>("POST", this.a(app, "/licenses/refresh"), { licenseKey }, { auth: false }); }
  /** Trades a store's one-time purchase evidence for a license. Public: the purchase is the proof. */
  exchangeLicense(app: string, evidence: StoreEvidence, label?: string) {
    const body = evidence.provider === "microsoft" ? { ...evidence, label } : { evidence, label };
    return this.send<IssuedLicense>("POST", this.a(app, "/licenses/exchange"), body, { auth: false });
  }
  licenseKeys(app: string) { return this.send<{ keys: Array<{ keyId: string; publicKey: string }> }>("GET", this.a(app, "/license-keys"), undefined, { auth: false }); }
  recoverLicense(app: string, email: string) { return this.send<{ sent: true }>("POST", this.a(app, "/licenses/recover"), { email }, { auth: false }); }
  /** Browser URL that starts an accountless one-time purchase (redirects to Stripe Checkout). */
  buyUrl(app: string, offering: string): string { return `${this.base}/buy/${encodeURIComponent(app)}/${encodeURIComponent(offering)}`; }
}
