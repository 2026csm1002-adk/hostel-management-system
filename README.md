# Caretaker can edit a student's wing and room number

Not run: no npm or network was available. Run `npx tsc --noEmit` and `npm test` and send me any errors.

## Copy these over your project (built on top of hms-unique-mobile-students-sheet)
- src/lib/validators/students-sheet.schema.ts  (adds studentEditSchema)
- src/types/students-sheet.ts                  (adds `wings`)
- src/server/repositories/student.repo.ts      (adds updateRoom)
- src/server/services/students-sheet.service.ts (adds updateDetails; `get` also returns the wing list)
- src/app/api/caretaker/students/[id]/route.ts (PATCH now accepts mobileNo, wing, roomNo)
- src/components/caretaker/StudentsSheet.tsx   (Edit on a row: wing dropdown, room box, mobile box)
- tests/integration/students-sheet-edit.test.ts and tests/integration/swap-helper.ts (new)

No database change.

## Rules
- The new wing and room get the same checks as a room assigned in a swap: wing exists, room fits the numbering and the floors of the wing, inside the Hostel detail ranges and not a room kept back from students.
- Refused while the student has an open swap request or an upcoming cleaning booking (both point at the old room).
- Only students of the caretaker's own hostel.

## Room swap (already in your students-sheet zip, not repeated here)
After the warden accepts, the caretaker picks the wing from a dropdown and types the room number; it is stored as e.g. SE-294.
When the student accepts the room, their wing and room are updated (respondToRoom in swap-request.repo.ts).
This only works once the six "needs-merge" edits from that zip's README are done by hand
(types, assignRoomSchema `wing`, AssignRoomForm, SwapQueue). Do those if the dropdown is not showing yet.
