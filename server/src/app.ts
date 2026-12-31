import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFoundHandler.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { customersRouter } from './modules/customers/customers.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { inventoryRouter } from './modules/inventory/inventory.routes.js';
import { posRouter } from './modules/pos/pos.routes.js';
import { purchasesRouter, suppliersRouter } from './modules/purchases/purchases.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { shopRouter } from './modules/shops/shop.routes.js';
import { staffInvitationsRouter, staffRouter } from './modules/staff/staff.routes.js';

export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: env.allowedOrigins,
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/shops', shopRouter);
  app.use('/api/v1/shops/:shopId/inventory', inventoryRouter);
  app.use('/api/v1/shops/:shopId/pos', posRouter);
  app.use('/api/v1/shops/:shopId/suppliers', suppliersRouter);
  app.use('/api/v1/shops/:shopId/purchases', purchasesRouter);
  app.use('/api/v1/shops/:shopId/customers', customersRouter);
  app.use('/api/v1/shops/:shopId/staff', staffRouter);
  app.use('/api/v1/shops/:shopId/reports', reportsRouter);
  app.use('/api/v1/staff-invitations', staffInvitationsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
