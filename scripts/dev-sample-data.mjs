// npm run dev:sample — made-up customers for the shared development project (1.14, D-32, D-35).
// 50,000 customers by default, with phones, vehicles and properties, so the screens and search
// are tried at the office's real size. Every name and number is invented; every customer is
// tagged in notes with SAMPLE_TAG so it can be told apart and removed before real data (11.3).
//
//   npm run dev:sample                 50,000 customers
//   npm run dev:sample -- --count=2000 fewer, for a quick try
//
// It refuses to run if the project holds any customer that isn't sample data.
// Settings come from .env.local (NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY).

import { createClient } from "@supabase/supabase-js";

export const SAMPLE_TAG = "بيانات تجريبية (dev:sample)";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing from .env.local.");
  process.exit(1);
}
const countArg = process.argv.find((a) => a.startsWith("--count="));
const COUNT = countArg ? Number(countArg.split("=")[1]) : 50_000;
if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 200_000) {
  console.error("--count must be a whole number from 1 to 200000.");
  process.exit(1);
}
const BATCH = 1000;

const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

// Same numbers every run (a small seeded generator), so two people get the same sample.
let seed = 20261103;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (list) => list[Math.floor(rand() * list.length)];
const chance = (p) => rand() < p;

const FIRST_M = ["محمد", "أحمد", "محمود", "خالد", "يوسف", "عمر", "إبراهيم", "سامي", "رامي", "فادي", "باسل", "نضال", "عماد", "طارق", "وسيم", "مازن", "هاني", "جهاد", "زياد", "أنس", "حسام", "علاء", "معاذ", "قيس"];
const FIRST_F = ["ليلى", "رنا", "سهى", "هدى", "نور", "ريم", "دانة", "سمر", "هبة", "لينا", "مها", "رهف", "آية", "سلمى", "منى", "عبير", "ديما", "جنى", "رزان", "تالا"];
const FATHERS = ["محمد", "أحمد", "عبد الله", "إبراهيم", "حسن", "علي", "سليم", "يوسف", "جمال", "ماهر", "ناصر", "فؤاد", "رشيد", "كمال"];
const FAMILIES = ["عودة", "خليل", "حمدان", "منصور", "درويش", "الأحمد", "ناصر", "قاسم", "زيدان", "سعيد", "عيسى", "الشريف", "عوض", "النجار", "البرغوثي", "الخطيب", "صالح", "شاهين", "عبد الرحمن", "يعقوب", "حماد", "دويكات", "العلي", "جرار", "سمارة", "عمرو", "الكرمي", "طه"];
const COMPANIES = ["شركة النور للمقاولات", "مخابز الأمل", "معرض الشروق للسيارات", "صيدلية الحياة", "مؤسسة الرواد للتجارة", "مطعم الزيتونة", "شركة الأفق للنقل"];
const AREAS = ["رام الله، البالوع", "رام الله، الطيرة", "البيرة، أم الشرايط", "البيرة، البلدة القديمة", "نابلس، رفيديا", "نابلس، المخفية", "الخليل، عين سارة", "بيت لحم، باب الزقاق", "جنين، الحي الشرقي", "طولكرم، شويكة", "قلقيلية، النقار", "أريحا، المدينة", "سلفيت", "طوباس", "بيرزيت", "عين عريك"];
const MAKES = [["Kia", ["Picanto", "Rio", "Sportage", "Cerato"]], ["Hyundai", ["i10", "i20", "Accent", "Tucson"]], ["Toyota", ["Corolla", "Yaris", "Hilux"]], ["Skoda", ["Octavia", "Fabia", "Superb"]], ["Volkswagen", ["Golf", "Passat", "Caddy"]], ["Mercedes", ["C200", "Vito", "Sprinter"]], ["Peugeot", ["208", "301", "Partner"]]];
const PROPERTY_KINDS = ["house", "apartment", "shop", "building", "land", "warehouse"];
const REFERRALS = [
  { name: "إعلان فيسبوك", kind: "ad" },
  { name: "لافتة المكتب", kind: "ad" },
  { name: "أبو سامي (وسيط)", kind: "person" },
  { name: "معرض الشروق", kind: "person" },
  { name: "غيره", kind: "other" },
];

function phone() {
  const prefix = pick(["59", "59", "59", "56", "56", "52", "54"]);
  const country = prefix === "52" || prefix === "54" ? "972" : "970";
  return `+${country}${prefix}${String(Math.floor(rand() * 10_000_000)).padStart(7, "0")}`;
}

function personName() {
  if (chance(0.06)) return pick(COMPANIES) + (chance(0.5) ? "" : ` ${pick(["فرع", "-"])} ${pick(AREAS).split("،")[0]}`);
  const female = chance(0.4);
  return `${pick(female ? FIRST_F : FIRST_M)} ${pick(FATHERS)} ${pick(FAMILIES)}`;
}

// Plates from a counter, so they never repeat: 7 digits as «X-XXXX-XX».
let plateCounter = 1_000_000 + Math.floor(rand() * 1_000_000);
function plate() {
  plateCounter += 1 + Math.floor(rand() * 37);
  const d = String(plateCounter % 10_000_000).padStart(7, "0");
  return `${d[0]}-${d.slice(1, 5)}-${d.slice(5)}`;
}

async function insert(table, rows, select = "id") {
  const out = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    const { data, error } = await db.from(table).insert(rows.slice(i, i + BATCH)).select(select);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
  }
  return out;
}

async function main() {
  // Guard: never next to real customers (D-32).
  const all = await db.from("customers").select("id", { count: "exact", head: true });
  const sample = await db.from("customers").select("id", { count: "exact", head: true }).eq("notes", SAMPLE_TAG);
  if (all.error || sample.error) throw new Error((all.error ?? sample.error).message);
  const real = all.count - sample.count;
  if (real > 0) {
    console.error(`Stopped: the project has ${real} customers that aren't sample data. Sample data never goes next to real data (D-32).`);
    process.exit(1);
  }

  console.log(`Adding ${COUNT.toLocaleString("en-US")} made-up customers…`);

  const { data: existingSources } = await db.from("referral_sources").select("id, name").is("archived_at", null);
  const known = new Set((existingSources ?? []).map((s) => s.name));
  const newSources = REFERRALS.filter((r) => !known.has(r.name));
  if (newSources.length) await insert("referral_sources", newSources);
  const { data: sources } = await db.from("referral_sources").select("id").is("archived_at", null);
  const sourceIds = sources.map((s) => s.id);

  const started = Date.now();
  let made = 0;
  for (let from = 0; from < COUNT; from += 5000) {
    const n = Math.min(5000, COUNT - from);
    const customers = await insert(
      "customers",
      Array.from({ length: n }, () => ({
        full_name: personName(),
        area: chance(0.85) ? pick(AREAS) : null,
        referral_source_id: chance(0.6) ? pick(sourceIds) : null,
        whatsapp_consent: chance(0.8),
        notes: SAMPLE_TAG,
      })),
    );

    const phones = [];
    const vehicles = [];
    const properties = [];
    for (const c of customers) {
      phones.push({ customer_id: c.id, phone: phone(), label: null, is_primary: true, on_whatsapp: chance(0.9) ? true : null });
      // Every row names every column: a bulk insert sends null, not the default, for a missing one.
      if (chance(0.25)) {
        phones.push({ customer_id: c.id, phone: phone(), label: pick(["البيت", "الشغل", "الزوج", "الزوجة", "الابن"]), is_primary: false, on_whatsapp: null });
      }
      const cars = chance(0.55) ? (chance(0.15) ? 2 : 1) : 0;
      for (let k = 0; k < cars; k += 1) {
        const [make, models] = pick(MAKES);
        vehicles.push({ customer_id: c.id, plate: plate(), make, model: pick(models), year: 2005 + Math.floor(rand() * 21) });
      }
      if (chance(0.12)) {
        properties.push({ customer_id: c.id, kind: pick(PROPERTY_KINDS), area: pick(AREAS), description: chance(0.3) ? "طابق أرضي" : null });
      }
    }
    // Two phones made up at random can land on the same number for one customer: keep the first.
    const seen = new Set();
    const uniquePhones = phones.filter((p) => !seen.has(`${p.customer_id}${p.phone}`) && seen.add(`${p.customer_id}${p.phone}`));

    await insert("customer_phones", uniquePhones);
    if (vehicles.length) await insert("vehicles", vehicles);
    if (properties.length) await insert("properties", properties);

    made += n;
    const secs = Math.round((Date.now() - started) / 1000);
    console.log(`  ${made.toLocaleString("en-US")} / ${COUNT.toLocaleString("en-US")} customers (${secs}s)`);
  }
  console.log("Done. Identity numbers are left out: they are set through set_identity() by signed-in staff (D-28).");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
