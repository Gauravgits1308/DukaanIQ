import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { getCogsSummaryHandler, getDashboardOverviewHandler } from './reports.controller.js';

export const reportsRouter = Router({ mergeParams: true });

reportsRouter.use(authenticate, requireShopMembership);

// Owner & Manager only (reports.read); Cashier is strictly denied with 403.
reportsRouter.get('/cogs-summary', authorize('reports.read'), getCogsSummaryHandler);

// Role-aware BI dashboard: Owner/Manager get FULL; Cashier gets strict CASHIER_LIMITED snapshot.
reportsRouter.get('/dashboard', authorize('dashboard.read'), getDashboardOverviewHandler);
