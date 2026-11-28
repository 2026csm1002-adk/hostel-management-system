// Data shapes of the caretaker's "Hostel detail" section. Room numbers travel as text, as typed in the boxes.

export type FloorDetailDTO = {
  floor: number; // 0 = ground floor
  label: string; // "Ground floor", "1st floor", ...
  roomStart: string; // "" = no limit
  roomEnd: string;
  notForStudents: string; // "205, 211"
};

export type WingDetailDTO = { wing: string; floors: FloorDetailDTO[] };

export type HostelDetailDTO = {
  hostelId: string;
  hostelName: string;
  roomHint: string; // how the rooms of this hostel are numbered
  wings: WingDetailDTO[];
};
