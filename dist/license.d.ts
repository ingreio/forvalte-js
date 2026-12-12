/** Offline verification of Forvalte license tokens (Ed25519 JWS) with WebCrypto. */
export interface PublicKeyEntry {
    keyId: string;
    publicKey: string;
}
export interface LicenseClaims {
    iss: string;
    app: string;
    jti: string;
    plan: string;
    entitlements: string[];
    capacity?: number;
    label?: string;
    iat: number;
    exp?: number;
}
export declare class LicenseError extends Error {
    readonly reason: string;
    constructor(reason: string, message?: string);
}
/** Verifies `token` for `expectedApp`; resolves with its claims or rejects with LicenseError. */
export declare function verifyLicense(token: string, expectedApp: string, keys: PublicKeyEntry[], nowUnix?: number): Promise<LicenseClaims>;
