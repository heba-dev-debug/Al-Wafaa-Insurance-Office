import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import * as archiveActions from "@/lib/actions/archive";
import * as assetActions from "@/lib/actions/assets";
import * as authActions from "@/lib/actions/auth";
import * as confirmActions from "@/lib/actions/confirm";
import * as customerActions from "@/lib/actions/customers";
import * as exportActions from "@/lib/actions/export";
import * as financeActions from "@/lib/actions/finance";
import * as followupActions from "@/lib/actions/followup";
import * as importActions from "@/lib/actions/import";
import * as licenseActions from "@/lib/actions/licenses";
import * as policyActions from "@/lib/actions/policies";
import * as portalActions from "@/lib/actions/portal";
import * as reportActions from "@/lib/actions/reports";
import * as searchActions from "@/lib/actions/search";
import * as settingsActions from "@/lib/actions/settings";
import * as staffActions from "@/lib/actions/staff";
import { getLedgers } from "@/lib/queries/archive";
import { getAuditLog } from "@/lib/queries/audit";
import { getCustomers, getReferralSources } from "@/lib/queries/customers";
import { getExpiring, getExpiringStats } from "@/lib/queries/expiring";
import { getCashbox, getFinanceStats, getReceiptLedgers } from "@/lib/queries/finance";
import { getFollowUpStats, getFollowUps } from "@/lib/queries/followup";
import { getImportJobs } from "@/lib/queries/import";
import { getLicenseStats, getLicenses } from "@/lib/queries/licenses";
import { getMessageStats, getMessages } from "@/lib/queries/messages";
import { getOverviewStats } from "@/lib/queries/overview";
import { getPolicies, getPolicyLookups, getPolicyStateCounts } from "@/lib/queries/policies";
import { runReport } from "@/lib/queries/reports";
import { searchPayments, searchPolicies } from "@/lib/queries/search";
import { getViewer } from "@/lib/queries/session";
import { getReminderSettings, getSettingsList } from "@/lib/queries/settings";
import { getRolePermissions, getStaffMembers } from "@/lib/queries/staff";
import { REPORTS } from "@/lib/reports";

// 1.16 The contract check, and the volume check (10.4): every read in lib/queries runs here as
// the signed-in person, with how long it took. Over 2 seconds is red (PLAN.md: lists, search and
// reports open in under two seconds on twice the office's data). Under it, the server actions
// each module exports. Not in production.

const LIMIT_MS = 2000;

type Probe = { module: string; name: string; run: () => Promise<unknown> };

const PROBES: Probe[] = [
  { module: "customers", name: "getCustomers()", run: () => getCustomers({}) },
  { module: "customers", name: "getCustomers({ q: 'محمد' })", run: () => getCustomers({ q: "محمد" }) },
  { module: "customers", name: "getCustomers({ q: '0599' })", run: () => getCustomers({ q: "0599" }) },
  { module: "customers", name: "getReferralSources()", run: () => getReferralSources() },
  { module: "policies", name: "getPolicies()", run: () => getPolicies({}) },
  { module: "policies", name: "getPolicyStateCounts()", run: () => getPolicyStateCounts() },
  { module: "policies", name: "getPolicyLookups()", run: () => getPolicyLookups() },
  { module: "licenses", name: "getLicenses(vehicle)", run: () => getLicenses({ kind: "vehicle" }) },
  { module: "licenses", name: "getLicenseStats(personal)", run: () => getLicenseStats("personal") },
  { module: "finance", name: "getFinanceStats()", run: () => getFinanceStats() },
  { module: "finance", name: "getCashbox()", run: () => getCashbox() },
  { module: "finance", name: "getReceiptLedgers()", run: () => getReceiptLedgers() },
  { module: "archive", name: "getLedgers()", run: () => getLedgers() },
  { module: "audit", name: "getAuditLog()", run: () => getAuditLog({}) },
  { module: "audit", name: "getAuditLog({ category: 'finance' })", run: () => getAuditLog({ category: "finance" }) },
  { module: "followup", name: "getFollowUps()", run: () => getFollowUps({}) },
  { module: "followup", name: "getFollowUpStats()", run: () => getFollowUpStats() },
  { module: "expiring", name: "getExpiring(soon, 30)", run: () => getExpiring({ filter: "soon", days: 30 }) },
  { module: "expiring", name: "getExpiringStats(30)", run: () => getExpiringStats(30) },
  { module: "messages", name: "getMessages()", run: () => getMessages({}) },
  { module: "messages", name: "getMessageStats()", run: () => getMessageStats() },
  { module: "overview", name: "getOverviewStats()", run: () => getOverviewStats() },
  { module: "search", name: "searchPolicies({})", run: () => searchPolicies({}, 1) },
  { module: "search", name: "searchPayments({})", run: () => searchPayments({}, 1) },
  { module: "import", name: "getImportJobs()", run: () => getImportJobs() },
  { module: "settings", name: "getSettingsList(types)", run: () => getSettingsList("types") },
  { module: "settings", name: "getReminderSettings()", run: () => getReminderSettings() },
  { module: "staff", name: "getStaffMembers()", run: () => getStaffMembers() },
  { module: "staff", name: "getRolePermissions()", run: () => getRolePermissions() },
  ...REPORTS.map((r) => ({ module: "reports", name: `runReport(${r.key})`, run: () => runReport(r, {}) })),
];

const ACTIONS: Record<string, object> = {
  archive: archiveActions,
  assets: assetActions,
  auth: authActions,
  confirm: confirmActions,
  customers: customerActions,
  export: exportActions,
  finance: financeActions,
  followup: followupActions,
  import: importActions,
  licenses: licenseActions,
  policies: policyActions,
  portal: portalActions,
  reports: reportActions,
  search: searchActions,
  settings: settingsActions,
  staff: staffActions,
};

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 md:px-10">
      <div>
        <p className="text-[13.5px] text-muted">للفريق بس، مش بالإنتاج</p>
        <h1 className="mt-1 text-xl font-semibold text-heading">فحص العقد والسرعة</h1>
        <p className="mt-1 text-muted">
          كل دالة قراءة بـ <code>lib/queries</code> بتشتغل هون بصلاحياتك، ومعها الوقت. الأحمر أبطأ من ثانيتين أو فيه خطأ.
        </p>
      </div>
      <Suspense fallback={<p aria-busy="true">عم نجرّب كل الدوال…</p>}>
        <Results />
      </Suspense>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-heading">الـ actions بكل قسم</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {Object.entries(ACTIONS).map(([module, mod]) => (
            <li key={module} className="rounded-card border border-line bg-card px-4 py-3">
              <div className="font-semibold">{module}</div>
              <div className="num text-sm text-muted" dir="ltr">
                {Object.keys(mod)
                  .filter((k) => typeof (mod as Record<string, unknown>)[k] === "function")
                  .join(", ")}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

type Result = { probe: Probe; ms: number; ok: boolean; note: string };

function summary(value: unknown): string {
  if (Array.isArray(value)) return `${value.length} سطر`;
  if (value && typeof value === "object") {
    const v = value as { rows?: unknown[]; total?: number };
    if (Array.isArray(v.rows)) return `${v.rows.length} سطر من ${v.total ?? "?"}`;
    return "جاهز";
  }
  return String(value);
}

async function Results() {
  await connection();
  const viewer = await getViewer();
  if (viewer.kind !== "staff") return <p className="text-danger">ادخلي بحساب موظف أول، وبعدين ارجعي لهاي الصفحة.</p>;
  const results = await runAll();
  const slow = results.filter((r) => r.ok && r.ms > LIMIT_MS).length;
  const failed = results.filter((r) => !r.ok).length;
  return <ResultsTable name={viewer.name} results={results} slow={slow} failed={failed} />;
}

// One after the other, so each time is the function's own.
async function runAll(): Promise<Result[]> {
  const results: Result[] = [];
  for (const probe of PROBES) {
    const started = performance.now();
    try {
      const value = await probe.run();
      results.push({ probe, ms: performance.now() - started, ok: true, note: summary(value) });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const note = message.includes("NEXT_REDIRECT") ? "ما عندك الصلاحية (تحويل)" : message.slice(0, 160);
      results.push({ probe, ms: performance.now() - started, ok: false, note });
    }
  }
  return results;
}

function ResultsTable({ name, results, slow, failed }: { name: string; results: Result[]; slow: number; failed: number }) {
  return (
    <section className="flex flex-col gap-3">
      <p>
        <b>{name}</b> · {results.length} دالة · <span className={failed ? "text-danger" : "text-ok"}>{failed} خطأ</span> ·{" "}
        <span className={slow ? "text-danger" : "text-ok"}>{slow} أبطأ من ثانيتين</span>
      </p>
      <div className="overflow-x-auto rounded-card border border-line bg-card">
        <table className="w-full text-sm">
          <thead className="text-muted">
            <tr>
              <th className="px-3 py-2 text-start">القسم</th>
              <th className="px-3 py-2 text-start">الدالة</th>
              <th className="px-3 py-2 text-start">الوقت</th>
              <th className="px-3 py-2 text-start">النتيجة</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const bad = !r.ok || r.ms > LIMIT_MS;
              return (
                <tr key={r.probe.name} className={`border-t border-line ${bad ? "bg-danger-bg text-danger" : ""}`}>
                  <td className="px-3 py-2">{r.probe.module}</td>
                  <td className="px-3 py-2" dir="ltr">
                    <code>{r.probe.name}</code>
                  </td>
                  <td className="num px-3 py-2">{Math.round(r.ms)} ms</td>
                  <td className="px-3 py-2">{r.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
