/** Thin fetch client for the Forvalte API. Open string types: unknown server values pass through. */
export interface ClientOptions {
    baseUrl: string;
    /** Server key, or an app's publishable key when `userToken` is set. */
    apiKey: string;
    /** Sent as X-Forvalte-User-Token so a publishable key can act for one signed-in user. */
    userToken?: string;
    fetch?: typeof fetch;
}
export declare class ForvalteError extends Error {
    readonly status: number;
    readonly code: string;
    readonly requestId: string;
    readonly nextAction?: string | undefined;
    constructor(status: number, code: string, message: string, requestId?: string, nextAction?: string | undefined);
    get retryable(): boolean;
}
export type Provider = "stripe" | "apple" | "google" | "microsoft" | "paypal" | "polar" | "paddle" | "square" | (string & {});
export type Status = "trialing" | "active" | "ending" | "grace" | "inactive" | (string & {});
export interface Link {
    provider: Provider;
    url: string;
}
export interface Entitlement {
    plan: string;
    status: Status;
    capacity: number;
    subscriptions: Array<{
        id: string;
    } & Record<string, unknown>>;
    [k: string]: unknown;
}
export interface Offering {
    id: string;
    plan: string;
    interval: string;
    [k: string]: unknown;
}
export interface IssuedLicense {
    id?: string;
    license: string;
    licenseKey: string;
    keyId: string;
    expiresAt?: string;
}
export interface LicenseChanges {
    expiresAt?: string;
    capacity?: number;
    label?: string;
}
export type MicrosoftEvidence = {
    provider: "microsoft";
    storeId: string;
    collectionsId: string;
    purchaseId?: string;
};
export type Evidence = {
    provider: "apple";
    signedTransaction: string;
} | {
    provider: "google";
    purchaseToken: string;
};
/** Evidence accepted by submitPurchase and exchangeLicense; Microsoft Store has no restore drain. */
export type StoreEvidence = Evidence | MicrosoftEvidence;
export interface PurchaseContext {
    provider: Provider;
    id: string;
    productId: string;
    appAccountToken: string;
    capacity?: number;
    basePlanId?: string;
    offerId?: string;
    replacement?: {
        oldPurchaseToken: string;
        replacementMode: string;
    };
    /** Microsoft Store only: short-lived service tickets for the Windows client. */
    collectionsServiceTicket?: string;
    purchaseServiceTicket?: string;
}
export interface PurchaseResult {
    state: "verified" | (string & {});
    entitlement: Entitlement;
}
export interface CustomerRelease {
    released: boolean;
    [k: string]: unknown;
}
export declare class ForvalteClient {
    private readonly o;
    private readonly base;
    constructor(o: ClientOptions);
    private send;
    private c;
    private a;
    offerings(): Promise<{
        offerings: Offering[];
    }>;
    entitlement(customerId: string): Promise<Entitlement>;
    checkout(customerId: string, req: {
        offeringId: string;
        quantity?: number;
        email?: string;
        provider?: "stripe" | "paypal" | "polar" | "paddle" | "square";
    }): Promise<Link>;
    purchaseContext(customerId: string, req: {
        offeringId: string;
        provider: "apple" | "google" | "microsoft";
        quantity?: number;
    }): Promise<PurchaseContext>;
    /** Pass a key derived from the evidence so a retried submit replays instead of re-running. Microsoft evidence goes to its transactions endpoint. */
    submitPurchase(customerId: string, req: {
        purchaseContextId?: string;
        evidence: StoreEvidence;
        trackingId?: string;
    }, idempotencyKey: string): Promise<PurchaseResult>;
    submitRestore(customerId: string, req: {
        evidence: Evidence;
    }, idempotencyKey: string): Promise<PurchaseResult>;
    portal(customerId: string): Promise<Link>;
    seats(customerId: string, req: {
        subscriptionId: string;
        quantity: number;
    }): Promise<Entitlement>;
    updatePlan(customerId: string, req: {
        subscriptionId: string;
        offeringId: string;
        quantity?: number;
    }): Promise<Entitlement>;
    issueLicense(customerId: string, req?: {
        planId?: string;
        label?: string;
    }): Promise<IssuedLicense>;
    issueDirectLicense(req: LicenseChanges & {
        planId: string;
        customerId?: string;
    }, idempotencyKey?: string): Promise<IssuedLicense & {
        id: string;
    }>;
    extendLicense(id: string, req: LicenseChanges): Promise<Omit<IssuedLicense, "licenseKey"> & {
        id: string;
    }>;
    revokeLicense(id: string): Promise<{
        id: string;
        revoked: true;
    }>;
    /** Registers or updates a customer's name and email (omitted keeps, "" clears). Call at signup/login; it never grants access. */
    identify(req: {
        id: string;
        name?: string;
        email?: string;
    }): Promise<{
        id: string;
    }>;
    release(customerId: string): Promise<CustomerRelease>;
    refreshLicense(app: string, licenseKey: string): Promise<Omit<IssuedLicense, "licenseKey">>;
    /** Trades a store's one-time purchase evidence for a license. Public: the purchase is the proof. */
    exchangeLicense(app: string, evidence: StoreEvidence, label?: string): Promise<IssuedLicense>;
    licenseKeys(app: string): Promise<{
        keys: Array<{
            keyId: string;
            publicKey: string;
        }>;
    }>;
    recoverLicense(app: string, email: string): Promise<{
        sent: true;
    }>;
    /** Browser URL that starts an accountless one-time purchase (redirects to Stripe Checkout). */
    buyUrl(app: string, offering: string): string;
}
