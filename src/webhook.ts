/** Verification of Forvalte outbound webhooks: `Forvalte-Signature: t=<unix>,v1=<hex hmac-sha256(secret, t + "." + body)>`. */
const enc = new TextEncoder();

/**
 * Resolves true only when one `v1` signature matches the raw `body` and `t` is
 * within `toleranceSeconds` of `nowUnix`. Comparison uses WebCrypto HMAC verify (constant time).
 */
export async function verifyWebhook(
  body: string | Uint8Array, header: string, secret: string,
  nowUnix: number = Math.floor(Date.now() / 1000), toleranceSeconds = 300,
): Promise<boolean> {
  let t: string | undefined;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t") t = v;
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v ?? "")) sigs.push(v);
  }
  if (!t || !/^\d+$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(nowUnix - Number(t)) > toleranceSeconds) return false;
  const raw = typeof body === "string" ? enc.encode(body) : body;
  const data = new Uint8Array(t.length + 1 + raw.length);
  data.set(enc.encode(t + "."), 0);
  data.set(raw, t.length + 1);
  const key = await globalThis.crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const s of sigs) {
    const sig = Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));
    if (await globalThis.crypto.subtle.verify("HMAC", key, sig, data)) return true;
  }
  return false;
}
