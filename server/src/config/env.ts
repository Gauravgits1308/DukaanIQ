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

const envSchema = z
  .object({
    NODE_ENV: appEnvironmentSchema.default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CLIENT_ORIGIN: optionalNonEmptyString,
    MONGODB_URI: optionalNonEmptyString,
    ML_SERVICE_URL: optionalUrl,
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),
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
              message: `CLIENT_ORIGIN contains an invalid origin URL.`,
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

  return {
    ...parsed.data,
    CLIENT_ORIGIN: effectiveClientOrigin,
    allowedOrigins: effectiveClientOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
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
