import type { Role } from "@pulselite/protocol";
import type { Env } from "./env.js";

export interface JwtClaims {
  sub: string;
  orgId: string;
  email: string;
  displayName: string;
  role: Role;
  teamId: string;
  isSuperAdmin?: boolean;
  exp: number;
  iat: number;
}

export function isEmailInAdminList(email: string | undefined, env: Env): boolean {
  if (!email || !env.ADMIN_EMAILS) return false;
  const target = email.trim().toLowerCase();
  if (!target) return false;
  return env.ADMIN_EMAILS.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(target);
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

const hmacKeyCache = new Map<string, Promise<CryptoKey>>();
const verifiedJwtCache = new Map<string, { claims: JwtClaims; cachedUntilSec: number }>();

function importHmacKey(secret: string): Promise<CryptoKey> {
  let promise = hmacKeyCache.get(secret);
  if (!promise) {
    promise = crypto.subtle.importKey(
      "raw",
      textEncoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
    if (hmacKeyCache.size > 32) {
      hmacKeyCache.clear();
    }
    hmacKeyCache.set(secret, promise);
  }
  return promise;
}

function getSecret(env: Env): string {
  const secret = env.JWT_SECRET?.trim() || "";
  if (secret.length < 16) {
    throw new Error("Server misconfiguration: JWT_SECRET (>= 16 chars) must be configured.");
  }
  return secret;
}

export async function signJwt(
  claims: Omit<JwtClaims, "iat" | "exp">,
  env: Env,
  ttlSeconds = 60 * 60 * 24 * 7
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullClaims: JwtClaims = {
    ...claims,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = toBase64Url(textEncoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = toBase64Url(textEncoder.encode(JSON.stringify(fullClaims)));
  const unsigned = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey(getSecret(env));
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(unsigned));
  return `${unsigned}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyJwt(token: string, env: Env): Promise<JwtClaims | null> {
  if (!token) return null;
  let secret: string;
  try {
    secret = getSecret(env);
  } catch {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  const cacheKey = `${secret.length}:${secret.slice(0, 8)}:${token}`;
  const cached = verifiedJwtCache.get(cacheKey);
  if (cached) {
    if (now < cached.cachedUntilSec && cached.claims.exp >= now) {
      return cached.claims;
    }
    verifiedJwtCache.delete(cacheKey);
  }

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const unsigned = `${headerB64}.${payloadB64}`;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const sigBuffer = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuffer).set(sigBytes);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      textEncoder.encode(unsigned)
    );
    if (!valid) return null;
    const decoded = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64))) as JwtClaims;
    if (!decoded.exp || decoded.exp < now) return null;

    if (verifiedJwtCache.size >= 2000) {
      const oldest = verifiedJwtCache.keys().next().value;
      if (oldest !== undefined) verifiedJwtCache.delete(oldest);
    }
    verifiedJwtCache.set(cacheKey, {
      claims: decoded,
      cachedUntilSec: Math.min(decoded.exp, now + 60),
    });
    return decoded;
  } catch {
    return null;
  }
}

export async function hashPassword(password: string, saltHex?: string): Promise<{ salt: string; hash: string }> {
  const saltBytes = saltHex
    ? new Uint8Array(saltHex.match(/.{2}/g)?.map((b) => parseInt(b, 16)) || [])
    : crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations: 100_000, hash: "SHA-256" },
    baseKey,
    256
  );
  const hashArr = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0"));
  const saltArr = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0"));
  return { salt: saltArr.join(""), hash: hashArr.join("") };
}

export async function verifyPassword(password: string, saltHex: string, expectedHash: string): Promise<boolean> {
  if (!password || !saltHex || !expectedHash) return false;
  const derived = await hashPassword(password, saltHex);
  if (derived.hash.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.hash.length; i++) {
    diff |= derived.hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export async function authenticateRequest(req: Request, env: Env): Promise<JwtClaims | null> {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  return verifyJwt(auth.slice(7).trim(), env);
}
