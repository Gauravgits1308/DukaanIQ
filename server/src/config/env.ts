import crypto from 'node:crypto';
import 'dotenv/config';
import { appEnvironmentSchema } from '@dukaaniq/contracts';
import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

const optionalNonEmptyString = z.preprocess(emptyToUndefined, z.string().trim().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.url().optional());
const optionalSecret = z.preprocess(
  emptyToUndefined,
  z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters.').optional(),
);

const envSchema = z
  .object({
    NODE_ENV: appEnvironmentSchema.default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CLIENT_ORIGIN: optionalNonEmptyString,
    MONGODB_URI: optionalNonEmptyString,
    ML_SERVICE_URL: optionalUrl,
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),
    JWT_ACCESS_SECRET: optionalSecret,
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    REMEMBER_ME_REFRESH_TTL_DAYS: z.coerce.number().int().min(7).max(90).default(30),
    COOKIE_DOMAIN: optionalNonEmptyString,
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(900000),
    RATE_LIMIT_MAX_AUTH: z.coerce.number().int().min(5).max(10000).default(30),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.MONGODB_URI) {
        ctx.addIssue({
          code: 'custom',
          path: ['MONGODB_URI'],
          message: 'MONGODB_URI is required when NODE_ENV=production.',
        });
      }
      if (!data.CLIENT_ORIGIN) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLIENT_ORIGIN'],
          message: 'CLIENT_ORIGIN is required when NODE_ENV=production.',
        });
      }
      if (!data.JWT_ACCESS_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET (min 32 chars) is required when NODE_ENV=production.',
        });
      }
    }

    if (data.CLIENT_ORIGIN) {
      const origins = data.CLIENT_ORIGIN.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

      if (origins.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLIENT_ORIGIN'],
          message: 'CLIENT_ORIGIN must contain at least one valid origin.',
        });
      } else if (origins.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLIENT_ORIGIN'],
          message: 'CLIENT_ORIGIN must not use wildcard "*" when credentials are enabled.',
        });
      } else {
        for (const origin of origins) {
          const parsedOrigin = z.url().safeParse(origin);
          if (!parsedOrigin.success) {
            ctx.addIssue({
              code: 'custom',
              path: ['CLIENT_ORIGIN'],
              message: 'CLIENT_ORIGIN contains an invalid origin URL.',
            });
            break;
          }
        }
      }
    }
  });

const DEV_DEFAULT_CLIENT_ORIGIN = 'http://localhost:5173';

export function parseEnv(rawEnv: NodeJS.ProcessEnv) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    // Log field names and validation messages only; never log raw secret values.
    const { fieldErrors, formErrors } = z.flattenError(parsed.error);
    console.error('Invalid server environment configuration:', {
      formErrors,
      fieldErrors,
    });
    throw new Error('Invalid server environment configuration.');
  }

  const effectiveClientOrigin = parsed.data.CLIENT_ORIGIN ?? DEV_DEFAULT_CLIENT_ORIGIN;

  let jwtAccessSecret = parsed.data.JWT_ACCESS_SECRET;
  if (!jwtAccessSecret) {
    // Generate an ephemeral per-process secret in non-production when unset (no hardcoded secret).
    jwtAccessSecret = crypto.randomBytes(48).toString('base64url');
    if (parsed.data.NODE_ENV === 'development') {
      console.warn(
        '[env] JWT_ACCESS_SECRET is not set; using an ephemeral per-boot secret (tokens reset on restart).',
      );
    }
  }

  return {
    ...parsed.data,
    JWT_ACCESS_SECRET: jwtAccessSecret,
    CLIENT_ORIGIN: effectiveClientOrigin,
    allowedOrigins: effectiveClientOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    isProduction: parsed.data.NODE_ENV === 'production',
    emailDeliveryConfigured: false,
    phoneOtpConfigured: false,
  };
}

function loadEnv() {
  try {
    return parseEnv(process.env);
  } catch {
    process.exit(1);
  }
}

export const env = loadEnv();

export type AppEnv = typeof env;
