import type { Course } from "@/types";
import type { EditMode } from "@/lib/profile-edit";

/** One line of the caretaker's student sheet. The columns appear in this order. */
export type StudentSheetRow = {
  studentId: string; // the roll number
  name: string;
  rollNo: string;
  email: string;
  batch: string;
  wing: string;
  roomNo: string;
  course: Course;
  mobileNo: string; // "" when not saved
};

export type StudentSheetDTO = {
  hostelName: string;
  rows: StudentSheetRow[];
  wings: string[]; // the wings of this hostel, for the wing dropdown
  batches: string[]; // the batches that have students in this hostel, to pick from
  editWindow: { mode: EditMode; batches: string[] };
};
