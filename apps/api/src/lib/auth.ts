import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { getJwtSecret } from "./env.js";

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

export type AuthUser = {
  userId: string;
  email: string;
  role: string;
};

function base64UrlEncode(value: Buffer | string) {
  return Buffer.from(value).toString("base64url");
}

function base64UrlDecode(value: string) {
  return Buffer.from(value, "base64url").toString("utf8");
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${key}`;
}

export function verifyPassword(password: string, passwordHash?: string | null) {
  if (!passwordHash) {
    return false;
  }

  const [salt, storedKey] = passwordHash.split(":");
  if (!salt || !storedKey) {
    return false;
  }

  const key = scryptSync(password, salt, 64);
  const stored = Buffer.from(storedKey, "hex");

  if (stored.length !== key.length) {
    return false;
  }

  return timingSafeEqual(stored, key);
}

export function createToken(user: AuthUser) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(JSON.stringify({
    sub: user.userId,
    email: user.email,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
  }));
  const signature = createHmac("sha256", getJwtSecret()).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export function verifyToken(token?: string): AuthUser | null {
  if (!token) {
    return null;
  }

  const tokenParts = token.split(".");
  if (tokenParts.length !== 3) {
    return null;
  }

  const [header, payload, signature] = tokenParts;
  if (!header || !payload || !signature) {
    return null;
  }

  try {
    const headerData = JSON.parse(base64UrlDecode(header)) as { alg?: string; typ?: string };
    if (headerData.alg !== "HS256" || headerData.typ !== "JWT") {
      return null;
    }
  } catch {
    return null;
  }

  const expected = createHmac("sha256", getJwtSecret()).update(`${header}.${payload}`).digest("base64url");
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);

  if (expectedBuffer.length !== signatureBuffer.length || !timingSafeEqual(expectedBuffer, signatureBuffer)) {
    return null;
  }

  try {
    const data = JSON.parse(base64UrlDecode(payload)) as { sub?: string; email?: string; role?: string; exp?: number };
    if (!data.sub || !data.email || !data.role || !data.exp || data.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return {
      userId: data.sub,
      email: data.email,
      role: data.role
    };
  } catch {
    return null;
  }
}

export function getBearerToken(req: Request) {
  const header = req.header("authorization") ?? "";
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2) {
    return undefined;
  }

  const [scheme, token] = parts;
  return scheme.toLowerCase() === "bearer" ? token : undefined;
}

export function getRequestUser(req: Request) {
  return verifyToken(getBearerToken(req));
}

export function requireAuth(req: Request, res: Response, next: () => void) {
  const user = getRequestUser(req);
  if (!user) {
    return res.status(401).json({ message: "Authentication required" });
  }

  res.locals.authUser = user;
  return next();
}
