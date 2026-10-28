import { ButtonLink } from "@/components/Button";
import { StatusCard } from "@/components/StatusPage";

// When a staff page calls notFound() (a customer or policy that doesn't exist), the menu stays.
export default function NotFound() {
  return (
    <StatusCard
      title="مش لاقيين هاد السجل"
      text="ممكن يكون انأرشف، أو انكتب الرابط غلط. البحث فوق بيلاقيه بالاسم أو الرقم."
      actions={
        <ButtonLink href="/today" variant="primary">
          شغل اليوم
        </ButtonLink>
      }
    />
  );
}
