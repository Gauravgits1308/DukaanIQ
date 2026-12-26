import {
  authSessionResponseSchema,
  meResponseSchema,
  messageResponseSchema,
  type AuthSessionResponse,
  type ForgotPasswordRequest,
  type LoginRequest,
  type MeResponse,
  type MessageResponse,
  type RegisterRequest,
  type ResetPasswordRequest,
} from '@dukaaniq/contracts';
import { apiRequest } from '../../../lib/apiClient';

export async function registerApi(payload: RegisterRequest): Promise<AuthSessionResponse> {
  const raw = await apiRequest<unknown>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });
  return authSessionResponseSchema.parse(raw);
}

export async function loginApi(payload: LoginRequest): Promise<AuthSessionResponse> {
  const raw = await apiRequest<unknown>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });
  return authSessionResponseSchema.parse(raw);
}

export async function refreshApi(): Promise<AuthSessionResponse> {
  const raw = await apiRequest<unknown>('/api/v1/auth/refresh', {
    method: 'POST',
    skipAuthRetry: true,
  });
  return authSessionResponseSchema.parse(raw);
}

export async function logoutApi(): Promise<void> {
  await apiRequest<unknown>('/api/v1/auth/logout', {
    method: 'POST',
    skipAuthRetry: true,
  });
}

export async function getMeApi(): Promise<MeResponse> {
  const raw = await apiRequest<unknown>('/api/v1/auth/me');
  return meResponseSchema.parse(raw);
}

export async function forgotPasswordApi(payload: ForgotPasswordRequest): Promise<MessageResponse> {
  const raw = await apiRequest<unknown>('/api/v1/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });
  return messageResponseSchema.parse(raw);
}

export async function resetPasswordApi(payload: ResetPasswordRequest): Promise<MessageResponse> {
  const raw = await apiRequest<unknown>('/api/v1/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });
  return messageResponseSchema.parse(raw);
}
