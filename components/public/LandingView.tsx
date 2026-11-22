import Link from "next/link";
import {
  Archive,
  ArrowLeft,
  BellRing,
  ChartColumn,
  CircleCheck,
  FileText,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Logo } from "@/components/Logo";

// Public home page (D-45). Layout from the office's Lovable mock, in the white and gold look.
// The numbers and names in the hero cards are made up (D-32).

const STAFF_LOGIN = "/login";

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
            <a key={item.href} href={item.href} className="transition-colors hover:text-heading">
              {item.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-4">
          <Link
            href={STAFF_LOGIN}
            className={`${buttonBase} h-control-sm bg-brand px-3.5 text-sm text-on-brand shadow-soft hover:bg-brand-hover`}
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
          <h1 className="mt-6 text-4xl font-bold leading-[1.25] tracking-tight text-heading md:text-[3.25rem]">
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
              className={`${buttonBase} h-control bg-brand px-6 text-md text-on-brand shadow-soft hover:bg-brand-hover`}
            >
              دخول الموظفين
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>
            <a
              href="#features"
              className={`${buttonBase} h-control border border-field-border bg-card px-6 text-md text-heading hover:bg-table-head`}
            >
              استكشف النظام
            </a>
          </div>
        </div>
        <CardCollage />
      </div>
    </section>
  );
}

// The hero picture (21/11/2026): what the system does, as cards scattered over each other at
// angles, and the office's mark large and faint behind them. Every name and number is made up (D-32).
const card = "absolute rounded-[18px] border border-line bg-card px-4 py-3 shadow-float";

function CardCollage() {
  return (
    <div className="relative mx-auto h-[440px] w-full max-w-[560px] sm:h-[500px]" aria-label="أمثلة من النظام ببيانات وهمية">
      {/* The mark, large and faint, behind everything */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.09]">
        <BrandMark size={340} className="max-w-[80%]" />
      </div>

      {/* Renewal reminder */}
      <div className={`${card} top-[4%] start-[2%] w-[230px] -rotate-[5deg]`}>
        <p className="flex items-center gap-1.5 text-xs font-medium text-warn">
          <BellRing className="size-4" aria-hidden="true" />
          تذكير بانتهاء وثيقة
        </p>
        <p className="mt-1.5 text-sm font-semibold text-heading">تأمين مركبة · أحمد سليم</p>
        <p className="text-xs text-muted">بتنتهي خلال 5 أيام</p>
      </div>

      {/* This month's receipts */}
      <div className={`${card} top-[0%] end-[0%] w-[210px] rotate-[4deg] border-gold/40`}>
        <p className="text-xs text-muted">مقبوضات هذا الشهر</p>
        <p className="num text-end text-[26px] font-semibold text-brand">₪33,200</p>
        <div className="mt-1.5 flex h-9 items-end gap-1.5" dir="ltr" aria-hidden="true">
          {[40, 55, 45, 70, 60, 92].map((h, i) => (
            <span key={i} className={`flex-1 rounded-[3px] ${i === 5 ? "bg-gold" : i > 2 ? "bg-gold/50" : "bg-gold-soft"}`} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>

      {/* WhatsApp message */}
      <div className={`${card} top-[30%] start-0 w-[200px] rotate-[3deg] sm:start-[14%] sm:w-[240px]`}>
        <p className="flex items-center gap-1.5 text-xs font-medium text-ok">
          <MessageCircle className="size-4" aria-hidden="true" />
          رسالة واتساب
        </p>
        <p className="mt-2 rounded-[12px] rounded-ss-[4px] bg-ok-bg px-3 py-2 text-xs leading-6 text-heading">
          مرحبا رنا، تأمين سيارتك بينتهي بعد 20 يوم.
        </p>
        <p className="mt-1 text-[11px] text-muted">انبعتت ✓✓</p>
      </div>

      {/* Today's calls */}
      <div className={`${card} top-[27%] end-0 w-[132px] -rotate-[6deg] border-gold/40 bg-gold-soft sm:end-[3%] sm:w-[150px]`}>
        <p className="flex items-center gap-1.5 text-xs font-medium text-gold-text">
          <Phone className="size-4" aria-hidden="true" />
          شغل اليوم
        </p>
        <p className="num text-[30px] font-semibold leading-tight text-heading">5</p>
        <p className="text-xs text-gold-text">عملاء بدهم اتصال</p>
      </div>

      {/* Payment recorded */}
      <div className={`${card} top-[56%] end-[12%] hidden w-[200px] rotate-[2deg] sm:block`}>
        <p className="flex items-center gap-1.5 text-xs font-medium text-ok">
          <CircleCheck className="size-4" aria-hidden="true" />
          دفعة انسجلت
        </p>
        <p className="num mt-1 text-end text-lg font-semibold text-heading">₪1,500</p>
        <p className="text-xs text-muted">سند 1230 · دفتر 1، صفحة 5</p>
      </div>

      {/* Renewed */}
      <div className={`${card} top-[60%] start-[0%] flex w-[220px] items-center gap-3 -rotate-[3deg]`}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-gold-soft text-brand">
          <RefreshCw className="size-[18px]" aria-hidden="true" />
        </span>
        <span>
          <span className="block text-sm font-semibold text-heading">انجدّدت بوليصة</span>
          <span className="block text-xs text-muted">يوسف قاسم · لحد 2027</span>
        </span>
      </div>

      {/* Backup */}
      <div className={`${card} bottom-[2%] start-[30%] flex w-[230px] items-center gap-3 rotate-[5deg]`}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-gold-soft text-brand">
          <ShieldCheck className="size-[18px]" aria-hidden="true" />
        </span>
        <span>
          <span className="block text-sm font-semibold text-heading">نسخة احتياطية</span>
          <span className="block text-xs text-muted">كل يوم، مشفّرة، ومجرّبة</span>
        </span>
      </div>

      {/* Policy in force */}
      <div className="absolute top-[84%] end-[4%] hidden -rotate-[4deg] items-center gap-1.5 rounded-pill bg-ok-bg px-3 py-1 text-xs font-medium text-ok shadow-soft sm:flex">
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
      <h2 className="mt-2 max-w-lg text-3xl font-bold text-heading">{title}</h2>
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
              <div className="flex size-9 items-center justify-center rounded-small bg-info-bg text-heading-2">
                <Icon className="size-4" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-semibold text-heading">{title}</h3>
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
                <h3 className="font-semibold text-heading">{step.title}</h3>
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
      <div className="mx-auto max-w-6xl rounded-[24px] border border-gold/30 bg-gold-soft px-6 py-14 text-center text-on-ink sm:px-8">
        <BrandMark size={48} className="mx-auto mb-4" />
        <h2 className="text-3xl font-bold">ابدأ بتنظيم أعمال مكتبك اليوم.</h2>
        <p className="mt-3 text-on-ink-muted">كل التفاصيل المهمة، واضحة أمامك وفي مكان واحد.</p>
        <Link
          href={STAFF_LOGIN}
          className={`${buttonBase} mt-8 h-control bg-brand px-6 text-md text-on-brand hover:bg-brand-hover`}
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
            <a key={item.href} href={item.href} className="hover:text-heading">
              {item.label}
            </a>
          ))}
          <Link href={STAFF_LOGIN} className="hover:text-heading">
            دخول الموظفين
          </Link>
        </nav>
        <p className="text-xs text-muted">
          © <span className="num">2026</span> الوفاء للتأمين. جميع الحقوق محفوظة.
        </p>
      </div>
    </footer>
  );
}
