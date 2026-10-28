"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/Button";
import { ConfirmInline } from "@/components/ConfirmInline";
import { UndoToast } from "@/components/UndoToast";

// The client-side parts of /dev/ui: pending buttons, undo and inline confirm.
export function InteractiveDemo() {
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [log, setLog] = useState("—");

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          icon={<Plus className="size-4" aria-hidden="true" />}
          pending={saving}
          pendingLabel="جاري الحفظ…"
          onClick={async () => {
            setSaving(true);
            await wait(1500);
            setSaving(false);
            setLog("انحفظ");
          }}
        >
          احفظ (ثانية ونص)
        </Button>
        <Button
          onClick={() => {
            setLog("علّمت الحالة كمحلولة");
            setToast("علّمت الحالة كمحلولة");
          }}
        >
          إجراء صغير مع «تراجع»
        </Button>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <ConfirmInline
          label="إلغاء البوليصة"
          confirmLabel="أكّد الإلغاء"
          warning="البوليصة بتصير ملغاة، والذمة اللي عليها بتنعكس. هالإشي بينسجّل باسمك."
          requireReason
          reasonLabel="سبب الإلغاء"
          onConfirm={async (reason) => {
            await wait(800);
            setLog(`انلغت. السبب: ${reason}`);
          }}
        />
        <ConfirmInline
          label="أرشفة (بترجع خطأ)"
          confirmLabel="أرشف"
          warning="بتختفي من القوائم، وبتضل محفوظة بالأرشيف."
          variant="secondary"
          onConfirm={async () => {
            await wait(600);
            return { ok: false, message: "حدا عدّل هاد السجل هلأ. حمّل الصفحة من جديد." };
          }}
        />
      </div>

      <p className="text-sm text-muted" aria-live="polite">
        آخر إجراء: <span className="text-text">{log}</span>
      </p>

      {toast && (
        <UndoToast
          message={toast}
          onUndo={() => {
            setLog("تراجعت");
            setToast(null);
          }}
          onDone={() => setToast(null)}
        />
      )}
    </div>
  );
}
