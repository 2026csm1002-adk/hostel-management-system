import { hostelRepo } from "@/server/repositories/hostel.repo";
import { RESOLVED_COMPLAINT_KEEP_DAYS } from "@/lib/constants";
import { daysBetween, isoDateInZone, todayISO } from "@/lib/dates";
import { ConflictError, NotFoundError } from "@/server/errors";
import { caretakerComplaintRepo, type ComplaintWithStudent } from "@/server/repositories/caretaker-complaint.repo";
import { complaintRepo } from "@/server/repositories/complaint.repo";
import { mobileRepo } from "@/server/repositories/mobile.repo";
import { studentRepo } from "@/server/repositories/student.repo";
import { callerWing, requireHostel, requireRole, wingAllowed } from "@/server/services/auth.service";
import { complaintExportService } from "@/server/services/complaint-export.service";
import type { ExportFile } from "@/server/services/export.service";
import type { ComplaintCategory, ComplaintStatus, SessionUser } from "@/types";
import type { StaffComplaintDTO } from "@/types/caretaker";

// Open -> In progress -> Resolved. Open may also go straight to Resolved. Nothing goes backwards.
const NEXT_STATUS: Record<string, ComplaintStatus[]> = {
  Open: ["InProgress", "Resolved"],
  InProgress: ["Resolved"],
  Resolved: [],
  Cancelled: [], // the student cancelled it
};

// A resolved complaint disappears from the caretaker's list (and downloads) RESOLVED_COMPLAINT_KEEP_DAYS (6 months) after it was resolved.
const HIDE_RESOLVED_AFTER_MS = RESOLVED_COMPLAINT_KEEP_DAYS * 24 * 60 * 60 * 1000;
const stillShown = ({ complaint }: ComplaintWithStudent) =>
  complaint.status !== "Resolved" ||
  !complaint.resolvedAt ||
  Date.now() - new Date(complaint.resolvedAt).getTime() < HIDE_RESOLVED_AFTER_MS;

async function toStaffDTO({ complaint, student }: ComplaintWithStudent): Promise<StaffComplaintDTO> {
  return {
    id: complaint.complaintId,
    category: complaint.category as ComplaintCategory,
    description: complaint.description,
    status: complaint.status as ComplaintStatus,
    createdAt: complaint.createdAt,
    resolvedAt: complaint.resolvedAt,
    cancelledAt: complaint.cancelledAt,
    daysOld: daysBetween(isoDateInZone(new Date(complaint.createdAt)), todayISO()),
    studentName: student.fullName,
    email: student.googleEmail,
    mobileNo: (await mobileRepo.get(student.studentId)) ?? "",
    wing: student.wing,
    roomNo: student.roomNo,
    reregisteredFrom: complaint.reregisteredFrom,
  };
}

// Limited to the caretaker's own hostel: every wing of it, or only their own wing when the hostel has a caretaker per wing.
export const caretakerComplaintService = {
  /** Complaints of students living in my hostel, newest first; optional category filter. */
  async list(user: SessionUser, category?: ComplaintCategory): Promise<StaffComplaintDTO[]> {
    requireRole(user, ["Caretaker"]);
    await complaintRepo.purgeExpiredCancelled(); // cancelled complaints disappear 6 months after cancellation
    const rows = await caretakerComplaintRepo.listByHostel(requireHostel(user), category);
    return Promise.all(rows.filter((r) => stillShown(r) && wingAllowed(user, r.student.wing)).map(toStaffDTO));
  },

  async updateStatus(user: SessionUser, complaintId: string, status: ComplaintStatus): Promise<StaffComplaintDTO> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);

    const complaint = await complaintRepo.findById(complaintId);
    const student = complaint && (await studentRepo.findById(complaint.studentId));
    // A complaint from another hostel (or, for a caretaker of one wing, another wing) looks the same as one that does not exist.
    if (!complaint || !student || student.hostelId !== hostelId || !wingAllowed(user, student.wing)) throw new NotFoundError("Complaint not found.");

    if (complaint.status === "Cancelled") {
      throw new ConflictError("The student cancelled this complaint.");
    }
    if (!NEXT_STATUS[complaint.status]?.includes(status)) {
      throw new ConflictError(
        complaint.status === status
          ? `This complaint is already ${status === "InProgress" ? "in progress" : status.toLowerCase()}.`
          : "A complaint cannot go back to an earlier status.",
      );
    }
    const updated = await caretakerComplaintRepo.updateStatus(
      complaintId,
      status,
      status === "Resolved" ? new Date().toISOString() : null,
    );
    // The student cancelled it between the check above and the update.
    if (!updated) throw new ConflictError("The student cancelled this complaint.");
    return toStaffDTO({ complaint: updated, student });
  },

  /**
   * Download for my hostel. scope "new" = only new (Open) complaints; "all" = new first, then in process.
   * The files are grouped by category. The "all" Excel and PDF also get two extra sheets / pages: "Resolved" (every
   * resolved complaint) and "Cancelled" (every cancelled complaint), both kept for about 6 months.
   */
  async export(
    user: SessionUser,
    format: "csv" | "pdf" | "xlsx",
    category?: ComplaintCategory,
    scope: "new" | "all" = "all",
  ): Promise<ExportFile> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    await complaintRepo.purgeExpiredCancelled();
    const visible = (await caretakerComplaintRepo.listByHostel(hostelId, category)).filter((r) => stillShown(r) && wingAllowed(user, r.student.wing));
    const everyone = await Promise.all(visible.map(toStaffDTO));
    const rows = everyone.filter((r) => (scope === "new" ? r.status === "Open" : r.status !== "Resolved" && r.status !== "Cancelled"));
    const filename = `${scope}-complaints-${hostelId}${category ? `-${category.toLowerCase()}` : ""}-${todayISO()}.${format}`;
    const hostelName = (await hostelRepo.findById(hostelId))?.name ?? hostelId;
    const opts = {
      showStatus: scope === "all",
      categories: category ? [category] : undefined,
      ...(scope === "all"
        ? {
            resolved: everyone.filter((r) => r.status === "Resolved"),
            cancelled: everyone.filter((r) => r.status === "Cancelled"),
          }
        : {}),
    };
    if (format === "xlsx") return complaintExportService.xlsx(rows, filename, opts);
    if (format === "csv") return complaintExportService.csv(rows, filename, opts);
    return complaintExportService.pdf(rows, hostelName, filename, { ...opts, title: scope === "new" ? "New" : "New and in process" });
  },
};
