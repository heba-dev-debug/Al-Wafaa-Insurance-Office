import Link from "next/link";
import {
  Archive,
  ArrowLeft,
  BellRing,
  ChartColumn,
  CircleCheck,
  FileText,
  ShieldCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/Logo";

// Public home page (D-45). Layout from the office's Lovable mock, colors from design/base.css.
// The numbers and names in the preview are made up (D-32).

const STAFF_LOGIN = "/login";
// The portal opens from a private link or a WhatsApp code (D-27, 9.4); until then it points at /login.
const CUSTOMER_LOGIN = "/login";

const NAV = [
  { href: "#top", label: "الرئيسية" },
  { href: "#features", label: "المميزات" },
  { href: "#how", label: "آلية العمل" },
];

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Users,
    title: "إدارة العملاء",
    text: "ملف واضح لكل عميل يشمل بياناته ومركباته وعقاراته ووثائقه.",
  },
  {
    icon: FileText,
    title: "البوالص والرخص",
    text: "متابعة أنواع التأمين والرخص وتواريخ الإصدار والانتهاء من مكان واحد.",
  },
  {
    icon: Wallet,
    title: "الذمم والدفعات",
    text: "تنظيم المستحقات والمدفوعات وربط السجلات بأرقام الدفاتر والصفحات والسندات.",
  },
  {
    icon: BellRing,
    title: "تنبيهات التجديد",
    text: "متابعة الوثائق التي اقترب موعد انتهائها والاستعداد للتجديد في الوقت المناسب.",
  },
  {
    icon: ChartColumn,
    title: "التقارير وكشوف الحساب",
    text: "الوصول إلى ملخصات مالية وتقارير تساعد في متابعة أعمال المكتب.",
  },
  {
    icon: Archive,
    title: "أرشيف منظم",
    text: "حفظ السجلات والرجوع إلى المعلومات بسهولة بدل البحث بين الملفات الورقية.",
  },
];

const STEPS = [
  { title: "سجّل بيانات العميل", text: "أدخل بيانات العميل ومركباته وعقاراته مرة واحدة." },
  { title: "نظّم وثائقه ومستحقاته", text: "اربط البوالص والرخص والدفعات بملف العميل." },
  { title: "تابع التجديدات والتقارير", text: "راجع التنبيهات وكشوف الحساب يوميًا." },
];

const buttonBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-2";

export function LandingView() {
  return (
    <div className="min-h-screen">
      <Header />
      <Hero />
      <Features />
      <HowItWorks />
      <CallToAction />
      <Footer />
    </div>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ground/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-5">
        <Logo />
        <nav className="hidden items-center gap-7 text-sm text-muted md:flex">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="transition-colors hover:text-ink">
              {item.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-4">
          <Link href={CUSTOMER_LOGIN} className="hidden text-sm text-muted hover:text-ink sm:inline">
            دخول العملاء
          </Link>
          <Link
            href={STAFF_LOGIN}
            className={`${buttonBase} h-control-sm bg-ink px-3.5 text-sm text-on-ink shadow-soft hover:bg-ink-2`}
          >
            دخول الموظفين
          </Link>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section id="top" className="relative overflow-hidden">
      <div className="grid-lines pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 py-16 sm:px-5 lg:grid-cols-[1fr_1.1fr] lg:py-24">
        <div>
          <span className="inline-flex items-center gap-2 rounded-pill border border-line bg-card px-3 py-1 text-xs text-gold-text">
            <span className="size-1.5 rounded-pill bg-gold" />
            إدارة التأمين — بطريقة أكثر تنظيمًا
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-[1.25] tracking-tight text-ink md:text-[3.25rem]">
            كل أعمال التأمين
            <br />
            <span className="text-gold-text">في مكان واحد.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg leading-8 text-muted">
            نظام متكامل لإدارة العملاء، البوالص، المستحقات، ومواعيد التجديد، بتنظيم أوضح ومتابعة أسهل
            لكل تفاصيل المكتب.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link
              href={STAFF_LOGIN}
              className={`${buttonBase} h-control bg-ink px-6 text-md text-on-ink shadow-soft hover:bg-ink-2`}
            >
              دخول الموظفين
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>
            <a
              href="#features"
              className={`${buttonBase} h-control border border-field-border bg-card px-6 text-md text-ink hover:bg-table-head`}
            >
              استكشف النظام
            </a>
          </div>
        </div>
        <DashboardPreview />
      </div>
    </section>
  );
}

const PREVIEW_NAV = ["لوحة التحكم", "العملاء", "البوالص", "الذمم", "التنبيهات", "التقارير"];

const PREVIEW_KPIS = [
  { value: "1,248", label: "عدد العملاء" },
  { value: "864", label: "البوالص السارية" },
  { value: "12", label: "قاربت على الانتهاء" },
  { value: "₪18,450", label: "المستحقات" },
];

const PREVIEW_RENEWALS = [
  { name: "أحمد سليم (مثال)", kind: "تأمين مركبة", status: "قرب موعد الانتهاء", tone: "bg-warn-bg text-warn" },
  { name: "رنا خليل (مثال)", kind: "رخصة مركبة", status: "مستحق للتجديد", tone: "bg-info-bg text-info" },
  { name: "محمود عودة (مثال)", kind: "تأمين عقار", status: "متأخر", tone: "bg-danger-bg text-danger" },
];

function DashboardPreview() {
  return (
    <div className="relative" aria-label="معاينة لوحة التحكم ببيانات تجريبية">
      <div className="overflow-hidden rounded-card border border-line bg-card shadow-float">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <div className="flex gap-1.5">
            <span className="size-2.5 rounded-pill bg-line" />
            <span className="size-2.5 rounded-pill bg-line" />
            <span className="size-2.5 rounded-pill bg-line" />
          </div>
          <span className="text-[11px] text-muted">لوحة التحكم — بيانات تجريبية</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr]">
          <aside className="hidden bg-ink p-3 sm:block">
            {PREVIEW_NAV.map((item, i) => (
              <div
                key={item}
                className={`mb-1 rounded-small px-2.5 py-1.5 text-[11px] ${
                  i === 0 ? "bg-ink-3 font-semibold text-on-ink" : "text-nav-text"
                }`}
              >
                {item}
              </div>
            ))}
          </aside>
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-2.5">
              {PREVIEW_KPIS.map((kpi) => (
                <div key={kpi.label} className="rounded-control border border-line p-3">
                  <div className="num text-end text-base font-bold text-ink">{kpi.value}</div>
                  <div className="text-[11px] text-muted">{kpi.label}</div>
                </div>
              ))}
            </div>
            <div className="rounded-control border border-line">
              <div className="border-b border-line px-3 py-2 text-xs font-semibold text-ink">
                التجديدات القادمة
              </div>
              {PREVIEW_RENEWALS.map((row) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between border-b border-line-2 px-3 py-2 last:border-0"
                >
                  <div>
                    <div className="text-xs font-medium">{row.name}</div>
                    <div className="text-[11px] text-muted">{row.kind}</div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-pill px-2 py-0.5 text-[10px] font-medium ${row.tone}`}
                  >
                    <span className="size-1.5 rounded-pill bg-current" />
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="absolute -bottom-16 -start-4 hidden w-60 rounded-card border border-line bg-card p-4 shadow-float sm:block">
        <div className="flex items-center gap-2 text-xs font-semibold text-warn">
          <BellRing className="size-4" aria-hidden="true" />
          تذكير بانتهاء وثيقة
        </div>
        <p className="mt-2 text-sm font-medium">تأمين مركبة — أحمد سليم</p>
        <p className="text-xs text-muted">ينتهي خلال 5 أيام</p>
      </div>
      <div className="absolute -top-6 -end-3 hidden rounded-card bg-ink px-4 py-3 shadow-float sm:block">
        <p className="text-[11px] text-on-ink-muted">مقبوضات هذا الشهر</p>
        <p className="num text-end text-lg font-bold text-gold">₪33,200</p>
      </div>
      <div className="absolute end-10 -bottom-4 hidden shadow-soft items-center gap-1.5 rounded-pill bg-ok-bg px-3 py-1 text-xs font-medium text-ok lg:flex">
        <CircleCheck className="size-4" aria-hidden="true" />
        بوليصة سارية
      </div>
    </div>
  );
}

function SectionHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <>
      <p className="text-sm font-medium text-gold-text">{eyebrow}</p>
      <h2 className="mt-2 max-w-lg text-3xl font-bold text-ink">{title}</h2>
    </>
  );
}

function Features() {
  return (
    <section id="features" className="scroll-mt-16 border-t border-line bg-card/60 py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-5">
        <SectionHeading eyebrow="المميزات" title="كل ما يحتاجه مكتبك، بتنظيم واحد" />
        <div className="mt-12 grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="bg-card p-7 transition-colors hover:bg-table-head">
              <div className="flex size-9 items-center justify-center rounded-small bg-info-bg text-ink-3">
                <Icon className="size-4" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-semibold text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-7 text-muted">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-16 py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-5">
        <SectionHeading eyebrow="آلية العمل" title="ثلاث خطوات بسيطة" />
        <ol className="mt-12 grid gap-8 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="relative flex gap-4 md:flex-col">
              <span className="num flex size-11 shrink-0 items-center justify-center rounded-pill border border-gold/40 bg-ink font-bold text-gold">
                {i + 1}
              </span>
              {i < STEPS.length - 1 && (
                <span className="absolute top-5 hidden h-px w-[calc(100%-3.5rem)] bg-line md:start-14 md:block" />
              )}
              <div>
                <h3 className="font-semibold text-ink">{step.title}</h3>
                <p className="mt-1 text-sm text-muted">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className="px-4 pb-20 sm:px-5">
      <div className="mx-auto max-w-6xl rounded-[24px] bg-ink px-6 py-14 text-center text-on-ink sm:px-8">
        <ShieldCheck className="mx-auto mb-4 size-8 text-gold" aria-hidden="true" />
        <h2 className="text-3xl font-bold">ابدأ بتنظيم أعمال مكتبك اليوم.</h2>
        <p className="mt-3 text-on-ink-muted">كل التفاصيل المهمة، واضحة أمامك وفي مكان واحد.</p>
        <Link
          href={STAFF_LOGIN}
          className={`${buttonBase} mt-8 h-control bg-gold px-6 text-md text-ink hover:bg-gold/90`}
        >
          دخول الموظفين
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-5 md:flex-row md:items-center md:justify-between">
        <Logo />
        <nav className="flex flex-wrap gap-6 text-sm text-muted">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="hover:text-ink">
              {item.label}
            </a>
          ))}
          <Link href={STAFF_LOGIN} className="hover:text-ink">
            دخول الموظفين
          </Link>
          <Link href={CUSTOMER_LOGIN} className="hover:text-ink">
            دخول العملاء
          </Link>
        </nav>
        <p className="text-xs text-muted">
          © <span className="num">2026</span> الوفاء للتأمين. جميع الحقوق محفوظة.
        </p>
      </div>
    </footer>
  );
}
