import { redirect } from "next/navigation";
import { auth, signOut, unstable_update } from "@/auth";
import { Logo } from "@/components/layout/Logo";
import { ROLE_HOME } from "@/lib/constants";
import type { Role } from "@/types";

// Shown after login to a person whose email has two roles (for example Admin and Warden): which one to enter as.
// Also reachable later from the "Switch role" link. Outside every role area, so it works before a role is chosen.

const DESCRIPTIONS: Record<Role, string> = {
  Admin: "Add hostels, wings, wardens, caretakers and supervisors.",
  Warden: "Review the room-swap requests forwarded by your caretaker.",
  Caretaker: "Handle complaints and room-swap requests of your hostel.",
  Supervisor: "See the cleaning schedule and set the cleaning slots.",
  Student: "Book cleaning, raise complaints, request a room swap.",
};

async function choose(formData: FormData) {
  "use server";
  const session = await auth();
  const role = String(formData.get("role") ?? "") as Role;
  // Only a role this person really has (it is checked again when the login cookie is updated).
  if (!session?.user?.roles.includes(role)) redirect("/choose-role");
  await unstable_update({ user: { role } });
  redirect(ROLE_HOME[role]);
}

export default async function ChooseRole() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { roles, rolePending, role: current, email } = session.user;
  if (roles.length < 2) redirect("/");

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-[#F4F6F5] p-5">
      <div className="absolute left-5 top-4">
        <Logo height={56} />
      </div>
      <div className="w-full max-w-[440px] rounded-[3px] border border-line bg-white px-7 py-8">
        <h1 className="text-xl font-semibold">Continue as</h1>
        <p className="mt-2 text-sm text-ink-soft">
          {email} can use more than one area. Choose how you want to continue; you can switch later from the top bar.
        </p>
        <form action={choose} className="mt-5 grid gap-3">
          {roles.map((role) => (
            <button
              key={role}
              type="submit"
              name="role"
              value={role}
              className="rounded-[3px] border border-line-strong bg-white px-4 py-3 text-left hover:border-ink"
            >
              <span className="block text-[15px] font-semibold">
                {role}
                {!rolePending && role === current && <span className="ml-2 text-xs font-medium text-ink-soft">(current)</span>}
              </span>
              <span className="mt-0.5 block text-[13px] text-ink-soft">{DESCRIPTIONS[role]}</span>
            </button>
          ))}
        </form>
        <form
          className="mt-5"
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <button type="submit" className="text-[13px] font-medium text-ink-soft underline">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
