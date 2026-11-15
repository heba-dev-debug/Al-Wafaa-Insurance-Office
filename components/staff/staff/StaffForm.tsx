"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, MessageCircle } from "lucide-react";
import { Button, buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { CheckboxField, SelectField, TextField } from "@/components/Field";
import { FormActions, FormGrid, FormSection } from "@/components/FormSection";
import { Note } from "@/components/Note";
import { PhoneInput } from "@/components/PhoneInput";
import { RadioChips } from "@/components/RadioChips";
import { inviteStaff, updateStaff } from "@/lib/actions/staff";
import { formatDate } from "@/lib/format";
import { PERMISSIONS, PERMISSION_LABEL, ROLES, ROLE_LABEL } from "@/lib/permissions";
import type { Permission, StaffInput, StaffInvite, StaffMember, StaffRole } from "@/lib/queries/types";

// «إضافة موظف» and editing one (3.5, D-25). On top of the role: permissions added or taken away
// for this person only. After adding: the activation link, sent from the manager's WhatsApp.

/** The link to send, with a WhatsApp button (or copy, when there's no phone). */
export function InviteCard({ invite, name }: { invite: StaffInvite; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Note tone="secure" title={invite.kind === "reset" ? `رابط كلمة سر جديدة لـ ${name}` : `رابط تفعيل حساب ${name}`}>
      <p className="mb-3">بيشتغل مرة وحدة، لحد {formatDate(invite.expiresAt, "datetime")}. اللي بيفتحه بيختار كلمة السر بنفسه.</p>
      <div className="flex flex-wrap gap-2">
        {invite.whatsappUrl && (
          <a href={invite.whatsappUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("ok")}>
            <MessageCircle className="size-4" aria-hidden="true" />
            {invite.kind === "reset" ? "ابعت الرابط على واتساب" : "ابعت رابط التفعيل على واتساب"}
          </a>
        )}
        <Button
          icon={<Copy className="size-4" aria-hidden="true" />}
          onClick={async () => {
            await navigator.clipboard.writeText(invite.whatsappText);
            setCopied(true);
          }}
        >
          {copied ? "انتسخت ✓" : "انسخ الرسالة"}
        </Button>
      </div>
      {!invite.whatsappUrl && <p className="mt-2 text-sm">ما في رقم موبايل، فانسخ الرسالة وابعتها بإيدك.</p>}
    </Note>
  );
}

const ACCESS = [
  { value: "anywhere", label: "من أي مكان وأي جهاز" },
  { value: "office_only", label: "من المكتب بس" },
];

export function StaffForm({
  member,
  roles,
  canMakeOwner,
}: {
  member?: StaffMember;
  /** What each role gives, so the checkboxes show what's already in the role. */
  roles: Record<StaffRole, Permission[]>;
  canMakeOwner: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(member?.name ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [username, setUsername] = useState(member?.username ?? "");
  const [role, setRole] = useState<StaffRole>(member?.role ?? "office");
  const [extra, setExtra] = useState<Permission[]>(member?.extraPermissions ?? []);
  const [revoked, setRevoked] = useState<Permission[]>(member?.revokedPermissions ?? []);
  const [access, setAccess] = useState<StaffInput["access"]>(member?.access ?? "anywhere");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [invite, setInvite] = useState<StaffInvite | null>(null);
  const [saved, setSaved] = useState(false);

  const inRole = roles[role];
  const has = (p: Permission) => (inRole.includes(p) ? !revoked.includes(p) : extra.includes(p));
  const toggle = (p: Permission, on: boolean) => {
    setSaved(false);
    if (inRole.includes(p)) setRevoked((r) => (on ? r.filter((x) => x !== p) : [...r, p]));
    else setExtra((e) => (on ? [...e, p] : e.filter((x) => x !== p)));
  };
  const fieldError = (f: string) => (error?.field === f ? error.message : null);

  if (invite) {
    return (
      <Card className="space-y-4">
        <InviteCard invite={invite} name={name} />
        <FormActions>
          <Link href="/staff" className={buttonClass("secondary")}>
            رجوع للموظفين
          </Link>
          <Link href={`/staff/${invite.staffId}`} className={buttonClass("secondary")}>
            ملفه
          </Link>
        </FormActions>
      </Card>
    );
  }

  return (
    <Card>
      <form
        className="flex flex-col gap-[22px]"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          setError(null);
          // Only what differs from the role is saved as extra or removed.
          const input: StaffInput = {
            name,
            phone: phone || undefined,
            username,
            role,
            extraPermissions: extra.filter((p) => !inRole.includes(p)),
            revokedPermissions: revoked.filter((p) => inRole.includes(p)),
            access,
          };
          const result = member ? await updateStaff(member.id, input) : await inviteStaff(input);
          setPending(false);
          if (!result.ok) {
            setError({ message: result.error.message, field: result.error.field });
            return;
          }
          if (member) {
            setSaved(true);
            router.refresh();
          } else {
            setInvite(result.data as StaffInvite);
          }
        }}
      >
        <FormGrid>
          <TextField label="الاسم" required value={name} maxLength={100} error={fieldError("name")} onChange={(e) => setName(e.target.value)} />
          <PhoneInput
            label="رقم الموبايل"
            hint="عليه بيوصل رابط تفعيل الحساب على واتساب"
            value={phone}
            error={fieldError("phone")}
            onChange={setPhone}
          />
          <TextField
            label="اسم المستخدم"
            required
            dir="ltr"
            autoComplete="off"
            value={username}
            maxLength={32}
            hint="حروف إنجليزية وأرقام، زي samar"
            error={fieldError("username")}
            onChange={(e) => setUsername(e.target.value.toLowerCase())}
          />
          <SelectField
            label="الدور"
            required
            value={role}
            error={fieldError("role")}
            options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r], disabled: r === "owner" && !canMakeOwner }))}
            onChange={(e) => {
              setRole(e.target.value as StaffRole);
              setSaved(false);
            }}
          />
        </FormGrid>

        <FormSection title="الصلاحيات لهالموظف" description="المعلّم من الدور. شيلي أو زيدي لهالشخص بس.">
          <div className="grid gap-3 sm:grid-cols-2">
            {PERMISSIONS.map((p) => (
              <CheckboxField
                key={p}
                label={
                  <>
                    {PERMISSION_LABEL[p]}
                    {inRole.includes(p) ? (
                      revoked.includes(p) && <span className="ms-1.5 text-sm text-danger">(انشالت)</span>
                    ) : (
                      extra.includes(p) && <span className="ms-1.5 text-sm text-ok">(زيادة)</span>
                    )}
                  </>
                }
                checked={has(p)}
                disabled={p === "staff" && !canMakeOwner}
                onChange={(e) => toggle(p, e.target.checked)}
              />
            ))}
          </div>
        </FormSection>

        <RadioChips
          label="من وين بيقدر يفوت؟"
          name="access"
          options={ACCESS}
          value={access}
          hint="«من المكتب بس» بيشتغل لما نربط عنوان المكتب (لسا 🟡)."
          onChange={(v) => setAccess(v as StaffInput["access"])}
        />

        {error && !["name", "phone", "username", "role"].includes(error.field ?? "") && (
          <Note tone="danger" role="alert">
            {error.message}
          </Note>
        )}
        {saved && (
          <Note tone="secure" role="status">
            انحفظ.
          </Note>
        )}

        <FormActions>
          <Button type="submit" variant="primary" pending={pending} icon={<KeyRound className="size-4" aria-hidden="true" />}>
            {member ? "احفظي التعديل" : "إضافة وتجهيز رابط التفعيل"}
          </Button>
          <Link href="/staff" className={buttonClass("secondary")}>
            {member ? "رجوع" : "إلغاء"}
          </Link>
        </FormActions>
      </form>
    </Card>
  );
}
