import type { Metadata } from "next";
import { ButtonLink } from "@/components/Button";
import { StatusPage } from "@/components/StatusPage";

export const metadata: Metadata = { title: "الصفحة مش موجودة · مكتب الوفاء" };

export default function NotFound() {
  return (
    <StatusPage
      code="404"
      title="الصفحة مش موجودة"
      text="ممكن الرابط ناقص أو قديم، أو الصفحة انشالت."
      actions={
        <>
          <ButtonLink href="/today" variant="primary">
            شغل اليوم
          </ButtonLink>
          <ButtonLink href="/">الصفحة الرئيسية</ButtonLink>
        </>
      }
    />
  );
}
