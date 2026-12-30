import { generateOpaqueToken, hashOpaqueToken } from '../../shared/security/tokens.js';

export interface GeneratedInvitationToken {
  /** Return once to caller during invitation creation; NEVER persist, log, or audit. */
  rawToken: string;
  /** Deterministic SHA-256 hex digest persisted for lookup. */
  tokenHash: string;
}

/**
 * Generates a 256-bit cryptographically random one-time invitation token and its
 * deterministic SHA-256 lookup hash, reusing the repository's opaque token utility.
 */
export function generateStaffInvitationToken(): GeneratedInvitationToken {
  const rawToken = generateOpaqueToken();
  return {
    rawToken,
    tokenHash: hashOpaqueToken(rawToken),
  };
}

export function hashStaffInvitationToken(rawToken: string): string {
  return hashOpaqueToken(rawToken);
}
