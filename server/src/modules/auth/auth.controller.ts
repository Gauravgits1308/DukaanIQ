import type { CookieOptions, Request, Response } from 'express';
import type {
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
} from '@dukaaniq/contracts';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import {
  getAuthenticatedMe,
  loginUser,
  logoutSession,
  refreshUserSession,
  registerUser,
  requestPasswordReset,
  resetPassword,
} from './auth.service.js';

export const REFRESH_COOKIE_NAME = 'dukaaniq_rt';

function getCookieOptions(maxAgeMs: number): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/api/v1/auth',
    maxAge: maxAgeMs,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/api/v1/auth',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

function extractSessionMeta(req: Request) {
  return {
    userAgent: req.header('user-agent'),
    ipAddress: req.ip,
  };
}

export async function registerHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as RegisterRequest;
  const bundle = await registerUser(input, extractSessionMeta(req));
  res.cookie(REFRESH_COOKIE_NAME, bundle.refreshToken, getCookieOptions(bundle.refreshMaxAgeMs));
  res.status(201).json(bundle.response);
}

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginRequest;
  const bundle = await loginUser(input, extractSessionMeta(req));
  res.cookie(REFRESH_COOKIE_NAME, bundle.refreshToken, getCookieOptions(bundle.refreshMaxAgeMs));
  res.status(200).json(bundle.response);
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  try {
    const bundle = await refreshUserSession(rawToken, extractSessionMeta(req));
    res.cookie(REFRESH_COOKIE_NAME, bundle.refreshToken, getCookieOptions(bundle.refreshMaxAgeMs));
    res.status(200).json(bundle.response);
  } catch (error) {
    clearRefreshCookie(res);
    throw error;
  }
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  await logoutSession(rawToken);
  clearRefreshCookie(res);
  res.status(200).json({ message: 'Signed out successfully.' });
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  const me = await getAuthenticatedMe(req.auth.userId);
  res.status(200).json(me);
}

export async function forgotPasswordHandler(req: Request, res: Response): Promise<void> {
  const { email } = req.body as ForgotPasswordRequest;
  const result = await requestPasswordReset(email);
  res.status(200).json(result);
}

export async function resetPasswordHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as ResetPasswordRequest;
  const result = await resetPassword(input);
  clearRefreshCookie(res);
  res.status(200).json(result);
}
