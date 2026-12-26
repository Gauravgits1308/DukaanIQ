import mongoose from 'mongoose';
import type {
  AuthSessionResponse,
  AuthUserDto,
  LoginRequest,
  MeResponse,
  MessageResponse,
  RegisterRequest,
  ResetPasswordRequest,
} from '@dukaaniq/contracts';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import { hashPassword, verifyPassword } from '../../shared/security/password.js';
import {
  generateOpaqueToken,
  generateTokenFamilyId,
  hashOpaqueToken,
  signAccessToken,
} from '../../shared/security/tokens.js';
import { listUserShops } from '../shops/shop.service.js';
import { UserModel, type UserDocument } from '../users/user.model.js';
import { AuthSessionModel } from './authSession.model.js';
import { PasswordResetTokenModel } from './passwordResetToken.model.js';

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface IssuedAuthBundle {
  response: AuthSessionResponse;
  refreshToken: string;
  refreshMaxAgeMs: number;
}

function toAuthUserDto(user: UserDocument): AuthUserDto {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    accountStatus: user.accountStatus as AuthUserDto['accountStatus'],
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function getRefreshTtlMs(rememberMe: boolean): number {
  const days = rememberMe ? env.REMEMBER_ME_REFRESH_TTL_DAYS : env.REFRESH_TOKEN_TTL_DAYS;
  return days * 24 * 60 * 60 * 1000;
}

async function createSessionAndTokens(
  user: UserDocument,
  options: { rememberMe: boolean; tokenFamilyId?: string; meta?: SessionMeta },
): Promise<IssuedAuthBundle> {
  const refreshToken = generateOpaqueToken();
  const refreshMaxAgeMs = getRefreshTtlMs(options.rememberMe);
  const tokenFamilyId = options.tokenFamilyId ?? generateTokenFamilyId();

  const session = await AuthSessionModel.create({
    userId: user._id,
    tokenHash: hashOpaqueToken(refreshToken),
    tokenFamilyId,
    expiresAt: new Date(Date.now() + refreshMaxAgeMs),
    revokedAt: null,
    replacedBySessionId: null,
    rememberMe: options.rememberMe,
    userAgent: options.meta?.userAgent?.slice(0, 512) ?? null,
    ipAddress: options.meta?.ipAddress?.slice(0, 64) ?? null,
  });

  const accessToken = await signAccessToken({
    sub: user._id.toString(),
    sid: session._id.toString(),
  });

  const memberships = await listUserShops(user._id.toString());

  return {
    refreshToken,
    refreshMaxAgeMs,
    response: {
      accessToken,
      expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      user: toAuthUserDto(user),
      memberships,
      verificationDeliveryConfigured: env.emailDeliveryConfigured || env.phoneOtpConfigured,
    },
  };
}

export async function registerUser(
  input: RegisterRequest,
  meta?: SessionMeta,
): Promise<IssuedAuthBundle> {
  const existingEmail = await UserModel.findOne({ email: input.email }).lean();
  if (existingEmail) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_ALREADY_EXISTS');
  }

  if (input.phone) {
    const existingPhone = await UserModel.findOne({ phone: input.phone }).lean();
    if (existingPhone) {
      throw new AppError(
        'An account with this mobile number already exists.',
        409,
        'PHONE_ALREADY_EXISTS',
      );
    }
  }

  const passwordHash = await hashPassword(input.password);

  let createdUser;
  try {
    createdUser = await UserModel.create({
      name: input.name,
      email: input.email,
      phone: input.phone ?? null,
      passwordHash,
      accountStatus: 'ACTIVE',
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
    });
  } catch (error) {
    const mongoErr = error as { code?: number; keyPattern?: Record<string, unknown> };
    if (mongoErr.code === 11000) {
      const code = mongoErr.keyPattern?.phone ? 'PHONE_ALREADY_EXISTS' : 'EMAIL_ALREADY_EXISTS';
      const message =
        code === 'PHONE_ALREADY_EXISTS'
          ? 'An account with this mobile number already exists.'
          : 'An account with this email already exists.';
      throw new AppError(message, 409, code);
    }
    throw error;
  }

  return createSessionAndTokens(createdUser.toObject() as unknown as UserDocument, {
    rememberMe: false,
    meta,
  });
}

export async function loginUser(
  input: LoginRequest,
  meta?: SessionMeta,
): Promise<IssuedAuthBundle> {
  const userDoc = await UserModel.findOne({ email: input.email }).select('+passwordHash').lean();

  // Keep error message generic to prevent account enumeration.
  if (!userDoc || typeof userDoc.passwordHash !== 'string') {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const validPassword = await verifyPassword(input.password, userDoc.passwordHash);
  if (!validPassword) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  if (userDoc.accountStatus === 'SUSPENDED') {
    throw new AppError('Your account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
  }

  return createSessionAndTokens(userDoc as unknown as UserDocument, {
    rememberMe: input.rememberMe ?? false,
    meta,
  });
}

/**
 * Rotates a refresh token into a new session within the same token family.
 * If a revoked token is replayed, revokes the entire token family immediately.
 */
export async function refreshUserSession(
  rawRefreshToken: string | undefined,
  meta?: SessionMeta,
): Promise<IssuedAuthBundle> {
  if (!rawRefreshToken) {
    throw new AppError('Refresh token is required.', 401, 'UNAUTHENTICATED');
  }

  const tokenHash = hashOpaqueToken(rawRefreshToken);
  const now = new Date();

  // Atomically claim an active, non-expired session before minting a replacement
  // to prevent concurrent refresh requests from double-minting tokens (TOCTOU).
  const claimedSession = await AuthSessionModel.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now } },
    { returnDocument: 'before' },
  );

  if (!claimedSession) {
    const existingSession = await AuthSessionModel.findOne({ tokenHash }).lean();
    if (!existingSession) {
      throw new AppError('Invalid refresh token.', 401, 'INVALID_TOKEN');
    }

    // Reuse / replay detection (or losing concurrent refresh): revoke entire token family!
    if (existingSession.revokedAt) {
      await AuthSessionModel.updateMany(
        { tokenFamilyId: existingSession.tokenFamilyId, revokedAt: null },
        { $set: { revokedAt: now } },
      );
      throw new AppError(
        'Session has been revoked due to token reuse. Please sign in again.',
        401,
        'SESSION_REVOKED',
      );
    }

    await AuthSessionModel.updateOne(
      { _id: existingSession._id, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    throw new AppError('Session has expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }

  const user = (await UserModel.findById(
    claimedSession.userId,
  ).lean()) as unknown as UserDocument | null;
  if (!user) {
    throw new AppError('Account not found.', 401, 'UNAUTHENTICATED');
  }

  if (user.accountStatus === 'SUSPENDED') {
    await AuthSessionModel.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    throw new AppError('Your account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
  }

  const nextBundle = await createSessionAndTokens(user, {
    rememberMe: claimedSession.rememberMe,
    tokenFamilyId: claimedSession.tokenFamilyId,
    meta,
  });

  const newSession = await AuthSessionModel.findOne({
    tokenHash: hashOpaqueToken(nextBundle.refreshToken),
  }).lean();
  if (newSession) {
    await AuthSessionModel.updateOne(
      { _id: claimedSession._id },
      { $set: { replacedBySessionId: newSession._id as mongoose.Types.ObjectId } },
    );
  }

  return nextBundle;
}

export async function logoutSession(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }
  const tokenHash = hashOpaqueToken(rawRefreshToken);
  await AuthSessionModel.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

export async function getAuthenticatedMe(userId: string): Promise<MeResponse> {
  const user = (await UserModel.findById(userId).lean()) as unknown as UserDocument | null;
  if (!user) {
    throw new AppError('Account not found.', 401, 'UNAUTHENTICATED');
  }

  const memberships = await listUserShops(userId);
  return {
    user: toAuthUserDto(user),
    memberships,
    verificationDeliveryConfigured: env.emailDeliveryConfigured || env.phoneOtpConfigured,
  };
}

/**
 * Generates and stores a hashed password-reset token without leaking whether the email exists.
 * Email delivery is NOT configured in Phase 15; returns an explicit status flag.
 */
export async function requestPasswordReset(email: string): Promise<MessageResponse> {
  const user = await UserModel.findOne({ email }).lean();

  if (user && user.accountStatus === 'ACTIVE') {
    const rawToken = generateOpaqueToken();
    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      usedAt: null,
    });
    // Email delivery provider is not configured in Phase 15; never pretend an email was sent.
  }

  return {
    message:
      'If an active account matches this email, a reset token record has been created. Email delivery is not configured in this environment.',
    emailDeliveryConfigured: env.emailDeliveryConfigured,
  };
}

export async function resetPassword(input: ResetPasswordRequest): Promise<MessageResponse> {
  const tokenHash = hashOpaqueToken(input.token);
  const now = new Date();

  // Atomically mark reset token as used so concurrent requests cannot reuse it.
  const resetDoc = await PasswordResetTokenModel.findOneAndUpdate(
    { tokenHash, usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { returnDocument: 'before' },
  );

  if (!resetDoc) {
    throw new AppError('Invalid or expired password reset token.', 400, 'INVALID_TOKEN');
  }

  const newHash = await hashPassword(input.newPassword);
  await UserModel.updateOne({ _id: resetDoc.userId }, { $set: { passwordHash: newHash } });

  // Revoke all existing sessions after a password reset.
  await AuthSessionModel.updateMany(
    { userId: resetDoc.userId, revokedAt: null },
    { $set: { revokedAt: now } },
  );

  return {
    message: 'Password updated successfully. Please sign in with your new password.',
  };
}
