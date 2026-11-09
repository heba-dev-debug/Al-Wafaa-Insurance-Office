# قاعدة البيانات (مسودة)

هاي **مسودة** للاثنتين: كل وحدة بتاخد جداول أقسامها منها (D-43)، مكتوبة على المتطلبات الكاملة ([REQUIREMENTS.md](REQUIREMENTS.md)) والقرارات ([DECISIONS.md](DECISIONS.md)). كل تعديل بملف migration (شوف [CONTRIBUTING.md](CONTRIBUTING.md#قاعدة-البيانات)).

> ⚠️ **الحقول النهائية بتتأكد بعد تحليل ملفات Excel والدفاتر** (─1.2، ─1.3). أي حقل موجود عند المكتب ومش هون، بينضاف قبل 1.3.

### فهرس
1. [المبادئ](#المبادئ)
2. [العقد مع الواجهة: lib/queries](#العقد-مع-الواجهة-libqueries-قراءة)
3. [أشكال البيانات](#أشكال-البيانات-libqueriestypests-مقترح)
4. [Server Actions: lib/actions](#server-actions-libactions-كتابة)
5. [الجداول](#الجداول)
6. [الحالات](#الحالات)
7. [دوال مهمة](#دوال-مهمة)
8. [الصلاحيات (RLS)](#الصلاحيات-rls-الملخص)
9. [الفهارس والحجم](#الفهارس-والحجم)
10. [اختبارات لازم تكون](#اختبارات-لازم-تكون-npm-run-testdb)

---

## المبادئ

1. **كل جدول بيانات فيه:** `id uuid primary key default gen_random_uuid()`، `created_at timestamptz default now()`، `created_by uuid references staff`، `updated_at`، `updated_by`، و `archived_at`، `archived_by`، `archive_reason` (D-16).
2. **الفلوس `numeric(14,2)`** و `currency char(3) default 'ILS'` (D-14، D-15). **ما في عمود "متبقي"** بأي جدول: المتبقي بالـ views.
3. **التواريخ:** `date` لتواريخ الوثائق والاستحقاق، و `timestamptz` لوقت العمليات. "اليوم" = `(now() at time zone 'Asia/Hebron')::date` (D-12).
4. **ما في `delete`** على جداول البيانات: الصلاحية مسحوبة من كل الأدوار، والأرشفة بدالها (D-16).
5. **trigger سجل التعديلات** على كل جدول بيانات (D-17).
6. **الأرقام اللي بيشوفها الإنسان** (رقم العميل، رقم الدفعة) من `sequence`، ومنفصلة عن الـ `id`.
7. **أسماء الجداول والحقول بالإنجليزي**، والنصوص اللي بتطلع للمستخدم بالعربي بالواجهة.

---

## العقد مع الواجهة: `lib/queries` (قراءة)

> **الفكرة:** كل قسم إله ملف `lib/queries/<القسم>.ts` و `lib/actions/<القسم>.ts`، بتكتبه صاحبة القسم. الأقسام الثانية بتستعمل هاي الدوال بس، وأي تغيير عليها = `contract-change`.
> **كل دالة بتفحص الصلاحية أول إشي** (`requirePermission`)، والقاعدة بتفحصها كمان (RLS).
> **كل قائمة بترجع صفحة** (`Page<T>`)، مش كل السجلات (D-35).

### الموظفين والجلسة
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `getViewer()` | `Viewer`: زائر، موظف بصلاحياته، أو عميل من رابط | — |
| `getOfficeSettings()` | `OfficeSettings` | أي موظف |
| `getStaffMembers()`، `getStaffMember(id)`، `getRolePermissions()` | `StaffMember[]`، وصلاحيات كل دور من القاعدة | `staff` |
| `getAuditLog({ category?, q?, staffId?, table?, recordId?, from?, to?, page })` | `Page<AuditEntry>` (قبل وبعد للحقول اللي تغيّرت بس) | `audit` |

### شغل اليوم والمتابعة
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `getTodayStats()` | `TodayStats` (بدهم اتصال، بتنتهي خلال 7 أيام، المتأخر، المحصّل اليوم) | `followup` (المبالغ مع `finance`) |
| `getFollowUpQueue({ filter?, assignedTo?, page })` | `Page<FollowUpItem>` مرتّبة بالأولوية | `followup` |
| `getFollowUp(id)` | `FollowUpDetail` (العميل، الوثيقة، كل المحاولات) | `followup` |
| `getMessages({ status?, channel?, from?, to?, page })` | `Page<MessageAttemptRow>` + `MessageStats` | `followup` |

### العملاء
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `getCustomers({ q?, filter?, page })` | `Page<CustomerRow>` | `customers` |
| `getCustomer(id)` | `CustomerFile` (البيانات، الرصيد، الوثائق، التواصل، المتابعة) | `customers` |
| `findSimilarCustomers({ name?, phone?, nationalId? })` | `SimilarCustomer[]` | `customers` |
| `revealIdentity(customerId)` | `{ nationalId: string }` (وبينسجّل) | `sensitive` |
| `getVehicles({ customerId })`، `getProperties({ customerId })` | `Vehicle[]`، `Property[]` | `customers` |

### البوالص والرخص
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `getPolicies({ q?, state?, typeId?, companyId?, staffId?, expiresBefore?, page })` | `Page<PolicyRow>` + عدد كل حالة | `policies` |
| `getPolicy(id)` | `PolicyDetail` (الحساب، التجديدات، التنبيهات، المرفقات، المرجع) | `policies` |
| `getLicenses({ kind: "vehicle" \| "personal", state?, page })` | `Page<LicenseRow>` + `LicenseStats` | `licenses` |
| `getLicense(kind, id)` | `LicenseDetail` | `licenses` |
| `getLookups()` | `Lookups` (أنواع التأمين، الشركات، أنواع الرخص، المصادر، الدفاتر، الموظفين) | أي موظف |

### المالية والأرشيف
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `getFinanceStats()` | `FinanceStats` | `finance` |
| `getReceivables({ status?, customerId?, sort?, page })` | `Page<ReceivableRow>` | `finance` |
| `getPayments({ from?, to?, staffId?, method?, page })` | `Page<PaymentRow>` | `finance` |
| `getPayment(id)` | `PaymentDetail` (مع التصحيحات) | `finance` |
| **`getCustomerStatement(customerId, { policyId?, from?, to?, method?, staffId?, kinds?, page })`** | `Page<StatementLine>` + `StatementTotals`: كل الحركات من أول يوم، الأقدم أول، **والرصيد بعد كل حركة محسوب بالقاعدة** | `finance` |
| `getCashbox({ staffId?, date })` | `Cashbox` (حسب الطريقة، والإغلاق) | `finance` |
| `getLedgers({ all? })` | `Ledger[]` (مع عدد القيود وآخر صفحة) | `archive` |
| `findPaperRefs({ ledgerId?, page?, receiptNo?, customer?, pageNo? })` | `Page<PaperRefRow>` مع السجل المربوط وصورة الصفحة | `archive` |
| `getDocuments({ kind, id })` و `getDocumentUrl(documentId)` | `DocumentItem[]`، ورابط مؤقت 5 دقائق | حسب السجل المربوط |

### البحث واللوحة والتقارير
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `searchAll(q)` | `SearchResults` (عملاء، بوالص، رخص، دفعات، مراجع ورقية) | أي موظف (بس اللي بيقدر يشوفه) |
| `getManagerDashboard({ from?, to? })` | `ManagerDashboard` | `reports` (+`reports_finance`) |
| `getExpiringBoard({ kind?, staffId?, within? })` | `ExpiringBoard` | `followup` |
| `getReport(key, filters, page)` | `ReportPage` (أعمدة + صفوف + مجاميع) | حسب التقرير |

### الاستيراد
| الدالة | بترجع | الصلاحية |
|---|---|---|
| `getImportJobs()` | `ImportJob[]` | `import` |
| `getImportJob(id)` | `ImportJobDetail` (الأعداد، المجاميع، الحالة) | `import` |
| `getImportRows(jobId, { status?, page })` | `Page<ImportRowView>` | `import` |
| `getColumnMappings()` | `ColumnMapping[]` المحفوظة | `import` |

### بوابة العميل (بدون حساب)
| الدالة | بترجع |
|---|---|
| `getPortal(token)` | `PortalView \| null` (الوثائق، المتبقي، الدفعات. بدون أرقام حساسة) |
| `getConfirmation(token)` | `ConfirmationView \| null` (الوثيقة وتاريخها) |

---

## أشكال البيانات: `lib/queries/types.ts` (مقترح)

الأنواع مشتركة بين الأقسام، فأي تغيير فيها = `contract-change`.

```ts
export type Money = { amount: string; currency: "ILS" | "JOD" | "USD" }; // amount نص من القاعدة ("1250.00")، ما بينجمع بـ JS (D-15)

export type Page<T> = { rows: T[]; total: number; page: number; pageSize: number };

export type DocState = "active" | "expiring" | "expired" | "awaiting_renewal" | "renewed" | "cancelled" | "draft";
export const DOC_STATE_LABEL: Record<DocState, string> = {
  active: "سارية", expiring: "قرّبت", expired: "منتهية", awaiting_renewal: "بانتظار التجديد",
  renewed: "مجددة", cancelled: "ملغاة", draft: "مسودة",
};

export type Permission =
  | "customers" | "policies" | "licenses" | "finance" | "finance_correct" | "archive" | "followup"
  | "reports" | "reports_finance" | "sensitive" | "import" | "export" | "settings" | "staff" | "audit";

export type Viewer =
  | { kind: "guest" }
  | { kind: "staff"; staffId: string; name: string; role: "owner" | "office" | "followup"; permissions: Permission[] }
  | { kind: "customer"; customerId: string; firstName: string };

export type CustomerRow = {
  id: string; number: string;            // "C-01842"
  name: string; phone: string;           // "+970599123456"
  area: string | null;
  docsCount: { policies: number; licenses: number };
  balance: Money | null;                 // null إذا ما عنده صلاحية finance
  referral: string | null;
  flag: "followup" | "overdue" | "expiring" | "ok";
};

export type CustomerFile = {
  id: string; number: string; name: string; createdAt: string; createdBy: string;
  phones: { number: string; label: string | null; isPrimary: boolean }[];
  email: string | null; area: string | null; referral: string | null; notes: string | null;
  whatsappConsent: boolean;
  nationalIdMasked: string | null;       // "•••••• 5678". الكامل بـ revealIdentity() بس (D-28)
  balance: { due: Money; paid: Money; remaining: Money; overdueDays: number | null } | null;
  documents: DocCard[];                  // البوالص والرخص، المنتهي أول
  vehicles: Vehicle[]; properties: Property[];
  timeline: TimelineItem[];              // آخر 20: رسائل، اتصالات، دفعات، تجديدات
  portalLinkActive: boolean;
};

export type DocCard = {
  kind: "policy" | "vehicle_license" | "personal_license";
  id: string; title: string;             // "تأمين سيارة شامل"
  subtitle: string;                      // "TK-2025-88140 · التكافل · 7-4521-95"
  state: DocState; expiresOn: string;    // "2026-10-19"
  daysLeft: number;                      // سالب إذا منتهية
  premium: Money | null;
};

export type PolicyRow = {
  id: string; number: string; customer: { id: string; name: string };
  type: string; company: string; subject: string | null; // اللوحة أو العقار
  expiresOn: string; state: DocState; premium: Money; remaining: Money | null;
};

export type PolicyDetail = PolicyRow & {
  issuedOn: string; startsOn: string; sumInsured: Money | null;
  vehicle: Vehicle | null; property: Property | null;
  createdBy: string; createdAt: string; referral: string | null; notes: string | null;
  account: { due: Money; paid: Money; remaining: Money; paidPercent: number };
  paperRefs: PaperRef[];
  renewals: { id: string; number: string; period: string; renewedOn: string | null; premium: Money }[];
  reminders: { at: string; step: string; channel: "whatsapp" | "sms"; status: ReminderStatus }[];
  documents: { id: string; name: string; kind: "pdf" | "image" }[];
};

export type ReminderStatus =
  | "scheduled" | "ready" | "sent" | "delivered" | "read" | "confirmed" | "renewal_requested"
  | "failed" | "no_reply" | "escalated" | "contacted" | "renewed" | "declined" | "closed";

export type FollowUpItem = {
  id: string; priority: number;          // الأعلى أول (المنتهي، ما ردّ، الأقرب)
  customer: { id: string; name: string; phone: string };
  doc: { kind: DocCard["kind"]; id: string; title: string; ref: string };
  expiresOn: string; daysLeft: number;
  lastContact: string | null;            // "3 رسائل، ما ردّ"
  assignedTo: { id: string; name: string } | null;
  dueOn: string;
  whatsapp: { messageUrl: string; chatUrl: string }; // wa.me جاهز (D-22)
};

export type ContactOutcome =
  | "will_renew" | "no_answer" | "remind_later" | "renewed_elsewhere" | "declined" | "wrong_number";

export type ReceivableRow = {
  id: string; number: string; customer: { id: string; name: string };
  policy: { id: string; number: string } | null;
  due: Money; paid: Money; remaining: Money; dueOn: string;
  status: "unpaid" | "partial" | "paid" | "overdue"; overdueDays: number | null;
};

export type PaymentRow = {
  id: string; number: string; paidAt: string; customer: { id: string; name: string };
  amount: Money; method: "cash" | "transfer" | "cheque" | "card";
  receivedBy: string; paperRef: string | null; // "سند 4419 · دفتر 7 ص 32"
  remainingAfter: Money; reversed: boolean;
};

export type StatementLine = {
  at: string;                                   // ISO، بتوقيت فلسطين بالعرض
  kind: "receivable" | "payment" | "reversed_payment" | "reversal";
  ref: string;                                  // "R-8102" أو "P-28544"
  description: string;                          // "قسط تأمين سيارة · TK-2025-88140"
  debit: Money | null;                          // عليه (ذمة)
  credit: Money | null;                         // دفع
  balanceAfter: Money | null;                   // null للدفعة المصحّحة (ما بتنحسب)
  method: { kind: "cash" | "transfer" | "cheque" | "card"; details: string | null } | null; // "شيك 120044 · بنك القدس"
  payer: { kind: "customer" } | { kind: "other"; name: string; relation: string | null; phone: string | null } | null;
  staff: { name: string; action: "recorded" | "received" | "corrected" };
  reason: string | null;                        // سبب التصحيح
  paperRef: string | null;                      // "سند 3412 · دفتر 6 ص 25"
};
export type StatementTotals = { due: Money; paid: Money; remaining: Money; payments: number; reversals: number; firstPaymentAt: string | null; lastPaymentAt: string | null };

export type PaperRef = { id: string; ledger: string; page: number; line: number | null; receiptNo: string | null; date: string };

export type Vehicle = { id: string; plate: string; make: string | null; model: string | null; year: number | null };
export type Property = { id: string; kind: string; address: string; description: string | null };

export type TodayStats = { toCall: number; toCallExpired: number; expiringWeek: { policies: number; licenses: number }; overdue: Money | null; collectedToday: Money | null; paymentsToday: number };

export type PortalView = {
  firstName: string; office: { name: string; whatsapp: string };
  remaining: Money | null; documents: DocCard[];
  payments: { paidAt: string; amount: Money }[];
};
```

> الأنواع الباقية (`StaffMember`، `AuditEntry`، `LicenseRow`، `Cashbox`، `ManagerDashboard`، `ReportPage`، `ImportRowView`…) بتنكتب بنفس الطريقة مع كل قسم، وكل وحدة بتضيف أنواع قسمها.

---

## Server Actions: `lib/actions` (كتابة)

```ts
// lib/actions/types.ts
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ActionErrorCode; message: string; field?: string } }; // message بالعربي، جاهز للعرض

export type ActionErrorCode =
  | "not_implemented" | "invalid_input" | "invalid_phone" | "forbidden" | "not_found"
  | "duplicate_customer"   // في عميل مشابه، ولازم قرار
  | "duplicate_receipt"    // رقم السند موجود بنفس الدفتر
  | "overpayment"          // الدفعة أكبر من المتبقي
  | "currency_mismatch" | "future_date"
  | "already_renewed" | "already_reversed" | "already_closed"
  | "stale"                // حدا عدّل السجل بنفس الوقت، رجّع حمّل
  | "rate_limited" | "wrong_credentials"
  | "account_locked"       // 5 محاولات غلط: موقوف 15 دقيقة (D-26)
  | "account_disabled"     // المدير وقّف الحساب (D-25)
  | "mfa_required" | "unknown";
```

| الملف | الدوال | الصلاحية |
|---|---|---|
| `lib/actions/auth.ts` | `signIn`، `verifyMfa`، `signOut`، `signOutEverywhere`، `activateAccount(token, password)` | — |
| `lib/actions/staff.ts` | `inviteStaff(input)` (بترجع رابط التفعيل ونص واتساب ورابط wa.me)، `resendInvite(id)`، `updateStaff(id, input)`، `setStaffActive(id, active, reason)` | `staff` |
| `lib/actions/customers.ts` | `createCustomer` (بترجع `duplicate_customer` مع المشابهين إلا إذا `confirmNew`)، `updateCustomer`، `archiveCustomer(reason)`، `mergeCustomers(keepId, mergeId, reason)`، `setIdentity`، `createPortalLink` | `customers` (+`sensitive`) |
| `lib/actions/assets.ts` | `saveVehicle`، `saveProperty`، `archiveVehicle` | `customers` |
| `lib/actions/policies.ts` | `createPolicy` (بتعمل الذمة لحالها)، `updatePolicy`، `renewPolicy(oldId, input)`، `cancelPolicy(id, reason)` | `policies` |
| `lib/actions/licenses.ts` | `createLicense`، `renewLicense`، `cancelLicense` | `licenses` |
| `lib/actions/finance.ts` | `createReceivable`، **`previewPayment(input)`** (الملخص قبل الحفظ: المتبقي قبل وبعد، بدون ما يحفظ)، `recordPayment(input)`، `reversePayment(id, reason, replacement?)`، `closeCashbox(date, counted, note?)` | `finance` (+`finance_correct`) |
| `lib/actions/archive.ts` | `createLedger`، `archiveLedger(id, reason)`، `addPaperRef`، `uploadDocument(FormData: file, kind, id)` (بعد التصغير بالمتصفح، والنوع من أول البايتات)، `openDocument(id)`، `archiveDocument(id, reason)` | `archive` |
| `lib/actions/followup.ts` | `logWhatsappAttempt(followUpId, kind)`، `recordContactResult(input)`، `assignFollowUp`، `closeFollowUp(reason)` | `followup` |
| `lib/actions/public.ts` | `confirmReminder(token, answer: "received" \| "renew")` | — (بالـ token) |
| `lib/actions/reports.ts` | `logExport(key, filters, rowCount)` | `export` |
| `lib/actions/import.ts` | `createImportJob(file, mapping)`، `pushImportRows(jobId, rows)` (500 بالمرة)، `validateImport(jobId)`، `resolveRow(rowId, action)`، `commitImport(jobId)` | `import` |
| `lib/actions/settings.ts` | الأنواع والشركات والمصادر والدفاتر، `saveReminderSchedule`، `saveOfficeSettings` | `settings` |

**كل** دالة أول سطر فيها: `const staff = await requirePermission("…")`. **وكل دالة فلوس** بتستدعي دالة بالقاعدة (مش `insert` من JS)، عشان القيود والمعاملة والسجل يكونوا بمكان واحد.

```ts
export type RecordPaymentInput = {
  customerId: string;
  allocations: { receivableId: string; amount: string }[];  // نص "700.00"، مش number (D-15)
  currency: "ILS" | "JOD" | "USD";
  method: "cash" | "transfer" | "cheque" | "card";
  paidAt: string;                                            // ISO، مش بالمستقبل
  paperRef: { ledgerId: string; page: number; line?: number; receiptNo: string } | null;
  asCredit?: boolean;                                        // الزايد رصيد للعميل، بموافقة صريحة
  note?: string;
};
export type RecordPaymentResult = { paymentId: string; number: string; remainingAfter: Money; receiptUrl: string };
```

---

## الجداول

### الإعدادات والموظفين
| الجدول | أهم الحقول |
|---|---|
| `office_settings` (سطر واحد) | `name`، `phones`، `whatsapp`، `address`، `default_currency`، `reminder_send_time` (`09:00`)، `escalate_after_unanswered` (2)، `sms_enabled` (**false**)، `whatsapp_api_enabled` (false)، **`monthly_message_cap`** (D-40)، `session_hours` (12) |
| `staff` | `user_id` (auth)، `username` (unique)، `name`، `phone`، `role` (`owner`/`office`/`followup`)، `extra_permissions text[]`، `revoked_permissions text[]`، `access` (`anywhere`/`office_only`)، `mfa_required`، `is_active`، `activated_at` |
| `staff_invites` | `staff_id`، `token_hash`، `expires_at` (48 ساعة)، `used_at` |
| `login_events` | `username`، `staff_id`، `success`، `reason`، `ip`، `user_agent`، `at` |
| `referral_sources` | `name`، `kind` (`person`/`ad`/`customer`/`other`)، `customer_id` (إذا عميل أحاله) |

### العملاء وأصولهم
| الجدول | أهم الحقول |
|---|---|
| `customers` | `number` (`C-00001` من sequence)، `full_name`، **`name_norm`** (من `normalize_ar`)، `email`، `area`، `address`، `referral_source_id`، `notes`، `whatsapp_consent`، `consent_at`، `merged_into_id` (D-16) |
| `customer_phones` | `customer_id`، `phone` (مع المقدّمة)، `label`، `is_primary` (واحد بس لكل عميل)، `on_whatsapp` (null/true/false) |
| `customer_identities` | `customer_id` (واحد لكل عميل)، `id_type` (`national_id`/`passport`/`company`/`other`)، **`number_enc bytea`** (مشفّر بمفتاح `identity_key` بـ Supabase Vault)، **`number_hash`** (HMAC للبحث)، `last4` (D-28). **الكتابة بـ `set_identity()` بس**، والعمودين المشفّرين ما إلهم `select` لأي موظف |
| `vehicles` | `customer_id` (المالك، وبيتغيّر لما تنباع)، `plate` (زي ما انكتبت)، **`plate_norm`** (أرقام بس، بـ `normalize_plate`)، `make`، `model`، `year`، `chassis_no` (أحرف كبيرة وأرقام). **ما في لوحة ولا شاصي مرتين** بين المركبات الفعّالة (D-38) |
| `properties` | `customer_id`، `kind` (`house`/`apartment`/`shop`/`building`/`land`/`warehouse`/`other`)، `address`، `area` (واحد منهم على الأقل)، `description` |

### التأمين
| الجدول | أهم الحقول |
|---|---|
| `insurance_companies` | `name`، `is_active`، `sort` |
| `insurance_types` | `name`، `subject` (`vehicle`/`property`/`none`)، `reminder_schedule_id`، `is_active` |
| `policies` | `number`، `customer_id`، `type_id`، `company_id`، `vehicle_id`، `property_id`، `issued_on`، `starts_on`، **`expires_on`**، `sum_insured`، `premium`، `currency`، `status` (`draft`/`active`/`awaiting_renewal`/`renewed`/`cancelled`)، **`renewed_from_id`**، `cancel_reason`، `referral_source_id`، `responsible_staff_id`، `notes`. قيد: `expires_on > starts_on`، وما في بوليصتين حيّتين (`draft`/`active`/`awaiting_renewal`) بنفس الرقم (`number_norm`) والشركة. **المركبة أو العقار لازم يطابقوا نوع التأمين (`subject`) ويكونوا لنفس العميل**، و`renewed` و`cancelled` نهائيين، و`renewed` بس لما تنعمل الجديدة اللي بتأشر عليها (D-19)، ومرة وحدة. والملغاة بدها `cancel_reason` |

### الرخص
| الجدول | أهم الحقول |
|---|---|
| `license_types` | `name`، `kind` (`vehicle`/`personal`)، `reminder_schedule_id` |
| `vehicle_licenses` | `customer_id`، `vehicle_id`، `policy_id` (اختياري)، `number_enc`، `number_last4`، `issued_on`، **`expires_on`**، `status`، `renewed_from_id`، `responsible_staff_id`، `notes` |
| `personal_licenses` | `customer_id`، `type_id`، `category`، `number_enc`، `number_last4`، `issued_on`، **`expires_on`**، `status`، `renewed_from_id`، `responsible_staff_id`، `notes` |

### المالية (D-15)
| الجدول | أهم الحقول |
|---|---|
| `receivables` | `number` (`R-…`)، `customer_id`، `policy_id` (اختياري)، `description`، **`amount`** (> 0)، `currency`، `due_on`، `responsible_staff_id`، `notes` |
| `payments` | `number` (`P-…`)، `customer_id`، **`amount`** (> 0)، `currency`، `method`، `method_details jsonb` (رقم الشيك، البنك، رقم التحويل)، `paid_at` (≤ now)، `received_by`، **`payer_kind`** (`customer`/`other`)، **`payer_name`**، **`payer_relation`**، **`payer_phone`**، `is_credit`، **`replaces_payment_id`** (الدفعة المصحّحة اللي هاي بدالها)، `note`. **⛔ trigger بيرفض `update` و `delete`** |
| `payment_allocations` | `payment_id`، `receivable_id`، `amount` (> 0). قيد: مجموع التوزيع = مبلغ الدفعة (إلا الرصيد)، ونفس العملة |
| `payment_reversals` | `payment_id` (unique)، `reason` (إجباري). مين صحّح ووقتيش = `created_by` و `created_at`. والبديل مربوط من `payments.replaces_payment_id` |
| `cash_closings` | `staff_id`، `date`، `expected jsonb` (حسب الطريقة والعملة)، `counted jsonb`، `difference jsonb`، `note`. unique (`staff_id`، `date`)، وما بيتعدّل (D-39) |
| view `receivable_balances` | لكل ذمة: `paid` = مجموع التوزيعات من دفعات **مش مصحّحة**، `remaining` = `amount − paid`، `status` محسوبة، `overdue_days` |
| view `customer_balances` | لكل عميل وعملة: المستحق، المدفوع، المتبقي، الرصيد الزايد |

### الأرشيف والملفات
| الجدول | أهم الحقول |
|---|---|
| `ledgers` | `kind` (`receipts`/`policies`/`other`)، `number`، `label`، `started_on`، `ended_on` |
| `paper_refs` | `ledger_id`، `page`، `line`، `receipt_no`، `entry_date`، وواحد بس من: `customer_id`، `policy_id`، `vehicle_license_id`، `personal_license_id`، `receivable_id`، `payment_id` (قيد `num_nonnulls(...) = 1`). unique (`ledger_id`، `receipt_no`) |
| `documents` | `storage_path` (bucket `documents` خاص)، `file_name`، `mime`، `size_bytes`، وواحد بس من نفس الروابط، و `paper_ref_id` (صورة الصفحة) |

### التنبيهات والمتابعة (D-18، D-21، D-22، D-23)
| الجدول | أهم الحقول |
|---|---|
| `reminder_schedules` | `name`، `steps jsonb`: `[{"offset":-7,"key":"first"},{"offset":-3,"key":"reminder"},{"offset":-1,"key":"last"},{"offset":0,"key":"today"}]`، `after_every_days` (3)، `after_max_days` (14) |
| `reminders` | `subject_type` (`policy`/`vehicle_license`/`personal_license`)، `subject_id`، `customer_id`، `step_key`، `scheduled_for date`، `channel` (`whatsapp`)، `status` (الحالات تحت)، `message_text`، `stopped_reason`. unique (`subject_type`، `subject_id`، `step_key`، `scheduled_for`): ما في رسالتين لنفس الخطوة |
| `message_attempts` | `reminder_id` (اختياري)، `customer_id`، `phone`، `channel`، `kind` (`message`/`call`)، `mode` (`manual`/`api`)، `staff_id`، `provider_message_id`، `status` (`opened`/`sent`/`delivered`/`read`/`failed`)، `error`، `at` |
| `follow_up_tasks` | `subject_type`، `subject_id`، `customer_id`، `assigned_to`، `priority` (محسوبة)، `due_on`، `status` (`open`/`snoozed`/`escalated`/`closed`)، `close_reason`، `customer_replied_at` |
| `contact_logs` | `follow_up_id`، `staff_id`، `kind` (`whatsapp_call`/`whatsapp_message`/`phone`/`visit`)، `outcome` (`ContactOutcome`)، `next_step`، `next_on`، `note`، `at` |
| `confirmation_links` | `subject_type`، `subject_id`، `customer_id`، `token_hash`، `expires_at`، `answered` (`received`/`renew`)، `answered_at` |
| `portal_links` | `customer_id`، `token_hash`، `created_by`، `revoked_at`، `last_opened_at`، `open_count` |

### السجل والاستيراد
| الجدول | أهم الحقول |
|---|---|
| `audit_log` | `id bigserial`، `table_name`، `record_id`، `action` (`insert`/`update`/`archive`/`reveal`/`export`/`import`/`login`)، `old_data jsonb`، `new_data jsonb`، `changed_fields text[]`، `reason`، `staff_id`، `at`. **append-only** (D-17) |
| `import_jobs` | `file_name`، `file_sha256` (بصمة الملف)، `file_size`، `storage_path` (الأصلي، بالـ bucket الخاص `imports`)، `sheet`، `mapping jsonb`، `status` (`uploading`/`validating`/`review`/`committing`/`done`/`failed`)، `totals jsonb` (الصفوف ومجاميع المبالغ من Excel)، `result jsonb` (بعد الاعتماد)، `created_by` (مين بدأه)، `committed_by`، `committed_at`. الملف والورقة والمطابقة والمجاميع بتنحط وهو `uploading` بس، والـ job المنتهي ما بيتغيّر |
| `import_rows` | `job_id`، `row_no`، `raw jsonb` (زي ما هو من Excel)، `parsed jsonb`، `status` (`pending`/`valid`/`error`/`duplicate`/`conflict`/`excluded`/`imported`)، `issues jsonb` (الأسباب بالعربي)، `resolution` (`new`/`merge:<id>`/`skip`)، `created_ids jsonb`. `raw` ما بيتغيّر، والصفوف بتنضاف وهو `uploading` بس. سجل التعديلات بيسجّل قرار الموظف (`resolution`) بس، مش كل صف |
| `column_mappings` | `name`، `fingerprint` (أسماء الأعمدة)، `mapping jsonb` |

---

## الحالات

### البوليصة والرخصة (D-19، D-20)
```
draft ──► active ──────────────► renewed   (لما تنعمل الجديدة المربوطة)
            │  ▲
            │  └── awaiting_renewal  (العميل قال رح يجدد)
            └──► cancelled  (بسبب)

العرض (view): active + expires_on > اليوم+7 = سارية
              active + خلال 7 أيام       = قرّبت
              active + expires_on < اليوم = منتهية
```

### التنبيه (`reminders.status`)
```
scheduled ──► ready ──► sent ──► delivered ──► read
                │         │          │
                │         └──► failed  (الرقم مش على واتساب، رفض…)
                ▼
          (يدوي: الموظف بيكبس "رسالة" ← sent)

بعد الإرسال:  confirmed | renewal_requested   (من رابط التأكيد)
              no_reply ──► escalated ──► contacted
النهاية:      renewed | declined | closed       (والتنبيهات الجاية بتتلغى)
```

### المتابعة (`follow_up_tasks.status`)
`open` ← `snoozed` (لموعد) ← `escalated` (للمسؤول) ← `closed` (بسبب: `renewed`، `declined`، `renewed_elsewhere`، `sold`، `wrong_number`، `other`).

### الذمة (محسوبة)
`unpaid` (ما في دفع) · `partial` · `paid` (المتبقي 0) · `overdue` (متبقي و `due_on` < اليوم).

---

## دوال مهمة

| الدالة | شو بتعمل |
|---|---|
| `has_permission(p)` | للـ RLS: الموظف الحالي عنده الصلاحية؟ (`owner` دايمًا آه، والموظف الموقوف لأ) |
| `normalize_ar(text)`، `normalize_phone(text)`، `normalize_plate(text)` | التوحيد للبحث والاستيراد (D-13، D-34) |
| `create_customer(...)` | بتدوّر على المشابه أول، وبترجعه إلا إذا `confirm_new`. وبتعمل الرقم |
| `merge_customers(keep, merge, reason)` | بتنقل كل السجلات، وبتأرشف المكرر، وبتسجّل |
| `create_policy(...)` | البوليصة + الذمة (القسط) + المرجع الورقي + جدولة التنبيهات، بمعاملة وحدة |
| `renew_policy(old_id, ...)` | الجديدة مربوطة، القديمة `renewed`، تنبيهات القديمة ومتابعاتها بتتسكّر |
| `record_payment(...)` | بتفحص كل قواعد D-15، بتوزّع، بتربط المرجع، بترجع المتبقي، بمعاملة وحدة |
| `reverse_payment(id, reason)` | القيد العكسي. وللتصحيح مع دفعة صحيحة بنفس الخطوة: `record_payment(… p_replaces, p_replace_reason)` |
| `customer_statement(customer_id, filters)` | الذمم والدفعات والتصحيحات كحركات مرتّبة بالوقت، مع **الرصيد التراكمي** (`sum() over (order by at)`) بدون الدفعات المصحّحة |
| `cashbox(date, staff?)` و `close_cashbox(date, counted, note)` | الصندوق: المستلم حسب الطريقة والعملة (بدون المصحّح). الإغلاق للموظف نفسه بس: بتحسب المتوقع من الدفعات والفرق، بتحفظهم مرة وحدة (`already_closed`)، وما بتتعدّل |
| `generate_reminders(day)` | كل يوم (`pg_cron`): لكل وثيقة `active` بتنتهي حسب الجدول، بتعمل التنبيه والمتابعة (إذا مش موجودين)، وبتحسب الأولوية، وبتحوّل اللي ما ردّ |
| `followup_priority(...)` | المنتهي أول، بعدين ما ردّ، بعدين الأقرب، بعدين الأقدم |
| `confirm_by_token(token, answer)` | بتفحص الـ hash والمدة، بتسجّل الرد، بتوقف الرسائل، وبتعمل متابعة إذا "بدي أجدد" |
| `portal_view(token)` | بترجع بيانات العميل للبوابة بس، بدون أي إشي حساس، وبتسجّل الفتح |
| `reveal_identity(customer_id)` | بتفك التشفير لصاحب `sensitive` بس، وبتسجّل **حتى المرفوض**. بترجع `jsonb`: `{ok:true, number}` أو `{ok:false, code:'forbidden'\|'not_found'}` (مش خطأ، عشان السجل ما ينلغى) |
| `set_identity(customer_id, type, number)` | الطريقة الوحيدة لحفظ رقم الهوية: بتوحّده، بتشفّره، بتحسب الـ hash وآخر 4 (`customers` بدون followup) |
| `find_customers_by_identity(number)` | العملاء اللي إلهم هالرقم، بالـ hash، بدون ما ينكشف (`customers` بدون followup) |
| `search_all(q)` | بحث موحّد، بيرجع أول 10 من كل نوع، وبيحترم الصلاحيات |
| `report_*(filters, page)` | دالة لكل تقرير، بترجع الصفوف والمجاميع |
| `import_validate(job, after, limit)`، `import_fix_row`، `import_resolve_row`، `import_commit_start/rows/finish(job)` | التحقق (500 صف بالمرة)، التصحيح والقرار، والاعتماد (صف صف، والصف الغلط بيرجع لحاله) والمطابقة. الاعتماد للمدير بس. الذمم والدفعات المستوردة فيها `import_row_id` (التفاصيل بـ [DATA-IMPORT.md](DATA-IMPORT.md)) |
| `audit_trigger()` | الـ trigger العام لسجل التعديلات |
| `forbid_payment_change()` | الـ trigger اللي بيرفض تعديل الدفعات وحذفها |

---

## الصلاحيات (RLS): الملخص

| | زائر | عميل (رابط) | followup | office | owner |
|---|---|---|---|---|---|
| العملاء (الأساسي) | ⛔ | ⛔ (عبر `portal_view` بس) | قراءة | قراءة وكتابة | كل إشي |
| `customer_identities` | ⛔ | ⛔ | ⛔ | الأخير 4 أرقام، والكامل بـ `sensitive` + سجل | كل إشي + سجل |
| المركبات والعقارات | ⛔ | ⛔ | قراءة | قراءة وكتابة | كل إشي |
| البوالص والرخص | ⛔ | ⛔ | قراءة | قراءة وكتابة | كل إشي |
| الذمم والدفعات | ⛔ | ⛔ | ⛔ | قراءة وإضافة (بدون تعديل) | + التصحيح |
| `cash_closings` | ⛔ | ⛔ | ⛔ | تبعه بس | كل إشي (قراءة) |
| الدفاتر والمراجع والملفات | ⛔ | ⛔ | قراءة المراجع | قراءة وإضافة | كل إشي |
| التنبيهات والمتابعة والاتصالات | ⛔ | ⛔ | قراءة وكتابة | قراءة وكتابة | كل إشي |
| الإعدادات والقوائم | ⛔ | ⛔ | قراءة | قراءة | كتابة (`settings`) |
| `staff`، `staff_invites` | ⛔ | ⛔ | سطره بس | سطره بس | كل إشي (`staff`) |
| `audit_log` | ⛔ | ⛔ | ⛔ | ⛔ | قراءة بس (حتى owner ما بيعدّل) |
| `import_*` | ⛔ | ⛔ | ⛔ | ⛔ (إلا بـ `import`) | كل إشي |
| `delete` على أي جدول بيانات | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ (أرشفة بس) |

---

## الفهارس والحجم

- `customers (name_norm gin_trgm_ops)`، `customer_phones (phone)`، `customer_identities (number_hash)`، `vehicles (plate_norm)`.
- `policies (expires_on) where status = 'active'`، `policies (customer_id)`، `policies (number)`، وزيهم للرخص.
- `receivables (customer_id)`، `receivables (due_on)`، `payment_allocations (receivable_id)`، `payments (paid_at)`، `payments (received_by, paid_at)`.
- `reminders (scheduled_for, status)`، `follow_up_tasks (assigned_to, status, priority desc)`.
- `paper_refs (ledger_id, page)`، `paper_refs (receipt_no)`.
- `audit_log (table_name, record_id)`، `audit_log (at)`، وبيتقسّم بالسنة (partition) لما يكبر.
- **كل قائمة صفحات من 50**، والأعداد من `count` بفلتر، والأرقام الكبيرة من views مجمّعة (D-35).

---

## اختبارات لازم تكون (`npm run test:db`)

**الفلوس (أهم إشي):**
- دفعة 700 على ذمة 2,600 مدفوع منها 1,400 ← المتبقي 500 بالزبط.
- دفعة أكبر من المتبقي ← `overpayment`، إلا مع `as_credit`.
- دفعة صفر أو سالبة، أو بتاريخ بالمستقبل، أو بعملة ثانية ← مرفوضة.
- `update` أو `delete` على `payments` ← مرفوض، **حتى كـ owner وحتى بـ SQL مباشر.**
- القيد العكسي بيرجّع المتبقي، والدفعة الأصلية بتضل، وما في تصحيحين لنفس الدفعة.
- مجموع التوزيع لازم يساوي مبلغ الدفعة.
- رقم سند مكرر بنفس الدفتر ← `duplicate_receipt`.
- `close_cashbox` بيحسب المتوقع صح، وما بيتعاد لنفس اليوم.
- **كشف الحساب:** آخر رصيد بالكشف = المتبقي بـ `customer_balances` بالزبط، والدفعة المصحّحة ظاهرة بس ما بتنحسب، والترتيب بالوقت صح حتى لحركتين بنفس الدقيقة.
- دفعة من "شخص ثاني" بدون اسم ← مرفوضة.
- **مجاميع عشوائية:** 1,000 دفعة عشوائية، ومجموع المتبقي بالـ view = المستحق ناقص المدفوع بالزبط.

**الصلاحيات:**
- followup ما بيشوف الدفعات ولا الأرقام الحساسة، **حتى بطلب API مباشر.**
- office بيشوف آخر 4 أرقام بس، و `reveal_identity` بدون `sensitive` ← مرفوض، ومعه بينسجّل.
- الموظف الموقوف ما بيقرأ ولا إشي.
- ما حدا بيعدّل أو بيمسح من `audit_log`.
- رابط بوابة ملغي أو غلط ← ولا إشي. والصحيح بيرجع بيانات عميله بس.

**السجل والأرشفة:**
- كل `insert` و `update` بيكتب بـ `audit_log` بالقيم قبل وبعد.
- `delete` على أي جدول بيانات ← مرفوض.
- دمج عميلين بينقل كل السجلات وما بيضيّع ولا وحدة.

**الوثائق والتنبيهات:**
- التجديد: الجديدة مربوطة، القديمة `renewed`، تنبيهاتها ومتابعاتها مسكّرة.
- `generate_reminders` ليوم معيّن بيعمل الخطوات الصح (−7، −3، −1، 0، وبعدها كل 3 لـ 14)، **وما بيكرّر** إذا انشغّل مرتين.
- الوثيقة المجددة أو المغلقة ما إلها تنبيهات جديدة.
- العميل اللي ردّ ما بتنعمله رسائل تلقائية زيادة.
- رسالتين بدون رد ← `escalated`.
- "اليوم" صح حوالين نص الليل وتغيير التوقيت الصيفي (`Asia/Hebron`).

**البحث والتوحيد:**
- `normalize_ar('أحمد عودة')` = `normalize_ar('احمد عوده')`.
- `normalize_phone('0599123456')` = `+970599123456`.
- البحث بـ `7452195` بيلاقي `7-4521-95`.
