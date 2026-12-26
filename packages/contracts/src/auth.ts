import { z } from 'zod';
import { shopMembershipSummarySchema } from './shop.js';

export const accountStatusSchema = z.enum(['ACTIVE', 'SUSPENDED']);
export type AccountStatus = z.infer<typeof accountStatusSchema>;

export const passwordPolicySchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must not exceed 128 characters.')
  .refine((val) => /[a-zA-Z]/.test(val), 'Password must include at least one letter.')
  .refine((val) => /\d/.test(val), 'Password must include at least one number.');

const optionalIndianPhoneSchema = z
  .string()
  .trim()
  .transform((val) => {
    const normalized = val.replace(/[\s-]/g, '').replace(/^\+91/, '');
    return normalized === '' ? undefined : normalized;
  })
  .optional()
  .refine(
    (val) => val === undefined || /^[6-9]\d{9}$/.test(val),
    'Enter a valid 10-digit Indian mobile number.',
  );

export const registerRequestSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(100),
  email: z.email('Enter a valid email address.').transform((val) => val.trim().toLowerCase()),
  phone: optionalIndianPhoneSchema,
  password: passwordPolicySchema,
  acceptTerms: z.literal(true, {
    error: 'You must accept the terms and privacy policy.',
  }),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: z.email('Enter a valid email address.').transform((val) => val.trim().toLowerCase()),
  password: z.string().min(1, 'Password is required.').max(128),
  rememberMe: z.boolean().optional().default(false),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const forgotPasswordRequestSchema = z.object({
  email: z.email('Enter a valid email address.').transform((val) => val.trim().toLowerCase()),
});
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;

export const resetPasswordRequestSchema = z.object({
  token: z.string().trim().min(20, 'Invalid reset token.').max(256),
  newPassword: passwordPolicySchema,
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

export const authUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  accountStatus: accountStatusSchema,
  emailVerified: z.boolean(),
  phoneVerified: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AuthUserDto = z.infer<typeof authUserSchema>;

export const authSessionResponseSchema = z.object({
  accessToken: z.string(),
  expiresInSeconds: z.number().int().positive(),
  user: authUserSchema,
  memberships: z.array(shopMembershipSummarySchema),
  verificationDeliveryConfigured: z.boolean(),
});
export type AuthSessionResponse = z.infer<typeof authSessionResponseSchema>;

export const meResponseSchema = z.object({
  user: authUserSchema,
  memberships: z.array(shopMembershipSummarySchema),
  verificationDeliveryConfigured: z.boolean(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const messageResponseSchema = z.object({
  message: z.string(),
  emailDeliveryConfigured: z.boolean().optional(),
});
export type MessageResponse = z.infer<typeof messageResponseSchema>;
