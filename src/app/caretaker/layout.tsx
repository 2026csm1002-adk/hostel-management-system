import { ComplaintsNavTag, SwapsNavTag } from "@/components/caretaker/CaretakerNavTags";
import { RoleLayout } from "@/components/layout/RoleLayout";
import { hostelRepo } from "@/server/repositories/hostel.repo";
import { requirePageRole } from "@/server/page-guards";

export default async function CaretakerLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageRole("Caretaker");
  const hostel = (user.hostelId && (await hostelRepo.findById(user.hostelId))?.name) || "No hostel assigned";

  return (
    <RoleLayout
      email={user.email!}
      roleLabel="Caretaker"
      accent="amber"
      title="Caretaker queue"
      subtitle="Complaints and room-swap requests from students of your hostel."
      chipText={`Caretaker · ${hostel}`}
      tabs={[
        {
          href: "/caretaker/complaints",
          label: (
            <>
              Complaints <ComplaintsNavTag />
            </>
          ),
        },
        {
          href: "/caretaker/swaps",
          label: (
            <>
              Swap requests <SwapsNavTag />
            </>
          ),
        },
        { href: "/caretaker/students", label: "Students" },
        { href: "/caretaker/hostel", label: "Hostel detail" },
      ]}
    >
      {children}
    </RoleLayout>
  );
}
