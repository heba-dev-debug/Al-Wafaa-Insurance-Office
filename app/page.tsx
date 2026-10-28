// Temporary page (task 0.4). Replaced once the real screens exist.
export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <div className="w-full max-w-md rounded-card border border-line bg-card p-8 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-control bg-ink text-xl font-bold text-gold">
          و
        </div>
        <h1 className="text-xl font-bold text-ink">مكتب الوفاء للتأمين</h1>
        <p className="mt-2 text-muted">النظام قيد البناء.</p>
        <p className="mt-6 inline-flex rounded-pill bg-ok-bg px-3 py-1 text-xs font-medium text-ok">
          الإعداد جاهز
        </p>
        <p className="mt-4 text-sm text-muted">
          <span className="num">Next.js 16</span> · <span className="num">Tailwind v4</span>
        </p>
      </div>
    </main>
  );
}
