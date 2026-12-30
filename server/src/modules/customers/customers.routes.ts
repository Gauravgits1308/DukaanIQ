import { Router } from 'express';
import {
  allocateCustomerAdvanceSchema,
  createCustomerAdjustmentSchema,
  createCustomerPaymentSchema,
  createCustomerReminderDraftSchema,
  createCustomerSchema,
  createManualUdhaarSchema,
  createOpeningJamaSchema,
  markCustomerReminderSentSchema,
  reverseCustomerPaymentSchema,
  updateCustomerCreditLimitSchema,
  updateCustomerSchema,
  updateShopCreditPolicySchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  allocateCustomerAdvanceHandler,
  archiveCustomerHandler,
  createCustomerAdjustmentHandler,
  createCustomerHandler,
  createCustomerReminderDraftHandler,
  createManualUdhaarHandler,
  createOpeningJamaHandler,
  exportCustomerStatementCsvHandler,
  getCustomerAdvancesHandler,
  getCustomerAgingReportHandler,
  getCustomerCreditSettingsHandler,
  getCustomerHandler,
  getCustomerInsightsHandler,
  getCustomerLedgerHandler,
  getCustomerOverviewHandler,
  getCustomerPaymentHandler,
  getCustomerReceivableHandler,
  getCustomerStatementHandler,
  getCustomerSummaryHandler,
  getShopCreditPolicyHandler,
  listCustomerAdjustmentsHandler,
  listCustomerPaymentsHandler,
  listCustomerReceivablesHandler,
  listCustomerRemindersHandler,
  listCustomersHandler,
  listEligibleRemindersHandler,
  listShopPaymentsHandler,
  markCustomerReminderSentHandler,
  recordCustomerPaymentHandler,
  reverseCustomerPaymentHandler,
  updateCustomerCreditLimitHandler,
  updateCustomerHandler,
  updateShopCreditPolicyHandler,
} from './customers.controller.js';

// Mounted at /api/v1/shops/:shopId/customers
export const customersRouter = Router({ mergeParams: true });
customersRouter.use(authenticate, requireShopMembership);

// Shop Credit Policy (registered before /:customerId)
customersRouter.get('/policy', authorize('customers.read'), getShopCreditPolicyHandler);
customersRouter.put(
  '/policy',
  authorize('customers.policy.manage'),
  validateBody(updateShopCreditPolicySchema),
  updateShopCreditPolicyHandler,
);

// Shop-level customer payments register (registered before /:customerId)
customersRouter.get('/payments', authorize('customers.ledger.read'), listShopPaymentsHandler);

// Shop-level aging, overview KPIs & rule-based insights (Checkpoint 19C.7, before /:customerId)
customersRouter.get('/aging', authorize('customers.ledger.read'), getCustomerAgingReportHandler);
customersRouter.get('/overview', authorize('customers.ledger.read'), getCustomerOverviewHandler);
customersRouter.get('/insights', authorize('customers.ledger.read'), getCustomerInsightsHandler);

// Shop-level reminder eligibility (Checkpoint 19C.8, registered before /:customerId)
customersRouter.get(
  '/reminders/eligible',
  authorize('customers.ledger.read'),
  listEligibleRemindersHandler,
);

// Customer CRUD & Summary
customersRouter.get('/', authorize('customers.read'), listCustomersHandler);
customersRouter.post(
  '/',
  authorize('customers.manage'),
  validateBody(createCustomerSchema),
  createCustomerHandler,
);
customersRouter.get('/:customerId', authorize('customers.read'), getCustomerHandler);
customersRouter.get('/:customerId/summary', authorize('customers.read'), getCustomerSummaryHandler);
customersRouter.get(
  '/:customerId/credit-settings',
  authorize('customers.credit.limit.manage'),
  getCustomerCreditSettingsHandler,
);
customersRouter.patch(
  '/:customerId',
  authorize('customers.manage'),
  validateBody(updateCustomerSchema),
  updateCustomerHandler,
);
customersRouter.patch(
  '/:customerId/credit-limit',
  authorize('customers.credit.limit.manage'),
  validateBody(updateCustomerCreditLimitSchema),
  updateCustomerCreditLimitHandler,
);
customersRouter.post('/:customerId/archive', authorize('customers.manage'), archiveCustomerHandler);

// Receivables & Standalone Manual Udhaar (Checkpoint 19C.2)
customersRouter.get(
  '/:customerId/receivables',
  authorize('customers.ledger.read'),
  listCustomerReceivablesHandler,
);
customersRouter.get(
  '/:customerId/receivables/:receivableId',
  authorize('customers.ledger.read'),
  getCustomerReceivableHandler,
);
customersRouter.post(
  '/:customerId/udhaar',
  authorize('customers.udhaar.manual'),
  validateBody(createManualUdhaarSchema),
  createManualUdhaarHandler,
);

// Customer Collections, Opening Jama & Advance Allocation (Checkpoint 19C.3)
customersRouter.post(
  '/:customerId/opening-jama',
  authorize('customers.opening_advance.create'),
  validateBody(createOpeningJamaSchema),
  createOpeningJamaHandler,
);
customersRouter.get(
  '/:customerId/payments',
  authorize('customers.ledger.read'),
  listCustomerPaymentsHandler,
);
customersRouter.post(
  '/:customerId/payments',
  authorize('customers.payments.collect'),
  validateBody(createCustomerPaymentSchema),
  recordCustomerPaymentHandler,
);
customersRouter.get(
  '/:customerId/payments/:paymentId',
  authorize('customers.ledger.read'),
  getCustomerPaymentHandler,
);
customersRouter.post(
  '/:customerId/payments/:paymentId/allocate',
  authorize('customers.payments.collect'),
  validateBody(allocateCustomerAdvanceSchema),
  allocateCustomerAdvanceHandler,
);
customersRouter.get(
  '/:customerId/advances',
  authorize('customers.ledger.read'),
  getCustomerAdvancesHandler,
);
customersRouter.post(
  '/:customerId/payments/:paymentId/reverse',
  authorize('customers.payments.reverse'),
  validateBody(reverseCustomerPaymentSchema),
  reverseCustomerPaymentHandler,
);

// Owner-Only Manual Customer Credit/Debit Adjustments (Checkpoint 19C.5)
customersRouter.get(
  '/:customerId/adjustments',
  authorize('customers.ledger.read'),
  listCustomerAdjustmentsHandler,
);
customersRouter.post(
  '/:customerId/adjustments',
  authorize('customers.adjustments.create'),
  validateBody(createCustomerAdjustmentSchema),
  createCustomerAdjustmentHandler,
);

// Unified Customer Ledger, Statements & Formula-Safe CSV Export (Checkpoint 19C.6)
customersRouter.get(
  '/:customerId/ledger',
  authorize('customers.ledger.read'),
  getCustomerLedgerHandler,
);
customersRouter.get(
  '/:customerId/statement',
  authorize('customers.statements.export'),
  getCustomerStatementHandler,
);
customersRouter.get(
  '/:customerId/statement.csv',
  authorize('customers.statements.export'),
  exportCustomerStatementCsvHandler,
);

// Customer Reminders & WhatsApp Draft Workflows (Checkpoint 19C.8)
customersRouter.get(
  '/:customerId/reminders',
  authorize('customers.ledger.read'),
  listCustomerRemindersHandler,
);
customersRouter.post(
  '/:customerId/reminders/draft',
  authorize('customers.ledger.read'),
  validateBody(createCustomerReminderDraftSchema),
  createCustomerReminderDraftHandler,
);
customersRouter.post(
  '/:customerId/reminders/:reminderId/mark-sent',
  authorize('customers.ledger.read'),
  validateBody(markCustomerReminderSentSchema),
  markCustomerReminderSentHandler,
);
