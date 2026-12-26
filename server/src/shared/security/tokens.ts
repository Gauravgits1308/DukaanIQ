import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../config/env.js';

const JWT_ISSUER = 'dukaaniq-api';
const JWT_AUDIENCE = 'dukaaniq-client';

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(env.JWT_ACCESS_SECRET);
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
}

/**
 * Issues a short-lived signed JWT with minimal claims (no role/shopId embedded).
 * Membership and permissions are resolved from MongoDB on every request so
 * revocations and role changes take effect immediately.
 */
export async function signAccessToken(claims: AccessTokenClaims): Promise<string> {
  return new SignJWT({ sid: claims.sid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  const { payload } = await jwtVerify(token, getSecretKey(), {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    algorithms: ['HS256'],
  });

  if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
    throw new Error('Malformed access token claims.');
  }

  return { sub: payload.sub, sid: payload.sid };
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateTokenFamilyId(): string {
  return crypto.randomUUID();
}
