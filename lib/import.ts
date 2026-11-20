// The Excel import's fields (8.2, D-31), for the browser and the server alike. The database
// checks every value (import_validate, 8.4); this only helps a person match columns.
// Keep IMPORT_FIELDS in sync with public.import_fields() (20261109140000_import_validate.sql).

export const IMPORT_FIELDS = [
  "name",
  "phone",
  "phone2",
  "national_id",
  "area",
  "address",
  "notes",
  "plate",
  "vehicle_make",
  "vehicle_model",
  "vehicle_year",
  "insurance_type",
  "company",
  "policy_number",
  "issued_on",
  "starts_on",
  "expires_on",
  "premium",
  "paid",
  "remaining",
  "currency",
  "due_on",
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];
/** A column's match: a field, or "ignore". */
export type ImportTarget = ImportField | "ignore";
/** Excel column name → field. */
export type ImportMapping = Record<string, ImportTarget>;

export const FIELD_LABEL: Record<ImportField, string> = {
  name: "الاسم الكامل",
  phone: "الموبايل",
  phone2: "موبايل ثاني",
  national_id: "رقم الهوية",
  area: "المنطقة",
  address: "العنوان",
  notes: "ملاحظات العميل",
  plate: "رقم السيارة",
  vehicle_make: "نوع السيارة",
  vehicle_model: "الموديل",
  vehicle_year: "سنة الصنع",
  insurance_type: "نوع التأمين",
  company: "شركة التأمين",
  policy_number: "رقم البوليصة",
  issued_on: "تاريخ الإصدار",
  starts_on: "تاريخ البداية",
  expires_on: "تاريخ الانتهاء",
  premium: "المطلوب (القسط)",
  paid: "المدفوع",
  remaining: "الباقي",
  currency: "العملة",
  due_on: "تاريخ الذمة (أو آخر دفعة)",
};

export const FIELD_GROUPS: { label: string; fields: ImportField[] }[] = [
  { label: "العميل", fields: ["name", "phone", "phone2", "national_id", "area", "address", "notes"] },
  { label: "السيارة", fields: ["plate", "vehicle_make", "vehicle_model", "vehicle_year"] },
  { label: "البوليصة", fields: ["insurance_type", "company", "policy_number", "issued_on", "starts_on", "expires_on"] },
  { label: "الفلوس", fields: ["premium", "paid", "remaining", "currency", "due_on"] },
];

export const MONEY_FIELDS: ImportField[] = ["premium", "paid", "remaining"];

// Names offices give their columns. Matched after tidying (أ/إ/آ → ا, ة → ه, ى → ي, no spaces).
const SYNONYMS: Record<ImportField, string[]> = {
  name: ["الاسم", "اسم", "اسم الزبون", "اسم العميل", "الزبون", "العميل", "اسم المؤمن", "المؤمن له", "name"],
  phone: ["جوال", "الجوال", "موبايل", "الموبايل", "هاتف", "الهاتف", "تلفون", "رقم الجوال", "رقم الهاتف", "phone", "mobile"],
  phone2: ["جوال 2", "جوال ثاني", "هاتف 2", "هاتف اخر", "موبايل 2"],
  national_id: ["هويه", "الهويه", "رقم الهويه", "رقم هويه", "id"],
  area: ["المنطقه", "منطقه", "البلد", "المدينه", "السكن", "مكان السكن"],
  address: ["العنوان", "عنوان"],
  notes: ["ملاحظات", "ملاحظه", "notes", "رقم الصفحه", "الصفحه", "صفحه الدفتر", "تاريخ الدفعه", "تاريخ الدفع", "تواريخ الدفع"],
  plate: ["رقم السياره", "رقم المركبه", "لوحه", "رقم اللوحه", "السياره", "plate"],
  vehicle_make: ["نوع السياره", "الماركه", "الشركه المصنعه", "الصنع"],
  vehicle_model: ["موديل", "الموديل", "طراز"],
  vehicle_year: ["سنه الصنع", "سنه التصنيع"],
  insurance_type: ["نوع التامين", "نوع البوليصه", "التامين", "النوع"],
  company: ["الشركه", "شركه التامين", "شركه"],
  policy_number: ["رقم البوليصه", "البوليصه", "بوليصه", "رقم الوثيقه"],
  issued_on: ["تاريخ الاصدار", "الاصدار"],
  starts_on: ["يبدا", "تاريخ البدايه", "البدايه", "من تاريخ", "من"],
  expires_on: ["ينتهي", "تاريخ الانتهاء", "الانتهاء", "تاريخ النهايه", "لغايه", "الى", "حتى"],
  premium: ["المطلوب", "القسط", "المبلغ", "قيمه التامين", "السعر", "الاجمالي", "المجموع"],
  paid: ["المدفوع", "مدفوع", "الواصل", "دفع"],
  remaining: ["الباقي", "المتبقي", "باقي", "الرصيد", "الذمه"],
  currency: ["العمله", "عمله"],
  due_on: ["التاريخ للتامين", "تاريخ التامين", "تاريخ الذمه", "تاريخ الدين", "تاريخ القيد", "اخر دفعه", "تاريخ اخر دفعه"],
};

export function tidyHeader(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\s_\-.:()]+/g, " ")
    .trim();
}

/** A first guess at each column's field: exact names first, then a name inside the header.
 * The notes can take several columns; every other field takes one. */
export function suggestMapping(headers: string[]): ImportMapping {
  const mapping: ImportMapping = {};
  const taken = new Set<ImportField>();
  const tidy = headers.map(tidyHeader);
  for (const pass of ["exact", "contains"] as const) {
    headers.forEach((h, i) => {
      if (mapping[h]) return;
      for (const field of IMPORT_FIELDS) {
        if (taken.has(field) && field !== "notes") continue;
        const names = SYNONYMS[field].map(tidyHeader);
        const hit = pass === "exact" ? names.includes(tidy[i]) : names.some((n) => n.length >= 3 && tidy[i].includes(n));
        if (hit) {
          mapping[h] = field;
          taken.add(field);
          return;
        }
      }
    });
  }
  for (const h of headers) mapping[h] ??= "ignore";
  return mapping;
}

/** The columns of a file, as one string: a file with the same columns gets its saved mapping. */
export function headerFingerprint(headers: string[]): string {
  return headers.map((h) => h.trim()).join("|").slice(0, 4000);
}

/** Rows sent to the server per call (D-31). */
export const IMPORT_BATCH = 500;

/** Excel's own files: .xlsx, .xls, .csv, up to 50 MB (the bucket's limit). */
export const IMPORT_MAX_BYTES = 52_428_800;

export const ROW_STATUS_LABEL: Record<string, string> = {
  pending: "لسا ما انفحص",
  valid: "جاهز",
  error: "فيه خطأ",
  duplicate: "مكرر أو مشابه",
  conflict: "متعارض",
  excluded: "مستبعد",
  imported: "انستورد",
};

export const JOB_STATUS_LABEL: Record<string, string> = {
  uploading: "عم يرتفع",
  validating: "عم ينفحص",
  review: "بستنى المراجعة",
  committing: "عم ينستورد",
  done: "تم والمطابقة سليمة",
  failed: "فيه فرق بالمطابقة",
};
