import { RoleLayout } from "@/components/layout/RoleLayout";
import { requirePageRole } from "@/server/page-guards";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageRole("Admin");

  return (
    <RoleLayout
      email={user.email!}
      roleLabel="Admin"
      accent="green"
      title="Administration"
      subtitle="Add hostels, set their wings and floors, and manage wardens, caretakers and supervisors."
      chipText="Admin · All hostels"
      tabs={[
        { href: "/admin/hostels", label: "Hostels" },
        { href: "/admin/supervisors", label: "Supervisors" },
      ]}
    >
      {children}
    </RoleLayout>
  );
}
