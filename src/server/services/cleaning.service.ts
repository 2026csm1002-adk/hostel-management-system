import {
  BOOKING_MAX_DAYS_AHEAD,
  BOOKING_MIN_DAYS_AHEAD,
  MAX_ROOMS_PER_SLOT,
} from "@/lib/constants";
import {
  canCancelCleaning,
  formatDateLabel,
  isValidISODate,
  isWithinBookingWindow,
  slotLabel,
  todayISO,
} from "@/lib/dates";
import { slotGroupOf } from "@/lib/hostels";
import { loadCatalog } from "@/server/services/hostel-catalog.service";
import { floorFromRoom, floorLabel } from "@/lib/room";
import type { BookingInput, FeedbackInput } from "@/lib/validators/cleaning.schema";
import type { CleaningBookingRow } from "@/server/db/memory-store";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { cleaningBookingRepo } from "@/server/repositories/cleaning-booking.repo";
import { profileService } from "@/server/services/profile.service";
import { slotScheduleService } from "@/server/services/slot-schedule.service";
import type {
  CleaningBookingDTO,
  SlotAvailability,
} from "@/types";

const WINDOW_MESSAGE =
  BOOKING_MIN_DAYS_AHEAD === 1
    ? `Cleaning can be booked only for the next ${BOOKING_MAX_DAYS_AHEAD} days, starting tomorrow.`
    : `Cleaning can be booked only ${BOOKING_MIN_DAYS_AHEAD} to ${BOOKING_MAX_DAYS_AHEAD} days ahead.`;

function alreadyBookedToday(date: string, slotStart?: string): ConflictError {
  const where = slotStart ? ` (${slotLabel(slotStart)})` : "";

  return new ConflictError(
    `You have already booked a cleaning slot on ${formatDateLabel(date)}${where}. Only one slot can be booked per day.`,
  );
}

function assertBookable(date: string) {
  if (!isValidISODate(date) || !isWithinBookingWindow(date)) {
    throw new ValidationError(WINDOW_MESSAGE);
  }
}

/** The floor of the student's room. Only fails for an old profile whose room no longer fits its hostel. */
async function studentFloor(student: {
  roomNo: string;
  hostelId: string;
}): Promise<number> {
  const floor = floorFromRoom(await loadCatalog(), student.roomNo, student.hostelId);

  if (floor === null) {
    throw new ValidationError(
      "Please correct your room number in your profile.",
    );
  }

  return floor;
}

function toDTO(
  row: CleaningBookingRow,
  wing: string,
): CleaningBookingDTO {
  return {
    id: row.bookingId,
    date: row.bookingDate,
    slotStart: row.slotStart,
    label: slotLabel(row.slotStart),
    floor: row.floor,
    floorLabel: floorLabel(row.floor),
    wing,
    roomNo: row.roomNo,
    seat: row.seat,
    status: row.status as CleaningBookingDTO["status"],
    canCancel: row.status === "Confirmed" && canCancelCleaning(row.bookingDate),
    feedback: row.feedback ?? null,
    // Feedback can be written from the cleaning day on (when the booking can no longer be cancelled), once.
    canGiveFeedback: !row.feedback && row.bookingDate <= todayISO(),
  };
}


export const cleaningService = {
  /**
   * The open slots (the supervisor's schedule for that day) of the student's own floor in their own wing (T6: all wings share), with how many
   * of the 3 seats are taken.
   */
  async getAvailability(
    email: string,
    date: string,
  ): Promise<SlotAvailability[]> {
    const student = await profileService.requireProfile(email);

    assertBookable(date);

    const floor = await studentFloor(student);

    // A student may hold only one slot per day, so once they have one the other slots are closed to them.
    const dayBooked =
      (await cleaningBookingRepo.findByStudentAndDate(
        student.studentId,
        date,
      )) !== undefined;

    const rows = await cleaningBookingRepo.listForDay(
      student.hostelId,
      slotGroupOf(await loadCatalog(), student.hostelId, student.wing),
      floor,
      date,
    );

    const open = await slotScheduleService.slotsFor(student.hostelId, date);

    return open.map((slotStart) => {
      const inSlot = rows.filter(
        (r) => r.slotStart === slotStart,
      );

      return {
        slotStart,
        label: slotLabel(slotStart),
        filled: inSlot.length,
        capacity: MAX_ROOMS_PER_SLOT,
        status:
          inSlot.length >= MAX_ROOMS_PER_SLOT
            ? "Full"
            : "Available",
        bookedByMe: inSlot.some(
          (r) => r.roomNo === student.roomNo,
        ),
        dayBooked,
      };
    });
  },

  async bookSlot(
    email: string,
    input: BookingInput,
  ): Promise<CleaningBookingDTO> {
    const student = await profileService.requireProfile(email);

    assertBookable(input.date);

    const floor = await studentFloor(student);

    // Only slots the supervisor has opened for that day can be booked.
    if (!(await slotScheduleService.slotsFor(student.hostelId, input.date)).includes(input.slotStart)) {
      throw new ValidationError(`${slotLabel(input.slotStart)} is not open for cleaning on ${formatDateLabel(input.date)}. Please pick another slot.`);
    }

    const duplicate = await cleaningBookingRepo.findByRoomAndSlot(
      student.hostelId,
      student.roomNo,
      input.date,
      input.slotStart,
    );

    if (duplicate) {
      throw new ConflictError(
        "Your room already has a booking in this slot.",
      );
    }

    // One cleaning slot per person per day (checked again inside the repository, so two quick clicks cannot both succeed).
    const mine = await cleaningBookingRepo.findByStudentAndDate(
      student.studentId,
      input.date,
    );

    if (mine) {
      throw alreadyBookedToday(mine.bookingDate, mine.slotStart);
    }

    // Never "count, then insert": the repository takes the seat in one step.
    const result = await cleaningBookingRepo.insertWithLowestFreeSeat({
      studentId: student.studentId,
      hostelId: student.hostelId,
      slotGroup: slotGroupOf(await loadCatalog(), student.hostelId, student.wing),
      wing: student.wing.trim().toUpperCase(),
      floor,
      roomNo: student.roomNo,
      bookingDate: input.date,
      slotStart: input.slotStart,
    });

    if (!result.ok) {
      if (result.reason === "student-has-booking") {
        throw alreadyBookedToday(input.date);
      }

      throw new ConflictError(
        "This slot is full. Please pick another one.",
      );
    }

    return toDTO(result.row, student.wing);
  },

  /**
   * Cancel (delete) one of my bookings. Allowed until 11:59 PM of the day before the booking date.
   * The row is removed from the database, not marked as cancelled, so the seat is free again at once.
   */
  async cancel(email: string, bookingId: string): Promise<void> {
    const student = await profileService.requireProfile(email);
    const row = await cleaningBookingRepo.findById(bookingId);

    // Someone else's booking looks the same as one that does not exist.
    if (!row || row.studentId !== student.studentId) {
      throw new NotFoundError("Booking not found.");
    }

    if (row.status !== "Confirmed") {
      throw new ConflictError("This cleaning has already been done, so it cannot be cancelled.");
    }

    if (!canCancelCleaning(row.bookingDate)) {
      throw new ValidationError(
        `A booking can be cancelled only until 11:59 PM on the day before the cleaning (${formatDateLabel(row.bookingDate)}).`,
      );
    }

    const deleted = await cleaningBookingRepo.deleteConfirmed(row.bookingId, student.studentId);

    if (!deleted) {
      throw new ConflictError("This booking was already cancelled.");
    }
  },

  /** The student's feedback on one of their cleanings: from the cleaning day on, one message per booking. */
  async giveFeedback(email: string, bookingId: string, input: FeedbackInput): Promise<CleaningBookingDTO> {
    const student = await profileService.requireProfile(email);
    const row = await cleaningBookingRepo.findById(bookingId);

    // Someone else's booking looks the same as one that does not exist.
    if (!row || row.studentId !== student.studentId) {
      throw new NotFoundError("Booking not found.");
    }
    if (row.bookingDate > todayISO()) {
      throw new ValidationError(`You can give feedback from the day of the cleaning (${formatDateLabel(row.bookingDate)}).`);
    }
    if (row.feedback) {
      throw new ConflictError("You have already given feedback for this cleaning.");
    }

    const saved = await cleaningBookingRepo.setFeedback(row.bookingId, student.studentId, input.message.trim(), new Date().toISOString());
    if (!saved) throw new ConflictError("You have already given feedback for this cleaning.");

    const fresh = await cleaningBookingRepo.findById(row.bookingId);
    return toDTO(fresh ?? row, student.wing);
  },

  /** My bookings, soonest first. Empty (not an error) while there is no profile. */
  async listMine(email: string): Promise<CleaningBookingDTO[]> {
    await cleaningBookingRepo.purgeExpired(); // older than 6 months: deleted
    const profile = await profileService.getProfile(email);

    if (!profile) return [];

    const rows = await cleaningBookingRepo.listByStudent(
      profile.studentId,
    );

    return rows
      .sort((a, b) =>
        (a.bookingDate + a.slotStart).localeCompare(
          b.bookingDate + b.slotStart,
        ),
      )
      .map((row) => toDTO(row, profile.wing));
  },
};