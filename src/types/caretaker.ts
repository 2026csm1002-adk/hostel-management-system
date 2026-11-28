import type { ComplaintCategory, ComplaintStatus, StaffSwapDTO } from "@/types";

/** A complaint as the caretaker sees it: the complaint plus who made it and where they live. */
export type StaffComplaintDTO = {
  id: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  createdAt: string;
  resolvedAt: string | null; // when the complaint was resolved (null while it is not)
  cancelledAt: string | null; // when the student cancelled it (null when not cancelled)
  daysOld: number;
  studentName: string;
  email: string;
  mobileNo: string; // so the caretaker can call the student ("" when not saved)
  wing: string;
  roomNo: string;
  reregisteredFrom: string | null;
};

/** A swap request as the caretaker sees it: the request plus who made it, where they live and how to reach them. */
export type CaretakerSwapDTO = StaffSwapDTO & {
  mobileNo: string; // "" when not saved
  attachmentUrl: string | null; // Google Drive link of the student's document (null: no document, or a dev file)
  caretakerComment: string | null; // the note this caretaker sent with the request to the warden
  hostelWings: string[]; // the wings of the student's hostel (shown as the allowed values of "Assign room")
};

/** The caretaker's "New swap requests" switch: false = students of the hostel cannot send a new swap request. */
export type SwapSettingDTO = { enabled: boolean };
