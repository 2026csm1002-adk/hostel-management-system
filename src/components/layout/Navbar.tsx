"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { Logo } from "@/components/layout/Logo";

type NavbarProps = {
  userEmail: string;
  roleLabel: string; // e.g. "Student"
  tabColor: string;  // colour of the line under the role tab
  canSwitchRole?: boolean; // the email has two roles: show a link to choose again
};

export function Navbar({ userEmail, roleLabel, tabColor, canSwitchRole }: NavbarProps) {
  return (
    <header className="sticky top-0 z-20 bg-ink text-white">
      {/* Wide screens: the logo sits in the empty space at the far left and is as tall as the whole bar.
          p-2 = the gap around it (use p-0 to touch the edges). min-[1400px] = the screen width where it starts to show. */}
      <div className="absolute inset-y-0 left-0 hidden items-center p-2 min-[1400px]:flex">
        <Logo fill />
      </div>
      <div className="mx-auto max-w-[1140px] px-5 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pb-3">
          <div className="flex items-center gap-3">
            {/* Smaller screens have no free space at the side, so the logo stays in front of the title. */}
            <div className="min-[1400px]:hidden">
              <Logo height={48} />
            </div>
            <h1 className="text-lg font-semibold">Hostel Management System</h1>
          </div>
          <span className="text-[12.5px] text-[#B9C2CC]">{userEmail}</span>
          {canSwitchRole && (
            <Link
              href="/choose-role"
              className="whitespace-nowrap rounded-[3px] border border-white/35 px-3 py-[7px] text-[12.5px] font-semibold text-[#E8ECEE] hover:border-white"
            >
              Switch role
            </Link>
          )}
          <button
            type="button"
            onClick={() => signOut({ redirectTo: "/login" })}
            className="whitespace-nowrap rounded-[3px] border border-white/35 px-3 py-[7px] text-[12.5px] font-semibold text-[#E8ECEE] hover:border-white"
          >
            Log out
          </button>
        </div>
        <div role="tablist" aria-label="Role" className="flex gap-1">
          <span
            role="tab"
            aria-selected="true"
            className="whitespace-nowrap rounded-t-[3px] border-b-[3px] bg-white/[0.06] px-4 py-2.5 font-display text-sm font-semibold text-white"
            style={{ borderBottomColor: tabColor }}
          >
            {roleLabel}
          </span>
        </div>
      </div>
    </header>
  );
}
