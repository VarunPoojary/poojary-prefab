/* Tokens of share links. Web Crypto, so the same code runs on the server, in the demo and in tests. */

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

/** 256 random bits, safe in an address. */
export const newToken = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
export const isToken = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);

export const hashToken = async (token: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(token)));

/**
 * Shows that the password was given. The key is the stored password hash, which holds a random salt and never leaves the
 * server, so nobody can make a proof without the password, and a proof is good for one link only.
 */
export async function makeProof(tokenHash: string, passwordHash: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(passwordHash), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(tokenHash)));
}
/** Takes the same time for every wrong value. */
export function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
