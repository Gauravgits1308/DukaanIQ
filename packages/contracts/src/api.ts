import { z } from 'zod';

export const appEnvironmentSchema = z.enum(['development', 'test', 'production']);
export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export const apiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'INTERNAL_SERVER_ERROR',
  'BAD_REQUEST',
]);
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: apiErrorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    details: z.array(z.unknown()),
  }),
});
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const databaseStatusSchema = z.enum([
  'not_configured',
  'disconnected',
  'connecting',
  'connected',
  'disconnecting',
]);
export type DatabaseStatus = z.infer<typeof databaseStatusSchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  version: z.string(),
  environment: appEnvironmentSchema,
  timestamp: z.iso.datetime(),
  uptimeSeconds: z.number().int().nonnegative(),
  requestId: z.string(),
  database: z.object({
    status: databaseStatusSchema,
  }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
