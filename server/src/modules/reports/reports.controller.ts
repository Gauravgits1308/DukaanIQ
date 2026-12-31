import type { Request, Response } from 'express';
import { AppError } from '../../shared/errors/AppError.js';
import { getCogsSummary } from './cogs.service.js';
import { getDashboardOverview } from './dashboard.service.js';

function requireTenant(req: Request) {
  if (!req.tenant) {
    throw new AppError('Shop context missing.', 500, 'INTERNAL_SERVER_ERROR');
  }
  return req.tenant;
}

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  return req.auth.userId;
}

export async function getCogsSummaryHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
  const result = await getCogsSummary(shopId, { fromDate, toDate });
  res.status(200).json(result);
}

export async function getDashboardOverviewHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const preset = typeof req.query.preset === 'string' ? req.query.preset : undefined;
  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
  const result = await getDashboardOverview(shopId, userId, role, { preset, fromDate, toDate });
  res.status(200).json(result);
}
