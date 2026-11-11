// The full data export (B, 7.7): which tables go in, under which sheet name, in which order.
// Left out on purpose: identity and license numbers (encrypted, D-28; the last 4 digits come along
// in the licenses), confirmation-link hashes (D-23), and the audit log (its own screen, and huge).

export type ExportTable = { table: string; sheet: string };

export const EXPORT_TABLES: ExportTable[] = [
  { table: "customers", sheet: "العملاء" },
  { table: "customer_phones", sheet: "الهواتف" },
  { table: "referral_sources", sheet: "مصادر العملاء" },
  { table: "vehicles", sheet: "المركبات" },
  { table: "properties", sheet: "العقارات" },
  { table: "insurance_companies", sheet: "شركات التأمين" },
  { table: "insurance_types", sheet: "أنواع التأمين" },
  { table: "policies", sheet: "البوالص" },
  { table: "license_types", sheet: "أنواع الرخص" },
  { table: "vehicle_licenses_with_state", sheet: "رخص المركبات" },
  { table: "personal_licenses_with_state", sheet: "الرخص الشخصية" },
  { table: "receivables", sheet: "الذمم" },
  { table: "payments", sheet: "الدفعات" },
  { table: "payment_allocations", sheet: "توزيع الدفعات" },
  { table: "payment_reversals", sheet: "تصحيح الدفعات" },
  { table: "cash_closings", sheet: "إغلاق الصندوق" },
  { table: "ledgers", sheet: "الدفاتر" },
  { table: "paper_refs", sheet: "المراجع الورقية" },
  { table: "documents", sheet: "المرفقات" },
  { table: "follow_up_tasks", sheet: "المتابعات" },
  { table: "contact_logs", sheet: "سجل التواصل" },
  { table: "reminders", sheet: "التنبيهات" },
  { table: "message_attempts", sheet: "محاولات الرسائل" },
  { table: "reminder_schedules", sheet: "مواعيد التنبيه" },
  { table: "staff", sheet: "الموظفين" },
  { table: "office_settings", sheet: "إعدادات المكتب" },
];
