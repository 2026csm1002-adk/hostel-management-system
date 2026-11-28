import { RoleLayout } from "@/components/layout/RoleLayout";
import { hostelRepo } from "@/server/repositories/hostel.repo";
import { requirePageRole } from "@/server/page-guards";

export default async function WardenLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageRole("Warden");
  const hostel = (user.hostelId && (await hostelRepo.findById(user.hostelId))?.name) || "No hostel assigned";

  return (
    <RoleLayout
      email={user.email!}
      roleLabel="Warden"
      accent="indigo"
      title="Room-swap decisions"
      subtitle="Review requests forwarded by your caretaker and decide."
      chipText={`Warden · ${hostel}`}
    >
      {children}
    </RoleLayout>
  );
}
