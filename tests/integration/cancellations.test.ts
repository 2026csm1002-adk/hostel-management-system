import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { CANCELLED_COMPLAINT_KEEP_DAYS } from "@/lib/constants";
import { addDays, canCancelCleaning, todayISO } from "@/lib/dates";
import { db } from "@/server/db/client";
import { attachment, cleaningBooking, complaint, swapRequest } from "@/server/db/schema";
import { resolveRole } from "@/server/services/auth.service";
import { caretakerComplaintService } from "@/server/services/caretaker-complaint.service";
import { caretakerSwapService } from "@/server/services/caretaker-swap.service";
import { cleaningService } from "@/server/services/cleaning.service";
import { complaintService } from "@/server/services/complaint.service";
import { profileService } from "@/server/services/profile.service";
import { swapService } from "@/server/services/swap.service";
import type { SessionUser } from "@/types";
import { ageSwaps, resetDb } from "../helpers";

const STAFF = [
  { name: "C1", email: "c1@iitrpr.ac.in", role: "Caretaker" as const, hostel: "satluj" },
  { name: "W1", email: "w1@iitrpr.ac.in", role: "Warden" as const, hostel: "satluj" },
];
const email = (n: number) => `2026csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`;
const profile = (n: number) => ({
  fullName: `Student ${n}`, hostelId: "satluj", wing: "se", roomNo: "207", course: "MTech" as const, mobileNo: `98765${String(n).padStart(5, "0")}`,
});
const asUser = async (e: string): Promise<SessionUser> => ({ email: e, ...(await resolveRole(e)) });
const DAY = 86_400_000;
const daysAgoISO = (n: number) => new Date(Date.now() - n * DAY).toISOString();

const setSwap = (id: string, patch: Partial<typeof swapRequest.$inferInsert>) =>
  db.update(swapRequest).set(patch).where(eq(swapRequest.swapId, id));
const setComplaint = (id: string, patch: Partial<typeof complaint.$inferInsert>) =>
  db.update(complaint).set(patch).where(eq(complaint.complaintId, id));

describe("Integration: student cancellations", () => {
  beforeEach(() => resetDb(STAFF));

  // ---- 1. room cleaning ----------------------------------------------------
  describe("room cleaning", () => {
    it("the deadline is 11:59 PM of the day before", () => {
      expect(canCancelCleaning("2026-11-30", "2026-11-29")).toBe(true); // booked for 30 Nov, today 29 Nov
      expect(canCancelCleaning("2026-11-30", "2026-11-28")).toBe(true);
      expect(canCancelCleaning("2026-11-30", "2026-11-30")).toBe(false); // on the day itself
      expect(canCancelCleaning("2026-11-30", "2026-12-01")).toBe(false);
    });

    it("cancelling deletes the booking and frees the seat", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const date = addDays(todayISO(), 2);
      const b = await cleaningService.bookSlot(email(1), { date, slotStart: "09:00" });
      expect(b.canCancel).toBe(true);

      await cleaningService.cancel(email(1), b.id);

      expect(await db.select().from(cleaningBooking)).toHaveLength(0); // deleted, not marked
      expect(await cleaningService.listMine(email(1))).toEqual([]);
      await expect(cleaningService.bookSlot(email(1), { date, slotStart: "09:00" })).resolves.toMatchObject({ seat: 1 });
    });

    it("cannot cancel on the day itself, or someone else's booking", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      await profileService.upsertProfile(email(2), { ...profile(2), roomNo: "208" });
      const mine = await cleaningService.bookSlot(email(1), { date: addDays(todayISO(), 2), slotStart: "09:00" });

      await expect(cleaningService.cancel(email(2), mine.id)).rejects.toThrow(/not found/i);

      // a booking for today (made before the rule, or by hand) is past the deadline
      await db.update(cleaningBooking).set({ bookingDate: todayISO() });
      const [today] = await cleaningService.listMine(email(1));
      expect(today.canCancel).toBe(false);
      await expect(cleaningService.cancel(email(1), mine.id)).rejects.toThrow(/11:59 PM/);
      expect(await db.select().from(cleaningBooking)).toHaveLength(1);
    });
  });

  // ---- 2. other complaints -------------------------------------------------
  describe("complaints", () => {
    it("Open: cancelled, kept as Cancelled, not deleted", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const c = await complaintService.create(email(1), { category: "Plumbing", description: "Tap leaks" });
      expect(c.canCancel).toBe(true);

      const cancelled = await complaintService.cancel(email(1), c.id);
      expect(cancelled).toMatchObject({ status: "Cancelled", canCancel: false });

      const [mine] = await complaintService.listMine(email(1));
      expect(mine).toMatchObject({ id: c.id, status: "Cancelled" });
      await expect(complaintService.cancel(email(1), c.id)).rejects.toThrow(/already cancelled/);
      await expect(complaintService.markResolved(email(1), c.id)).rejects.toThrow(/cancelled/);
    });

    it("cannot cancel once the caretaker marked it in progress", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const c = await complaintService.create(email(1), { category: "Plumbing", description: "Tap leaks" });
      await caretakerComplaintService.updateStatus(await asUser("c1@iitrpr.ac.in"), c.id, "InProgress");

      const [mine] = await complaintService.listMine(email(1));
      expect(mine.canCancel).toBe(false);
      await expect(complaintService.cancel(email(1), c.id)).rejects.toThrow(/started working/);
    });

    it("the caretaker cannot revive a cancelled complaint", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const c = await complaintService.create(email(1), { category: "Plumbing", description: "Tap leaks" });
      await complaintService.cancel(email(1), c.id);
      await expect(
        caretakerComplaintService.updateStatus(await asUser("c1@iitrpr.ac.in"), c.id, "InProgress"),
      ).rejects.toThrow(/cancelled/);
    });

    it("cancelled complaints are only on the Cancelled sheet of the caretaker's Excel (never in the other sheets or the CSV), and still show in the list", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const keep = await complaintService.create(email(1), { category: "Plumbing", description: "Keep this one" });
      const gone = await complaintService.create(email(1), { category: "Plumbing", description: "Cancel this one" });
      await complaintService.cancel(email(1), gone.id);
      const caretaker = await asUser("c1@iitrpr.ac.in");

      const list = await caretakerComplaintService.list(caretaker);
      expect(list.map((c) => c.status).sort()).toEqual(["Cancelled", "Open"]);

      for (const scope of ["all", "new"] as const) {
        const file = await caretakerComplaintService.export(caretaker, "xlsx", undefined, scope);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(file.body as Uint8Array as never);
        const text = JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()));
        expect(text).toContain("Keep this one");
        // The cancelled complaint is kept on its own sheet (the one with a "Cancelled On" column) and nowhere else.
        for (const sheet of wb.worksheets) {
          const sheetText = JSON.stringify(sheet.getSheetValues());
          expect(sheetText.includes("Cancel this one")).toBe(sheetText.includes("Cancelled On"));
        }
      }
      const csv = await caretakerComplaintService.export(caretaker, "csv", undefined, "all");
      expect(String(csv.body)).not.toContain("Cancel this one");
      expect(keep.id).toBeTruthy();
    });

    it("a cancelled complaint is deleted CANCELLED_COMPLAINT_KEEP_DAYS days after cancellation", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const c = await complaintService.create(email(1), { category: "Plumbing", description: "Tap leaks" });
      await complaintService.cancel(email(1), c.id);

      await setComplaint(c.id, { cancelledAt: daysAgoISO(CANCELLED_COMPLAINT_KEEP_DAYS - 1) });
      expect(await complaintService.listMine(email(1))).toHaveLength(1); // still kept the day before the limit

      await setComplaint(c.id, { cancelledAt: daysAgoISO(CANCELLED_COMPLAINT_KEEP_DAYS + 1) });
      expect(await complaintService.listMine(email(1))).toHaveLength(0);
      expect(await db.select().from(complaint)).toHaveLength(0); // really gone from the database
    });

    it("cancelling a re-registered ticket cancels the older one too, and both are purged without a foreign-key error", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const old = await complaintService.create(email(1), { category: "Plumbing", description: "Tap leaks" });
      await setComplaint(old.id, { createdAt: daysAgoISO(8) });
      const fresh = await complaintService.reregister(email(1), old.id);

      await expect(complaintService.cancel(email(1), old.id)).rejects.toThrow(/newer ticket/);
      await complaintService.cancel(email(1), fresh.id);
      const rows = await db.select().from(complaint);
      expect(rows.map((r) => r.status)).toEqual(["Cancelled", "Cancelled"]);

      await db.update(complaint).set({ cancelledAt: daysAgoISO(CANCELLED_COMPLAINT_KEEP_DAYS + 1) });
      expect(await complaintService.listMine(email(1))).toHaveLength(0);
      expect(await db.select().from(complaint)).toHaveLength(0);
    });
  });

  // ---- 3. room swap --------------------------------------------------------
  describe("room swap", () => {
    it("Pending (not forwarded yet): cancelled with one click, no justification", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const s = await swapService.submit(email(1), { reason: "Need a quieter room" });
      expect(s).toMatchObject({ canCancel: true, cancelNeedsReason: false });

      const done = await swapService.cancel(email(1), s.id);
      expect(done).toMatchObject({ status: "Cancelled", canCancel: false, cancelReason: null });
      // a new request has to wait 60 days after a cancellation, and the message says when
      await expect(swapService.submit(email(1), { reason: "A fresh request" })).rejects.toThrow(/was cancelled on .* 60 days .* You can apply again on/);
      expect(done.reapplyOn).toBeTruthy();
      await ageSwaps(59);
      await expect(swapService.submit(email(1), { reason: "A fresh request" })).rejects.toThrow(/1 day from now/);
      await ageSwaps(2);
      await expect(swapService.submit(email(1), { reason: "A fresh request" })).resolves.toMatchObject({ status: "Pending" });
    });

    it("Forwarded and later: a justification is required", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const s = await swapService.submit(email(1), { reason: "Need a quieter room" });
      const caretaker = await asUser("c1@iitrpr.ac.in");
      await caretakerSwapService.forward(caretaker, s.id, { comment: "Please check" });

      const [fwd] = await swapService.listMine(email(1));
      expect(fwd).toMatchObject({ status: "Forwarded", canCancel: true, cancelNeedsReason: true });

      await expect(swapService.cancel(email(1), s.id)).rejects.toThrow(/why you want to cancel/);
      await expect(swapService.cancel(email(1), s.id, { reason: "short" })).rejects.toThrow(/why you want to cancel/);
      expect(await db.select().from(swapRequest)).toMatchObject([{ status: "Forwarded" }]);

      const done = await swapService.cancel(email(1), s.id, { reason: "I found a room with a friend" });
      expect(done).toMatchObject({ status: "Cancelled", cancelReason: "I found a room with a friend" });

      // the caretaker and the warden both see it, with the reason, and can no longer act on it
      const [seen] = await caretakerSwapService.list(caretaker);
      expect(seen).toMatchObject({ status: "Cancelled", cancelReason: "I found a room with a friend" });
      const warden = await asUser("w1@iitrpr.ac.in");
      const [wardenSees] = await swapService.listForWarden(warden);
      expect(wardenSees).toMatchObject({ status: "Cancelled", cancelReason: "I found a room with a friend" });
      await expect(swapService.decide(warden, s.id, { decision: "Accept" })).rejects.toThrow();
      await expect(caretakerSwapService.assignRoom(caretaker, s.id, { room: "305" })).rejects.toThrow();
    });

    it("can be cancelled until rejected or the room is accepted / rejected (needs a reason once forwarded)", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const s = await swapService.submit(email(1), { reason: "Need a quieter room" });

      await setSwap(s.id, { status: "Rejected" });
      await expect(swapService.cancel(email(1), s.id, { reason: "Changed my mind now" })).rejects.toThrow(/rejected/);
      for (const status of ["RoomAccepted", "RoomDeclined"]) {
        await setSwap(s.id, { status, assignedRoom: "305" });
        await expect(swapService.cancel(email(1), s.id, { reason: "Changed my mind now" })).rejects.toThrow(/already answered the assigned room/);
      }

      // a room was assigned but the student has not answered yet: still cancellable (with a reason)
      for (const status of ["Accepted", "AwaitingRoom", "Waiting", "RoomAssigned"]) {
        await setSwap(s.id, { status, assignedRoom: null });
        await expect(swapService.cancel(email(1), s.id)).rejects.toThrow(/why you want to cancel/);
      }
      await swapService.cancel(email(1), s.id, { reason: "Changed my mind now" });
      expect((await db.select().from(swapRequest))[0].status).toBe("Cancelled");
    });

    it("someone else's request cannot be cancelled", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      await profileService.upsertProfile(email(2), { ...profile(2), roomNo: "208" });
      const s = await swapService.submit(email(1), { reason: "Need a quieter room" });
      await expect(swapService.cancel(email(2), s.id)).rejects.toThrow(/not found/i);
    });

    it("a cancelled request is deleted from the database after 60 days (with its attachment row)", async () => {
      await profileService.upsertProfile(email(1), profile(1));
      const s = await swapService.submit(
        email(1),
        { reason: "Medical reason" },
        new File(["x"], "doc.pdf", { type: "application/pdf" }),
      );
      await swapService.cancel(email(1), s.id);
      expect(await db.select().from(attachment)).toHaveLength(1);

      await setSwap(s.id, { cancelledAt: daysAgoISO(59) });
      expect(await swapService.listMine(email(1))).toHaveLength(1); // still there on day 59

      await setSwap(s.id, { cancelledAt: daysAgoISO(61) });
      expect(await swapService.listMine(email(1))).toHaveLength(0);
      expect(await db.select().from(swapRequest)).toHaveLength(0);
      expect(await db.select().from(attachment)).toHaveLength(0);
    });
  });
});
