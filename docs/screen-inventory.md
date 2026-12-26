# DukaanIQ — Complete Screen Inventory & Route Mapping

> **Total HTML Screens Identified:** **97** (96 product/panel screens across **11 modules** + 1 interactive design system reference)  
> **Note:** Directory names were **not** trusted alone — every screen was classified from its actual `<title>` and `<h1>` inside `code.html`.  
> **HI** = Devanagari Hindi text present in body; **—** = English/Hinglish only (needs full Hindi translation keys).

---

## Module Summary

|   # | Module                              | Panel                        | Screens | Dedicated Mobile/Tablet   | Hindi in Body |
| --: | ----------------------------------- | ---------------------------- | ------: | ------------------------- | ------------: |
|   1 | Auth & Onboarding                   | Public / Onboarding          |       8 | Responsive only           |           8/8 |
|   2 | Dukaan Darshan (Dashboard)          | Owner / Staff                |       3 | Desktop + Tablet + Mobile |           3/3 |
|   3 | Fatafat Bill (POS Billing)          | Owner / Cashier              |       6 | Desktop export only       |           3/6 |
|   4 | Mera Stock (Inventory & Catalogue)  | Owner / Inventory            |      10 | Desktop export only       |         10/10 |
|   5 | Kharidari (Purchases & Suppliers)   | Owner / Inventory            |      10 | Desktop export only       |          2/10 |
|   6 | Customers & Khata (CRM & Udhaar)    | Owner / Staff                |      11 | Desktop export only       |          9/11 |
|   7 | Smart Andaza (AI & Analytics)       | Owner / Manager / Accountant |      10 | Desktop export only       |         10/10 |
|   8 | Meri Team (Staff & RBAC)            | Owner / Manager              |       9 | Desktop export only       |           9/9 |
|   9 | Mera Plan (Subscriptions & Billing) | Owner                        |       7 | Desktop export only       |           7/7 |
|  10 | Settings & Preferences              | Owner / All                  |      10 | Desktop export only       |         10/10 |
|  11 | Super Admin (Platform Control)      | Super Admin                  |      12 | Desktop export only       |         12/12 |
|  12 | Design System Reference             | Internal Reference           |       1 | Responsive showcase       |           1/1 |
|     | **Total**                           |                              |  **97** |                           |     **84/97** |

---

## 1. Auth & Onboarding (8 Screens)

| Folder                              | Page Title (from HTML)             | Proposed Route                                   | HI  | Target Phase |
| ----------------------------------- | ---------------------------------- | ------------------------------------------------ | :-: | ------------ |
| `1._welcome_dukaaniq`               | Welcome — DukaanIQ                 | `/welcome`                                       | Yes | Phase 2      |
| `2._registration_dukaaniq`          | Create Account — DukaanIQ          | `/auth/register`                                 | Yes | Phase 2      |
| `3._verification_otp_dukaaniq`      | Verify OTP — DukaanIQ              | `/auth/verify`                                   | Yes | Phase 2      |
| `4._sign_in_dukaaniq`               | Sign In — DukaanIQ                 | `/auth/login`                                    | Yes | Phase 2      |
| `5._forgot_reset_password_dukaaniq` | Forgot & Reset Password — DukaanIQ | `/auth/forgot-password` & `/auth/reset-password` | Yes | Phase 2      |
| `6._shop_creation_dukaaniq`         | Shop Creation — DukaanIQ           | `/onboarding/shop`                               | Yes | Phase 2      |
| `7._business_setup_dukaaniq`        | Business Setup — DukaanIQ          | `/onboarding/business-setup`                     | Yes | Phase 2      |
| `8._onboarding_complete_dukaaniq`   | Onboarding Complete — DukaanIQ     | `/onboarding/complete`                           | Yes | Phase 2      |

> **Blueprint note:** Confirm whether email verification, phone OTP, or both are used at launch (blueprint D-04 defaults to email verification with optional phone OTP).

## 2. Dukaan Darshan — Dashboard (3 Screens, 1 Logical Route)

| Folder                             | Page Title              | Proposed Route                     | HI  | Notes                                     |
| ---------------------------------- | ----------------------- | ---------------------------------- | :-: | ----------------------------------------- |
| `dukaan_darshan_desktop_dashboard` | Dukaan Darshan          | `/app/:shopId/dashboard`           | Yes | Fix 7-Day Sales Trend x-axis overlap      |
| `dukaan_darshan_tablet_dashboard`  | Dukaan Darshan (Tablet) | `/app/:shopId/dashboard` (`md–lg`) | Yes | Responsive variant                        |
| `dukaan_darshan_mobile_dashboard`  | Dukaan Darshan (Mobile) | `/app/:shopId/dashboard` (`< md`)  | Yes | Fix bottom-nav overlap & add "More" sheet |

## 3. Fatafat Bill — POS Billing (6 Screens)

| Folder                                         | Page Title                     | Proposed Route                       | HI  | Target Phase |
| ---------------------------------------------- | ------------------------------ | ------------------------------------ | :-: | ------------ |
| `fatafat_bill_1._main_pos_billing_workspace`   | POS Billing Workspace          | `/app/:shopId/pos`                   | Yes | MVP (POS)    |
| `fatafat_bill_2._bill_success_gst_invoice`     | Bill Success & GST Invoice     | `/app/:shopId/sales/:saleId/success` | Yes | MVP (POS)    |
| `fatafat_bill_3._printable_receipt_preview`    | Printable Receipt Preview      | `/app/:shopId/sales/:saleId/receipt` |  —  | MVP (POS)    |
| `fatafat_bill_4._recent_transactions_invoices` | Recent Transactions & Invoices | `/app/:shopId/sales`                 | Yes | MVP (POS)    |
| `fatafat_bill_5._returns_refunds`              | Returns & Refunds              | `/app/:shopId/sales/returns`         |  —  | MVP (POS)    |
| `fatafat_bill_6._payment_sales_history`        | Payment & Sales History        | `/app/:shopId/sales/history`         |  —  | MVP (POS)    |

> **Note:** Strip mock `Simulate: Amul Milk | Out of Stock | Not Found` controls during implementation.

## 4. Mera Stock — Inventory & Catalogue (10 Screens)

| Folder                                 | Page Title             | Proposed Route                       | HI  | Target Phase         |
| -------------------------------------- | ---------------------- | ------------------------------------ | :-: | -------------------- |
| `mera_stock_1._inventory_overview`     | Inventory Overview     | `/app/:shopId/inventory`             | Yes | MVP (Inventory)      |
| `mera_stock_2._product_catalogue`      | Product Catalogue      | `/app/:shopId/products`              | Yes | MVP (Inventory)      |
| `mera_stock_3._add_product`            | Add Product            | `/app/:shopId/products/new`          | Yes | MVP (Inventory)      |
| `mera_stock_4._product_details`        | Product Details        | `/app/:shopId/products/:productId`   | Yes | MVP (Inventory)      |
| `mera_stock_5._stock_adjustment`       | Stock Adjustment       | `/app/:shopId/inventory/adjustments` | Yes | MVP (Inventory)      |
| `mera_stock_6._stock_movement_history` | Stock Movement History | `/app/:shopId/inventory/movements`   | Yes | MVP (Inventory)      |
| `mera_stock_7._low_stock_management`   | Low Stock Management   | `/app/:shopId/inventory/low-stock`   | Yes | MVP (Inventory)      |
| `mera_stock_8._expiry_management`      | Expiry Management      | `/app/:shopId/inventory/expiry`      | Yes | MVP / Batch decision |
| `mera_stock_9._categories_units`       | Categories & Units     | `/app/:shopId/products/categories`   | Yes | MVP (Inventory)      |
| `mera_stock_10._bulk_product_import`   | Bulk Product Import    | `/app/:shopId/products/import`       | Yes | MVP (Inventory)      |

## 5. Kharidari — Purchases & Suppliers (10 Screens)

| Folder                                     | Page Title                  | Proposed Route                                     | HI  | Target Phase    |
| ------------------------------------------ | --------------------------- | -------------------------------------------------- | :-: | --------------- |
| `kharidari_1._purchase_overview`           | Purchase Overview           | `/app/:shopId/purchases`                           | Yes | MVP (Purchases) |
| `kharidari_2._supplier_directory`          | Supplier Directory          | `/app/:shopId/suppliers`                           | Yes | MVP (Purchases) |
| `kharidari_3._add_edit_supplier`           | Add & Edit Supplier         | `/app/:shopId/suppliers/new` & `/:supplierId/edit` |  —  | MVP (Purchases) |
| `kharidari_4._create_purchase_order`       | Create Purchase Order       | `/app/:shopId/purchases/new`                       |  —  | MVP (Purchases) |
| `kharidari_5._goods_received_grn`          | Goods Received (GRN)        | `/app/:shopId/purchases/:id/receive`               |  —  | MVP (Purchases) |
| `kharidari_6._purchase_invoice_management` | Purchase Invoice Management | `/app/:shopId/purchases/invoices`                  |  —  | MVP (Purchases) |
| `kharidari_7._supplier_payments`           | Supplier Payments           | `/app/:shopId/suppliers/payments`                  |  —  | Release 1.5     |
| `kharidari_8._outstanding_dues`            | Outstanding Dues            | `/app/:shopId/suppliers/dues`                      |  —  | Release 1.5     |
| `kharidari_9._purchase_returns`            | Purchase Returns            | `/app/:shopId/purchases/returns`                   |  —  | Release 1.5     |
| `kharidari_10._purchase_history`           | Purchase History            | `/app/:shopId/purchases/history`                   |  —  | MVP (Purchases) |

## 6. Customers & Khata — CRM & Udhaar (11 Screens)

> **Scope note:** Not part of the minimal Blueprint Release 1 operational loop; recommended as a dedicated post-core release.

| Folder                                    | Page Title                | Proposed Route                                     | HI  |
| ----------------------------------------- | ------------------------- | -------------------------------------------------- | :-: |
| `customers_khata_1._customer_overview`    | Customer Overview         | `/app/:shopId/customers`                           | Yes |
| `customers_khata_2._all_customers`        | All Customers             | `/app/:shopId/customers/list`                      |  —  |
| `customers_khata_3._add_edit_customer`    | Add / Edit Customer       | `/app/:shopId/customers/new` & `/:customerId/edit` |  —  |
| `customers_khata_4._customer_profile`     | Customer Profile          | `/app/:shopId/customers/:customerId`               | Yes |
| `customers_khata_5._khata_udhaar_ledger`  | Khata / Udhaar Ledger     | `/app/:shopId/customers/:customerId/ledger`        | Yes |
| `customers_khata_6._record_udhaar`        | Record Udhaar             | `/app/:shopId/khata/record-credit`                 | Yes |
| `customers_khata_7._payment_collection`   | Payment Collection (Jama) | `/app/:shopId/khata/collect`                       | Yes |
| `customers_khata_8._outstanding_payments` | Outstanding Payments      | `/app/:shopId/khata/outstanding`                   | Yes |
| `customers_khata_9._customer_statements`  | Customer Statements       | `/app/:shopId/khata/statements`                    | Yes |
| `customers_khata_10._payment_reminders`   | Payment Reminders         | `/app/:shopId/khata/reminders`                     | Yes |
| `customers_khata_11._customer_insights`   | Customer Insights         | `/app/:shopId/khata/insights`                      | Yes |

## 7. Smart Andaza — AI & Analytics (10 Screens)

| Folder                                       | Page Title                   | Proposed Route                        | HI  | Target Phase  |
| -------------------------------------------- | ---------------------------- | ------------------------------------- | :-: | ------------- |
| `smart_andaza_1._ai_overview`                | AI Overview                  | `/app/:shopId/insights`               | Yes | ML Phase      |
| `smart_andaza_2._demand_forecasting`         | Demand Forecasting           | `/app/:shopId/insights/forecasts`     | Yes | ML Phase      |
| `smart_andaza_3._smart_reorder`              | Smart Reorder                | `/app/:shopId/insights/reorder`       | Yes | ML Phase      |
| `smart_andaza_4._stockout_risk`              | Stockout Risk                | `/app/:shopId/insights/stockout-risk` | Yes | ML Phase      |
| `smart_andaza_5._expiry_dead_stock`          | Expiry & Dead Stock          | `/app/:shopId/insights/dead-stock`    | Yes | Reports / ML  |
| `smart_andaza_6._sales_analytics`            | Sales Analytics              | `/app/:shopId/reports/sales`          | Yes | Reports Phase |
| `smart_andaza_7._product_performance`        | Product Performance          | `/app/:shopId/reports/products`       | Yes | Reports Phase |
| `smart_andaza_8._seasonal_festival_insights` | Seasonal & Festival Insights | `/app/:shopId/insights/seasonal`      | Yes | Later ML      |
| `smart_andaza_9._ai_business_assistant`      | AI Business Assistant        | `/app/:shopId/insights/assistant`     | Yes | Later (R4)    |
| `smart_andaza_10._reports_exports`           | Reports & Exports            | `/app/:shopId/reports/exports`        | Yes | Reports Phase |

## 8. Meri Team — Staff & RBAC (9 Screens)

| Folder                            | Page Title          | Proposed Route                   | HI  | Target Phase    |
| --------------------------------- | ------------------- | -------------------------------- | :-: | --------------- |
| `meri_team_1._team_overview`      | Team Overview       | `/app/:shopId/staff`             | Yes | Phase 2 / Staff |
| `meri_team_2._all_staff`          | All Staff           | `/app/:shopId/staff/members`     | Yes | Phase 2 / Staff |
| `meri_team_3._add_invite_staff`   | Add / Invite Staff  | `/app/:shopId/staff/invite`      | Yes | Phase 2 / Staff |
| `meri_team_4._staff_profile`      | Staff Profile       | `/app/:shopId/staff/:memberId`   | Yes | Staff           |
| `meri_team_5._roles_permissions`  | Roles & Permissions | `/app/:shopId/staff/roles`       | Yes | Phase 2 / Staff |
| `meri_team_6._attendance_shifts`  | Attendance & Shifts | `/app/:shopId/staff/attendance`  | Yes | Later Release   |
| `meri_team_7._staff_activity_log` | Staff Activity Log  | `/app/:shopId/staff/activity`    | Yes | Staff / Audit   |
| `meri_team_8._staff_performance`  | Staff Performance   | `/app/:shopId/staff/performance` | Yes | Later Release   |
| `meri_team_9._account_management` | Account Management  | `/app/:shopId/staff/accounts`    | Yes | Staff           |

## 9. Mera Plan — Subscriptions & Billing (7 Screens)

> **Important audit finding:** Four directories with flat `.html` suffixes actually belong to **Mera Plan**, not Settings.

| Folder                                | Page Title (Verified in HTML)        | Proposed Route               | HI  |
| ------------------------------------- | ------------------------------------ | ---------------------------- | :-: |
| `mera_plan_1._subscription_overview`  | Mera Plan — Subscription Overview    | `/app/:shopId/plan`          | Yes |
| `mera_plan_2._compare_plans`          | Mera Plan — Compare Plans            | `/app/:shopId/plan/compare`  | Yes |
| `mera_plan_3._plan_purchase_checkout` | Mera Plan — Plan Purchase & Checkout | `/app/:shopId/plan/checkout` | Yes |
| `billingpayments.html`                | Mera Plan — Billing & Payments       | `/app/:shopId/plan/billing`  | Yes |
| `gstinvoices.html`                    | Mera Plan — GST Invoices             | `/app/:shopId/plan/invoices` | Yes |
| `paymenthistory.html`                 | Mera Plan — Payment History          | `/app/:shopId/plan/payments` | Yes |
| `usagelimits.html`                    | Mera Plan — Usage & Limits           | `/app/:shopId/plan/usage`    | Yes |

## 10. Settings & Preferences (10 Screens)

| Folder                          | Page Title (Verified in HTML)         | Proposed Route                        | HI  |
| ------------------------------- | ------------------------------------- | ------------------------------------- | :-: |
| `shopprofile.html`              | Settings — Shop Profile               | `/app/:shopId/settings/shop`          | Yes |
| `businessgstdetails.html`       | Settings — Business & GST Details     | `/app/:shopId/settings/gst`           | Yes |
| `billinginvoicesettings.html`   | Settings — Billing & Invoice Settings | `/app/:shopId/settings/invoice`       | Yes |
| `inventorypreferences.html`     | Settings — Inventory Preferences      | `/app/:shopId/settings/inventory`     | Yes |
| `paymentsettings.html`          | Settings — Payment Settings           | `/app/:shopId/settings/payments`      | Yes |
| `notificationspreferences.html` | Settings — Notifications              | `/app/:shopId/settings/notifications` | Yes |
| `languageappearance.html`       | Settings — Language & Appearance      | `/app/:shopId/settings/appearance`    | Yes |
| `securityprivacy.html`          | Settings — Security & Privacy         | `/app/:shopId/settings/security`      | Yes |
| `dataexport.html`               | Settings — Data & Export              | `/app/:shopId/settings/data-export`   | Yes |
| `helpsupport.html`              | Settings — Help & Support             | `/app/:shopId/settings/support`       | Yes |

## 11. Super Admin — Platform Control Layer (12 Screens)

| Folder                                       | Page Title                                  | Proposed Route         | HI  |
| -------------------------------------------- | ------------------------------------------- | ---------------------- | :-: |
| `super_admin_1._platform_overview`           | Super Admin — Platform Overview             | `/admin`               | Yes |
| `super_admin_2._shop_management`             | Super Admin — Shop Management               | `/admin/shops`         | Yes |
| `super_admin_3._user_management`             | Super Admin — User Management               | `/admin/users`         | Yes |
| `super_admin_4._subscription_management`     | Super Admin — Subscription Management       | `/admin/subscriptions` | Yes |
| `super_admin_5._plans_pricing`               | Super Admin — Plans & Pricing               | `/admin/plans`         | Yes |
| `super_admin_6._revenue_payments`            | Super Admin — Revenue & Payments            | `/admin/revenue`       | Yes |
| `super_admin_7._support_complaints`          | Super Admin — Support & Complaints          | `/admin/support`       | Yes |
| `super_admin_8._platform_analytics`          | Super Admin — Platform Analytics            | `/admin/analytics`     | Yes |
| `super_admin_9._notifications_announcements` | Super Admin — Notifications & Announcements | `/admin/announcements` | Yes |
| `super_admin_10._system_health`              | Super Admin — System Health                 | `/admin/system-health` | Yes |
| `super_admin_11._audit_logs`                 | Super Admin — Audit Logs                    | `/admin/audit-logs`    | Yes |
| `super_admin_12._admin_settings`             | Super Admin — Admin Settings                | `/admin/settings`      | Yes |

## 12. Design System Reference (1 Interactive Screen + 2 Supporting Files)

| Path                                                  | Type     | Purpose                                                                                       |
| ----------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `dukaaniq_interactive_master_design_system/code.html` | HTML     | Interactive showcase: tokens, bilingual scale, role panels, 9 system states, responsive rules |
| `dukaaniq_master_design_system.md`                    | Markdown | Canonical written design-system spec                                                          |
| `product_logo_0280d8.png/screen.png`                  | PNG      | Official brand-logo sheet (no HTML)                                                           |

## Missing System Screens (Not in Stitch Export — Must Design in Implementation)

- `/404` — Not Found
- `/403` — Unauthorized / Missing Permission (e.g., Cashier attempting profit report)
- `/session-expired` — Re-authentication prompt
- `/maintenance` — Planned maintenance / API unavailable screen
- `/shop-suspended` — Tenant `SUSPENDED` / `PAST_DUE` graceful block state
- Staff-focused home shell (if Staff uses `/staff/:shopId/*` separately from Owner's `/app/:shopId/*`)
