import { Router } from 'express';
import {
  checkoutPreviewRequestSchema,
  checkoutRequestSchema,
  createHeldBillRequestSchema,
  createRefundRequestSchema,
  createReturnRequestSchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  barcodeLookupHandler,
  cancelHeldBillHandler,
  checkoutHandler,
  checkoutPreviewHandler,
  createHeldBillHandler,
  createRefundHandler,
  createReturnHandler,
  exportPaymentsCsvHandler,
  getReceiptHandler,
  getSaleDetailsHandler,
  listHeldBillsHandler,
  listPaymentsHandler,
  listPosProductsHandler,
  listReturnsHandler,
  listSalesHandler,
  resumeHeldBillHandler,
} from './pos.controller.js';

export const posRouter = Router({ mergeParams: true });

posRouter.use(authenticate, requireShopMembership);

// Product search & exact barcode lookup
posRouter.get('/products', authorize('pos.read'), listPosProductsHandler);
posRouter.get('/products/barcode/:barcode', authorize('pos.read'), barcodeLookupHandler);

// Server-side dry-run preview & atomic checkout
posRouter.post(
  '/checkout/preview',
  authorize('pos.sell'),
  validateBody(checkoutPreviewRequestSchema),
  checkoutPreviewHandler,
);
posRouter.post(
  '/checkout',
  authorize('pos.sell'),
  validateBody(checkoutRequestSchema),
  checkoutHandler,
);

// Held bills
posRouter.get('/held-bills', authorize('pos.read'), listHeldBillsHandler);
posRouter.post(
  '/held-bills',
  authorize('pos.bill.hold'),
  validateBody(createHeldBillRequestSchema),
  createHeldBillHandler,
);
posRouter.post('/held-bills/:heldBillId/resume', authorize('pos.bill.hold'), resumeHeldBillHandler);
posRouter.delete('/held-bills/:heldBillId', authorize('pos.bill.cancel'), cancelHeldBillHandler);

// Sales & receipts (reuses existing sales.read permission; cashier scoped to own sales)
posRouter.get('/sales', authorize('sales.read'), listSalesHandler);
posRouter.get('/sales/:saleId', authorize('sales.read'), getSaleDetailsHandler);
posRouter.get('/sales/:saleId/receipt', authorize('sales.read'), getReceiptHandler);

// Returns & refunds (never mutate completed sales)
posRouter.post(
  '/sales/:saleId/returns',
  authorize('pos.returns.create'),
  validateBody(createReturnRequestSchema),
  createReturnHandler,
);
posRouter.get('/returns', authorize('sales.read'), listReturnsHandler);
posRouter.post(
  '/returns/:returnId/refunds',
  authorize('pos.refunds.process'),
  validateBody(createRefundRequestSchema),
  createRefundHandler,
);

// Payment ledger & CSV export
posRouter.get('/payments', authorize('sales.read'), listPaymentsHandler);
posRouter.get('/payments/export', authorize('reports.read'), exportPaymentsCsvHandler);
