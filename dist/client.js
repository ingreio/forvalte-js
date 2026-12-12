export class ForvalteError extends Error {
    status;
    code;
    requestId;
    nextAction;
    constructor(status, code, message, requestId = "", nextAction) {
        super(message);
        this.status = status;
        this.code = code;
        this.requestId = requestId;
        this.nextAction = nextAction;
        this.name = "ForvalteError";
    }
    get retryable() { return this.status === 0 || this.status === 503 || this.nextAction === "retry"; }
}
const uuid = () => globalThis.crypto.randomUUID();
export class ForvalteClient {
    o;
    base;
    constructor(o) {
        this.o = o;
        this.base = o.baseUrl.replace(/\/+$/, "");
    }
    async send(method, path, body, o = {}) {
        const headers = { Accept: "application/json" };
        if (o.auth !== false) {
            headers.Authorization = `Bearer ${this.o.apiKey}`;
            if (this.o.userToken)
                headers["X-Forvalte-User-Token"] = this.o.userToken;
        }
        if (o.idem)
            headers["Idempotency-Key"] = typeof o.idem === "string" ? o.idem : uuid();
        if (body !== undefined)
            headers["Content-Type"] = "application/json";
        let res;
        try {
            res = await (this.o.fetch ?? globalThis.fetch)(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        }
        catch (e) {
            throw new ForvalteError(0, "network_error", String(e), "", "retry");
        }
        const text = await res.text();
        const reqId = res.headers.get("x-request-id") ?? "";
        let data;
        try {
            data = text ? JSON.parse(text) : undefined;
        }
        catch {
            data = undefined;
        }
        if (res.ok)
            return data;
        const e = data?.error;
        throw new ForvalteError(res.status, e?.code ?? `http_${res.status}`, e?.message ?? (text || res.statusText), e?.requestId ?? reqId, e?.nextAction ?? (res.status === 503 ? "retry" : undefined));
    }
    c = (id, suffix = "") => `/v1/customers/${encodeURIComponent(id)}${suffix}`;
    a = (app, suffix) => `/v1/apps/${encodeURIComponent(app)}${suffix}`;
    offerings() { return this.send("GET", "/v1/offerings"); }
    entitlement(customerId) { return this.send("GET", this.c(customerId, "/entitlement")); }
    checkout(customerId, req) { return this.send("POST", this.c(customerId, "/checkout"), req, { idem: true }); }
    purchaseContext(customerId, req) { return this.send("POST", this.c(customerId, "/purchase-contexts"), req, { idem: true }); }
    /** Pass a key derived from the evidence so a retried submit replays instead of re-running. Microsoft evidence goes to its transactions endpoint. */
    submitPurchase(customerId, req, idempotencyKey) {
        if (req.evidence.provider === "microsoft") {
            const { provider: _, ...ev } = req.evidence;
            return this.send("POST", this.c(customerId, "/microsoft/transactions"), { ...ev, purchaseContextId: req.purchaseContextId, trackingId: req.trackingId }, { idem: idempotencyKey });
        }
        return this.send("POST", this.c(customerId, "/purchases"), { purchaseContextId: req.purchaseContextId, evidence: req.evidence }, { idem: idempotencyKey });
    }
    submitRestore(customerId, req, idempotencyKey) { return this.send("POST", this.c(customerId, "/restores"), req, { idem: idempotencyKey }); }
    portal(customerId) { return this.send("POST", this.c(customerId, "/portal"), {}, { idem: true }); }
    seats(customerId, req) { return this.send("PUT", this.c(customerId, "/seats"), req, { idem: true }); }
    updatePlan(customerId, req) { return this.send("PUT", this.c(customerId, "/plan"), req, { idem: true }); }
    issueLicense(customerId, req = {}) { return this.send("POST", this.c(customerId, "/licenses"), req, { idem: true }); }
    issueDirectLicense(req, idempotencyKey) {
        return this.send("POST", "/v1/licenses", req, { idem: idempotencyKey ?? true });
    }
    extendLicense(id, req) {
        return this.send("PATCH", `/v1/licenses/${encodeURIComponent(id)}`, req);
    }
    revokeLicense(id) {
        return this.send("DELETE", `/v1/licenses/${encodeURIComponent(id)}`);
    }
    /** Registers or updates a customer's name and email (omitted keeps, "" clears). Call at signup/login; it never grants access. */
    identify(req) {
        const { id, name, email } = req;
        return this.send("PUT", this.c(id), { name, email });
    }
    release(customerId) { return this.send("DELETE", this.c(customerId), undefined, { idem: true }); }
    refreshLicense(app, licenseKey) { return this.send("POST", this.a(app, "/licenses/refresh"), { licenseKey }, { auth: false }); }
    /** Trades a store's one-time purchase evidence for a license. Public: the purchase is the proof. */
    exchangeLicense(app, evidence, label) {
        const body = evidence.provider === "microsoft" ? { ...evidence, label } : { evidence, label };
        return this.send("POST", this.a(app, "/licenses/exchange"), body, { auth: false });
    }
    licenseKeys(app) { return this.send("GET", this.a(app, "/license-keys"), undefined, { auth: false }); }
    recoverLicense(app, email) { return this.send("POST", this.a(app, "/licenses/recover"), { email }, { auth: false }); }
    /** Browser URL that starts an accountless one-time purchase (redirects to Stripe Checkout). */
    buyUrl(app, offering) { return `${this.base}/buy/${encodeURIComponent(app)}/${encodeURIComponent(offering)}`; }
}
