import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export const ADMIN_SESSION_COOKIE = 'admin_session';
export const ADMIN_SESSION_DURATION_SECONDS = 8 * 60 * 60;

export function isAdminConfigurationValid(
  password: string | undefined,
  secret: string | undefined
): boolean {
  return Boolean(password && password.length >= 12 && secret && Buffer.byteLength(secret) >= 32);
}

function createSignature(expiresAt: number, secret: string): Buffer {
  return createHmac('sha256', secret).update(String(expiresAt)).digest();
}

export function createAdminSessionToken(secret: string, now = Date.now()): string {
  const expiresAt = now + ADMIN_SESSION_DURATION_SECONDS * 1000;
  const signature = createSignature(expiresAt, secret).toString('base64url');

  return `${expiresAt}.${signature}`;
}

export function isAdminSessionTokenValid(
  token: string,
  secret: string,
  now = Date.now()
): boolean {
  const [expiresAtText, signatureText, ...extraParts] = token.split('.');

  if (
    extraParts.length > 0 ||
    !expiresAtText ||
    !/^\d+$/.test(expiresAtText) ||
    !signatureText ||
    !/^[A-Za-z0-9_-]+$/.test(signatureText)
  ) {
    return false;
  }

  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) {
    return false;
  }

  const expectedSignature = createSignature(expiresAt, secret);
  const providedSignature = Buffer.from(signatureText, 'base64url');

  return (
    providedSignature.length === expectedSignature.length &&
    timingSafeEqual(expectedSignature, providedSignature)
  );
}

export function isAdminPasswordValid(password: string, expectedPassword: string): boolean {
  const passwordDigest = createHash('sha256').update(password).digest();
  const expectedDigest = createHash('sha256').update(expectedPassword).digest();

  return timingSafeEqual(passwordDigest, expectedDigest);
}

function readSessionToken(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }

  for (const cookie of cookieHeader.split(';')) {
    const separatorIndex = cookie.indexOf('=');
    if (separatorIndex < 0) {
      continue;
    }

    if (cookie.slice(0, separatorIndex).trim() === ADMIN_SESSION_COOKIE) {
      return cookie.slice(separatorIndex + 1).trim();
    }
  }

  return undefined;
}

export const requireAdmin: RequestHandler = (req, res, next) => {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.ADMIN_SESSION_SECRET;

  if (!password || !secret || !isAdminConfigurationValid(password, secret)) {
    return res.status(503).json({ message: 'Admin access is not configured.' });
  }

  const token = readSessionToken(req.headers.cookie);
  if (!token || !isAdminSessionTokenValid(token, secret)) {
    return res.status(401).json({ message: 'Admin sign-in is required.' });
  }

  return next();
};

export function getAdminSessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';

  return `${ADMIN_SESSION_COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${ADMIN_SESSION_DURATION_SECONDS}${secure}`;
}

export function getClearedAdminSessionCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';

  return `${ADMIN_SESSION_COOKIE}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}
