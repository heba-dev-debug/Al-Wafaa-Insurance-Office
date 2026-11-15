"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Send } from "lucide-react";
import { Button } from "@/components/Button";
import { ConfirmInline } from "@/components/ConfirmInline";
import { Note } from "@/components/Note";
import { InviteCard } from "@/components/staff/staff/StaffForm";
import { resendInvite, sendPasswordReset, setStaffActive } from "@/lib/actions/staff";
import type { StaffInvite, StaffMember } from "@/lib/queries/types";

// On a staff member's page (3.5, D-25): a new activation link, a new-password link for someone who
// forgot theirs, and switching the account off or back on, with the reason.

export function StaffActions({ member, isMe }: { member: StaffMember; isMe: boolean }) {
  const router = useRouter();
  const [invite, setInvite] = useState<StaffInvite | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {!member.activated && member.isActive && (
        <div className="space-y-3">
          <p className="text-base">
            {member.inviteExpiresAt ? "في رابط تفعيل لسا ما انفتح." : "الرابط انتهى وهالحساب لسا ما انفعّل."} رابط جديد بيوقّف القديم.
          </p>
          <Button
            pending={pending}
            icon={<Send className="size-4" aria-hidden="true" />}
            onClick={async () => {
              setPending(true);
              setError(null);
              const result = await resendInvite(member.id);
              setPending(false);
              if (!result.ok) setError(result.error.message);
              else {
                setInvite(result.data);
                router.refresh();
              }
            }}
          >
            رابط تفعيل جديد
          </Button>
          {invite && <InviteCard invite={invite} name={member.name} />}
        </div>
      )}

      {member.activated && member.isActive && !isMe && (
        <div className="space-y-3">
          <p className="text-base">نسي كلمة السر؟ ابعتيله رابط يختار فيه كلمة سر جديدة بنفسه. بيشتغل مرة وحدة لمدة 24 ساعة، وبيطلّعه من كل الأجهزة.</p>
          <Button
            pending={pending}
            icon={<KeyRound className="size-4" aria-hidden="true" />}
            onClick={async () => {
              setPending(true);
              setError(null);
              const result = await sendPasswordReset(member.id);
              setPending(false);
              if (!result.ok) setError(result.error.message);
              else setInvite(result.data);
            }}
          >
            رابط كلمة سر جديدة
          </Button>
          {invite && <InviteCard invite={invite} name={member.name} />}
        </div>
      )}

      {!isMe &&
        (member.isActive ? (
          <ConfirmInline
            label="إيقاف الحساب"
            confirmLabel="أوقفي الحساب"
            requireReason
            reasonLabel="سبب الإيقاف"
            warning="بيوقف فورًا وما بيقدر يفوت ولا يشوف إشي. كل شغله بيضل محفوظ باسمه، وبتقدري ترجّعيه بعدين."
            onConfirm={async (reason) => {
              const result = await setStaffActive(member.id, false, reason);
              if (!result.ok) return { ok: false, message: result.error.message };
              router.refresh();
              return { ok: true };
            }}
          />
        ) : (
          <ConfirmInline
            label="رجّعي الحساب"
            confirmLabel="رجّعي الحساب"
            variant="ok"
            requireReason
            reasonLabel="السبب"
            warning="بيرجع يفوت بنفس كلمة السر ونفس الصلاحيات."
            onConfirm={async (reason) => {
              const result = await setStaffActive(member.id, true, reason);
              if (!result.ok) return { ok: false, message: result.error.message };
              router.refresh();
              return { ok: true };
            }}
          />
        ))}

      {error && (
        <Note tone="danger" role="alert">
          {error}
        </Note>
      )}
    </div>
  );
}
