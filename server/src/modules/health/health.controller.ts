import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { getDatabaseStatus } from '../../infrastructure/database/mongoose.js';
import type { HealthResponse } from '../../shared/types/api.js';

const APP_VERSION = '0.1.0';

export function getHealth(_req: Request, res: Response): void {
  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : 'req_unknown';

  const payload: HealthResponse = {
    status: 'ok',
    service: 'dukaaniq-api',
    version: APP_VERSION,
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    requestId,
    database: {
      status: getDatabaseStatus(),
    },
  };

  res.status(200).json(payload);
}
