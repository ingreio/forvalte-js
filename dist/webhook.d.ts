/**
 * Resolves true only when one `v1` signature matches the raw `body` and `t` is
 * within `toleranceSeconds` of `nowUnix`. Comparison uses WebCrypto HMAC verify (constant time).
 */
export declare function verifyWebhook(body: string | Uint8Array, header: string, secret: string, nowUnix?: number, toleranceSeconds?: number): Promise<boolean>;
