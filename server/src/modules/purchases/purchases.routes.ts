import { Router } from 'express';
import {
  allocateAdvancePaymentRequestSchema,
  approveInvoiceVarianceRequestSchema,
  attachSupplierCreditNoteRequestSchema,
  cancelPurchaseOrderRequestSchema,
  closePurchaseOrderRequestSchema,
  createGoodsReceiptRequestSchema,
  createPurchaseInvoiceRequestSchema,
  createPurchaseOrderRequestSchema,
  createPurchaseReturnRequestSchema,
  createSupplierPaymentRequestSchema,
  createSupplierSchema,
  purchaseOrderPreviewRequestSchema,
  reverseSupplierPaymentRequestSchema,
  updatePurchaseOrderRequestSchema,
  updateSupplierSchema,
  voidPurchaseInvoiceRequestSchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  allocateAdvancePaymentHandler,
  approveInvoiceVarianceHandler,
  archiveSupplierHandler,
  attachSupplierCreditNoteHandler,
  cancelPurchaseOrderHandler,
  closePurchaseOrderHandler,
  confirmPurchaseOrderHandler,
  createGoodsReceiptHandler,
  createPurchaseInvoiceHandler,
  createPurchaseOrderHandler,
  createPurchaseReturnHandler,
  createSupplierHandler,
  createSupplierPaymentHandler,
  exportSupplierDuesCsvHandler,
  getGoodsReceiptHandler,
  getPurchaseInvoiceHandler,
  getPurchaseOrderHandler,
  getPurchaseReturnHandler,
  getPurchasesHistoryHandler,
  getPurchasesOverviewHandler,
  getSupplierDuesHandler,
  getSupplierHandler,
  getSupplierLedgerHandler,
  getSupplierPaymentHandler,
  listGoodsReceiptsHandler,
  listPurchaseInvoicesHandler,
  listPurchaseOrdersHandler,
  listPurchaseReturnsHandler,
  listSupplierPaymentsHandler,
  listSuppliersHandler,
  previewPurchaseInvoiceHandler,
  previewPurchaseOrderHandler,
  reverseSupplierPaymentHandler,
  updatePurchaseOrderHandler,
  updateSupplierHandler,
  voidPurchaseInvoiceHandler,
} from './purchases.controller.js';

// Mounted at /api/v1/shops/:shopId/suppliers
export const suppliersRouter = Router({ mergeParams: true });
suppliersRouter.use(authenticate, requireShopMembership);

suppliersRouter.get('/', authorize('purchases.read'), listSuppliersHandler);
suppliersRouter.post(
  '/',
  authorize('suppliers.manage'),
  validateBody(createSupplierSchema),
  createSupplierHandler,
);
suppliersRouter.get('/:supplierId', authorize('purchases.read'), getSupplierHandler);
suppliersRouter.patch(
  '/:supplierId',
  authorize('suppliers.manage'),
  validateBody(updateSupplierSchema),
  updateSupplierHandler,
);
suppliersRouter.post('/:supplierId/archive', authorize('suppliers.manage'), archiveSupplierHandler);
suppliersRouter.get(
  '/:supplierId/ledger',
  authorize('purchases.ledger.read'),
  getSupplierLedgerHandler,
);

// Mounted at /api/v1/shops/:shopId/purchases
export const purchasesRouter = Router({ mergeParams: true });
purchasesRouter.use(authenticate, requireShopMembership);

// Overview & unified history
purchasesRouter.get('/overview', authorize('purchases.read'), getPurchasesOverviewHandler);
purchasesRouter.get('/history', authorize('purchases.read'), getPurchasesHistoryHandler);

// Purchase Orders
purchasesRouter.post(
  '/orders/preview',
  authorize('purchases.manage'),
  validateBody(purchaseOrderPreviewRequestSchema),
  previewPurchaseOrderHandler,
);
purchasesRouter.get('/orders', authorize('purchases.read'), listPurchaseOrdersHandler);
purchasesRouter.post(
  '/orders',
  authorize('purchases.manage'),
  validateBody(createPurchaseOrderRequestSchema),
  createPurchaseOrderHandler,
);
purchasesRouter.get('/orders/:poId', authorize('purchases.read'), getPurchaseOrderHandler);
purchasesRouter.patch(
  '/orders/:poId',
  authorize('purchases.manage'),
  validateBody(updatePurchaseOrderRequestSchema),
  updatePurchaseOrderHandler,
);
purchasesRouter.post(
  '/orders/:poId/confirm',
  authorize('purchases.approve'),
  confirmPurchaseOrderHandler,
);
purchasesRouter.post(
  '/orders/:poId/cancel',
  authorize('purchases.approve'),
  validateBody(cancelPurchaseOrderRequestSchema),
  cancelPurchaseOrderHandler,
);
purchasesRouter.post(
  '/orders/:poId/close',
  authorize('purchases.approve'),
  validateBody(closePurchaseOrderRequestSchema),
  closePurchaseOrderHandler,
);

// Goods Receipts (GRN)
purchasesRouter.get('/grn', authorize('purchases.read'), listGoodsReceiptsHandler);
purchasesRouter.post(
  '/grn',
  authorize('purchases.receive'),
  validateBody(createGoodsReceiptRequestSchema),
  createGoodsReceiptHandler,
);
purchasesRouter.get('/grn/:grnId', authorize('purchases.read'), getGoodsReceiptHandler);

// Purchase Invoices & 3-Way Match
purchasesRouter.post(
  '/invoices/preview',
  authorize('purchases.invoice.manage'),
  validateBody(createPurchaseInvoiceRequestSchema),
  previewPurchaseInvoiceHandler,
);
purchasesRouter.get('/invoices', authorize('purchases.read'), listPurchaseInvoicesHandler);
purchasesRouter.post(
  '/invoices',
  authorize('purchases.invoice.manage'),
  validateBody(createPurchaseInvoiceRequestSchema),
  createPurchaseInvoiceHandler,
);
purchasesRouter.get('/invoices/:invoiceId', authorize('purchases.read'), getPurchaseInvoiceHandler);
purchasesRouter.post(
  '/invoices/:invoiceId/approve-variance',
  authorize('purchases.approve'),
  validateBody(approveInvoiceVarianceRequestSchema),
  approveInvoiceVarianceHandler,
);
// Owner-only voiding
purchasesRouter.post(
  '/invoices/:invoiceId/void',
  authorize('purchases.invoice.void'),
  validateBody(voidPurchaseInvoiceRequestSchema),
  voidPurchaseInvoiceHandler,
);

// Supplier Payments & Dues
purchasesRouter.get('/payments', authorize('purchases.read'), listSupplierPaymentsHandler);
purchasesRouter.post(
  '/payments',
  authorize('purchases.payments.record'),
  validateBody(createSupplierPaymentRequestSchema),
  createSupplierPaymentHandler,
);
purchasesRouter.get('/payments/:paymentId', authorize('purchases.read'), getSupplierPaymentHandler);
purchasesRouter.post(
  '/payments/:paymentId/allocate',
  authorize('purchases.payments.record'),
  validateBody(allocateAdvancePaymentRequestSchema),
  allocateAdvancePaymentHandler,
);
// Owner-only reversal
purchasesRouter.post(
  '/payments/:paymentId/reverse',
  authorize('purchases.payments.reverse'),
  validateBody(reverseSupplierPaymentRequestSchema),
  reverseSupplierPaymentHandler,
);
purchasesRouter.get('/dues', authorize('purchases.ledger.read'), getSupplierDuesHandler);
purchasesRouter.get(
  '/dues/export',
  authorize('purchases.ledger.read'),
  exportSupplierDuesCsvHandler,
);

// Purchase Returns & Debit/Credit Notes
purchasesRouter.get('/returns', authorize('purchases.read'), listPurchaseReturnsHandler);
purchasesRouter.post(
  '/returns',
  authorize('purchases.returns.create'),
  validateBody(createPurchaseReturnRequestSchema),
  createPurchaseReturnHandler,
);
purchasesRouter.get('/returns/:returnId', authorize('purchases.read'), getPurchaseReturnHandler);
purchasesRouter.patch(
  '/returns/:returnId/credit-note',
  authorize('purchases.returns.create'),
  validateBody(attachSupplierCreditNoteRequestSchema),
  attachSupplierCreditNoteHandler,
);
