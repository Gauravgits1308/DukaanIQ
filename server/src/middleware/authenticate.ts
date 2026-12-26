import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AuthSessionModel } from '../modules/auth/authSession.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { AppError } from '../shared/errors/AppError.js';
import { verifyAccessToken } from '../shared/security/tokens.js';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
    }

    let claims;
    try {
      claims = await verifyAccessToken(token);
    } catch {
      throw new AppError('Invalid or expired access token.', 401, 'SESSION_EXPIRED');
    }

    if (
      !mongoose.Types.ObjectId.isValid(claims.sub) ||
      !mongoose.Types.ObjectId.isValid(claims.sid)
    ) {
      throw new AppError('Invalid session context.', 401, 'UNAUTHENTICATED');
    }

    const session = await AuthSessionModel.findById(claims.sid).lean();
    if (!session || session.userId.toString() !== claims.sub) {
      throw new AppError('Session not found.', 401, 'UNAUTHENTICATED');
    }
    if (session.revokedAt) {
      throw new AppError('Session has been revoked.', 401, 'SESSION_REVOKED');
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new AppError('Session has expired.', 401, 'SESSION_EXPIRED');
    }

    const user = await UserModel.findById(claims.sub).lean();
    if (!user) {
      throw new AppError('Account not found.', 401, 'UNAUTHENTICATED');
    }
    if (user.accountStatus === 'SUSPENDED') {
      throw new AppError('Your account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
    }

    req.auth = {
      userId: user._id.toString(),
      sessionId: session._id.toString(),
      email: user.email,
    };
    next();
  } catch (error) {
    next(error);
  }
}
