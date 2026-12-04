import { randomUUID } from "node:crypto";
import { isAdminEmail } from "@/lib/admin-emails";
import type { HostelInput, PersonInput } from "@/lib/validators/admin.schema";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { hostelRepo, type HostelRow } from "@/server/repositories/hostel.repo";
import { staffUserRepo, type StaffRow } from "@/server/repositories/staff-user.repo";
import { studentRepo } from "@/server/repositories/student.repo";
import { requireRole } from "@/server/services/auth.service";
import { floorFromRoom, floorLabel } from "@/lib/room";
import { catalogHostelOfRow } from "@/server/services/hostel-catalog.service";
import type { AdminHostelDTO, AdminPerson } from "@/types/admin";
import type { SessionUser } from "@/types";

type PostRole = "Warden" | "Caretaker";

// ---- reading a hostel row -------------------------------------------------------------------

function toDto(row: HostelRow, posts: StaffRow[], studentCount: number): AdminHostelDTO {
  const h = catalogHostelOfRow(row);
  const person = (role: PostRole): AdminPerson | null => {
    // "The" caretaker is the one who looks after every wing; caretakers of single wings are listed separately.
    const s = posts.find((p) => p.hostelId === row.hostelId && p.role === role && !p.wing);
    return s ? { id: s.staffId, fullName: s.fullName, email: s.googleEmail } : null;
  };
  const wingCaretakers = posts
    .filter((p) => p.hostelId === row.hostelId && p.role === "Caretaker" && p.wing)
    .map((p) => ({ id: p.staffId, fullName: p.fullName, email: p.googleEmail, wing: (p.wing as string).toUpperCase() }))
    .sort((a, b) => a.wing.localeCompare(b.wing));
  return {
    id: h.id,
    name: h.name,
    type: h.type,
    wings: h.wings,
    sharedSlots: h.sharedSlots,
    studentCount,
    warden: person("Warden"),
    caretaker: person("Caretaker"),
    wingCaretakers,
  };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * A hostel name must be new. Names that differ only in capitals, spaces or punctuation ("Block A", "Block-A",
 * "BLOCK a") count as the same, because the hostel id is made from the letters and digits of the name.
 */
async function assertNameFree(name: string, ownHostelId?: string): Promise<void> {
  const clash = (await hostelRepo.list()).find((h) => h.hostelId !== ownHostelId && (slug(h.name) === slug(name) || h.hostelId === slug(name)));
  if (!clash) return;
  if (clash.name.trim().toLowerCase() === name.trim().toLowerCase()) {
    throw new ConflictError(`A hostel called "${clash.name}" already exists.`);
  }
  throw new ConflictError(
    `"${name}" is too close to the existing hostel "${clash.name}" (names that differ only in capitals, spaces or punctuation count as the same). Please choose a clearly different name.`,
  );
}

/** The floors the students of each wing live on: wing code -> highest floor number (0 = ground floor). */
async function highestFloorByWing(row: HostelRow): Promise<Map<string, number>> {
  const catalog = [catalogHostelOfRow(row)];
  const highest = new Map<string, number>();
  for (const s of await studentRepo.listRooms(row.hostelId)) {
    const floor = floorFromRoom(catalog, s.roomNo, row.hostelId);
    if (floor === null) continue;
    const wing = s.wing.trim().toUpperCase();
    highest.set(wing, Math.max(highest.get(wing) ?? 0, floor));
  }
  return highest;
}

async function posts(): Promise<StaffRow[]> {
  return [...(await staffUserRepo.listByRole("Warden")), ...(await staffUserRepo.listByRole("Caretaker"))];
}

/**
 * The email must be an institute email and must not belong to a student or an administrator (an administrator may be a warden).
 * One person may hold several posts (warden of two hostels, caretaker of a wing in two hostels, ...), and at login they
 * choose which post to continue as (/choose-role). What is not allowed: a supervisor who also holds another post, and
 * two posts of the same person in the same hostel.
 * `ownStaffIds`: posts that are edited in the same request. Their current email may be reused, because they are moving
 * to another one (this is what lets the warden and the caretaker swap emails).
 * `role` / `hostelId`: the post the email is for.
 */
async function assertEmailFree(
  email: string,
  ownStaffIds: string[] = [],
  role?: "Warden" | "Caretaker" | "Supervisor",
  hostelId?: string | null,
): Promise<void> {
  const domain = process.env.ALLOWED_EMAIL_DOMAIN?.trim().toLowerCase();
  if (domain && !email.endsWith("@" + domain)) throw new ValidationError(`Use an @${domain} email address.`);
  if (isAdminEmail(email) && role !== "Warden") {
    throw new ConflictError(`${email} belongs to an administrator. An administrator can be added only as a warden.`);
  }
  for (const s of await staffUserRepo.listByEmail(email)) {
    if (ownStaffIds.includes(s.staffId)) continue;
    const sameHostel = !!hostelId && s.hostelId === hostelId;
    if (role === "Supervisor" || s.role === "Supervisor" || sameHostel) {
      throw new ConflictError(`${email} is already used by ${s.fullName} (${s.role}${sameHostel ? " of this hostel" : ""}).`);
    }
  }
  if (await studentRepo.findByEmail(email)) {
    throw new ConflictError(`${email} belongs to a student, so it cannot be used for staff.`);
  }
}

/** Checks that do not need the database (the form checks them too; the service repeats them so no caller can skip them). */
function assertPostsMakeSense(input: HostelInput): void {
  const codes = input.wings.map((w) => w.code.toUpperCase());
  const wc = input.wingCaretakers ?? [];
  const unknown = wc.find((c) => !codes.includes(c.wing.toUpperCase()));
  if (unknown) throw new ValidationError(`This hostel has no wing ${unknown.wing}, so it cannot have a caretaker.`);
  const twice = wc.find((c, i) => wc.findIndex((o) => o.wing.toUpperCase() === c.wing.toUpperCase()) !== i);
  if (twice) throw new ValidationError(`Wing ${twice.wing} has two caretakers.`);
  const emails = [input.warden?.email, input.caretaker?.email, ...wc.map((c) => c.email)].filter((e): e is string => !!e).map((e) => e.toLowerCase());
  const same = emails.find((e, i) => emails.indexOf(e) !== i);
  if (same) throw new ConflictError(`${same} is used twice in this hostel. One person holds one post per hostel.`);
}

const wingsJson = (input: HostelInput) => JSON.stringify(input.wings.map((w) => ({ code: w.code, floors: w.floors })));

export const adminService = {
  // ---- hostels, wardens, caretakers ---------------------------------------------------------
  async listHostels(user: SessionUser): Promise<AdminHostelDTO[]> {
    requireRole(user, ["Admin"]);
    const [rows, staff, counts] = await Promise.all([hostelRepo.list(), posts(), studentRepo.countsByHostel()]);
    return rows.map((r) => toDto(r, staff, counts.get(r.hostelId) ?? 0));
  },

  async createHostel(user: SessionUser, input: HostelInput): Promise<AdminHostelDTO> {
    requireRole(user, ["Admin"]);
    const id = slug(input.name);
    assertPostsMakeSense(input);
    await assertNameFree(input.name);
    // Check everything first, so a bad email does not leave a half-created hostel behind.
    for (const [role, p] of [["Warden", input.warden], ["Caretaker", input.caretaker]] as const) if (p) await assertEmailFree(p.email, [], role, id);
    for (const c of input.wingCaretakers ?? []) await assertEmailFree(c.email, [], "Caretaker", id);

    await hostelRepo.insert({
      hostelId: id,
      name: input.name,
      type: input.type,
      wings: wingsJson(input),
      roomsStartAt: 100, // new hostels number rooms from 101
      sharedSlots: input.sharedSlots,
    });
    const created: StaffRow[] = [];
    for (const [role, p] of [["Warden", input.warden], ["Caretaker", input.caretaker]] as const) {
      if (p) created.push(await staffUserRepo.insert({ staffId: randomUUID(), fullName: p.fullName, googleEmail: p.email, role, hostelId: id }));
    }
    for (const c of input.wingCaretakers ?? []) {
      created.push(await staffUserRepo.insert({ staffId: randomUUID(), fullName: c.fullName, googleEmail: c.email, role: "Caretaker", hostelId: id, wing: c.wing }));
    }
    return toDto((await hostelRepo.findById(id))!, created, 0);
  },

  async updateHostel(user: SessionUser, hostelId: string, input: HostelInput): Promise<AdminHostelDTO> {
    requireRole(user, ["Admin"]);
    const row = await hostelRepo.findById(hostelId);
    if (!row) throw new NotFoundError("Hostel not found.");
    await assertNameFree(input.name, hostelId);
    assertPostsMakeSense(input);

    // Boys / Girls cannot change under the students who already live here.
    if (row.type !== input.type) {
      const n = (await studentRepo.countsByHostel()).get(hostelId) ?? 0;
      if (n > 0) {
        throw new ConflictError(
          `${row.name} has ${n} student${n === 1 ? "" : "s"}, so it cannot change from ${row.type} to ${input.type}. Remove or move the students first.`,
        );
      }
    }

    // A wing that students live in cannot disappear (or be renamed) under them ...
    const newCodes = input.wings.map((w) => w.code);
    for (const old of catalogHostelOfRow(row).wings) {
      if (!newCodes.includes(old.code) && (await studentRepo.countInWing(hostelId, old.code)) > 0) {
        throw new ConflictError(`Wing ${old.code} still has students, so it cannot be removed or renamed.`);
      }
    }
    // ... and neither can the floors they live on.
    const highest = await highestFloorByWing(row);
    for (const w of input.wings) {
      const top = highest.get(w.code);
      if (top !== undefined && top >= w.floors) {
        throw new ConflictError(
          `Wing ${w.code} has students on the ${floorLabel(top).toLowerCase()}, so it cannot be reduced to ${w.floors} floor${w.floors === 1 ? "" : "s"}. It needs at least ${top + 1}.`,
        );
      }
    }

    const current = (await posts()).filter((s) => s.hostelId === hostelId);
    const existing = (role: PostRole) => current.find((s) => s.role === role && !s.wing);
    const wingPosts = current.filter((s) => s.role === "Caretaker" && s.wing);
    const wantedWing = input.wingCaretakers; // undefined = leave the wing caretakers alone
    const wingPostOf = (wing: string) => wingPosts.find((s) => (s.wing as string).toUpperCase() === wing);
    const wingRemovals = wantedWing ? wingPosts.filter((s) => !wantedWing.some((c) => c.wing === (s.wing as string).toUpperCase())) : [];
    for (const s of wingRemovals) {
      if ((await staffUserRepo.countSwapReferences(s.staffId)) > 0) {
        throw new ConflictError(`${s.fullName} (caretaker of wing ${s.wing}) is linked to room-swap requests, so the post cannot be removed. Put the new caretaker's name and email there instead.`);
      }
    }
    // Both posts may be edited together (even swapping their emails), so each may reuse the other's current email.
    const beingEdited = (["Warden", "Caretaker"] as const).filter((r) => (r === "Warden" ? input.warden : input.caretaker) && existing(r)).map((r) => existing(r)!.staffId);
    for (const c of wantedWing ?? []) {
      const have = wingPostOf(c.wing);
      if (have) beingEdited.push(have.staffId);
    }
    // Posts that are removed in this request free their email too.
    beingEdited.push(...wingRemovals.map((s) => s.staffId));
    for (const [role, p] of [["Warden", input.warden], ["Caretaker", input.caretaker]] as const) {
      if (p) await assertEmailFree(p.email, beingEdited, role, hostelId);
    }
    for (const c of wantedWing ?? []) await assertEmailFree(c.email, beingEdited, "Caretaker", hostelId);

    await hostelRepo.update(hostelId, {
      name: input.name,
      type: input.type,
      wings: wingsJson(input),
      sharedSlots: input.sharedSlots,
    });
    // A person who already holds the post is edited in place (same staff id, so old swap requests stay linked).
    const edits: { staffId: string; fullName: string; googleEmail: string }[] = [];
    const additions: { role: PostRole; fullName: string; email: string; wing?: string }[] = [];
    for (const c of wantedWing ?? []) {
      const have = wingPostOf(c.wing);
      if (have) edits.push({ staffId: have.staffId, fullName: c.fullName, googleEmail: c.email });
      else additions.push({ role: "Caretaker", fullName: c.fullName, email: c.email, wing: c.wing });
    }
    for (const [role, p] of [["Warden", input.warden], ["Caretaker", input.caretaker]] as const) {
      if (!p) continue;
      const have = existing(role);
      if (have) edits.push({ staffId: have.staffId, fullName: p.fullName, googleEmail: p.email });
      else additions.push({ role, fullName: p.fullName, email: p.email });
    }
    await staffUserRepo.updateMany(edits); // one transaction: a warden / caretaker email swap works
    for (const s of wingRemovals) await staffUserRepo.remove(s.staffId);
    for (const a of additions) await staffUserRepo.insert({ staffId: randomUUID(), fullName: a.fullName, googleEmail: a.email, role: a.role, hostelId, wing: a.wing ?? null });
    return toDto((await hostelRepo.findById(hostelId))!, (await posts()).filter((s) => s.hostelId === hostelId), (await studentRepo.countsByHostel()).get(hostelId) ?? 0);
  },

  /** Deletes a hostel, its students' profiles (and their requests) and its warden and caretaker. See hostelRepo.removeWithDependents. */
  async removeHostel(user: SessionUser, hostelId: string): Promise<{ students: number }> {
    requireRole(user, ["Admin"]);
    if (!(await hostelRepo.findById(hostelId))) throw new NotFoundError("Hostel not found.");
    return hostelRepo.removeWithDependents(hostelId);
  },

  // ---- supervisors (common for all hostels) -------------------------------------------------
  async listSupervisors(user: SessionUser): Promise<AdminPerson[]> {
    requireRole(user, ["Admin"]);
    return (await staffUserRepo.listByRole("Supervisor")).map((s) => ({ id: s.staffId, fullName: s.fullName, email: s.googleEmail }));
  },

  async addSupervisor(user: SessionUser, input: PersonInput): Promise<AdminPerson> {
    requireRole(user, ["Admin"]);
    await assertEmailFree(input.email, [], "Supervisor");
    const s = await staffUserRepo.insert({ staffId: randomUUID(), fullName: input.fullName, googleEmail: input.email, role: "Supervisor", hostelId: null });
    return { id: s.staffId, fullName: s.fullName, email: s.googleEmail };
  },

  // ---- any staff member ---------------------------------------------------------------------
  async updateStaff(user: SessionUser, staffId: string, input: PersonInput): Promise<AdminPerson> {
    requireRole(user, ["Admin"]);
    const s = await staffUserRepo.findById(staffId);
    if (!s) throw new NotFoundError("Person not found.");
    await assertEmailFree(input.email, [staffId], s.role as "Warden" | "Caretaker" | "Supervisor", s.hostelId);
    await staffUserRepo.update(staffId, { fullName: input.fullName, googleEmail: input.email });
    return { id: staffId, fullName: input.fullName, email: input.email };
  },

  async removeStaff(user: SessionUser, staffId: string): Promise<void> {
    requireRole(user, ["Admin"]);
    const s = await staffUserRepo.findById(staffId);
    if (!s) throw new NotFoundError("Person not found.");
    if ((await staffUserRepo.countSwapReferences(staffId)) > 0) {
      throw new ConflictError(`${s.fullName} is linked to room-swap requests, so the account cannot be deleted. Edit the name and email to hand the post over instead.`);
    }
    await staffUserRepo.remove(staffId);
  },
};
