/**
 * Course intakes ("YYYY-MM"), shared by Courses and Enrollments.
 *
 * Mirrors `api/app/Helpers/Intakes.php` — the server validates intakes against its own list, so
 * add a new intake in both places.
 */
export const INTAKES = [
  { id: "2026-07", label: "July 2026" },
  { id: "2026-09", label: "September 2026" },
  { id: "2026-10", label: "October 2026" },
  { id: "2026-11", label: "November 2026" },
  { id: "2027-01", label: "January 2027" },
];

/** Intakes that are still open for new enrollments. */
export const OPEN_INTAKES = INTAKES.filter((intake) => intake.id >= "2026-10");

export function intakeLabel(id: string) {
  return INTAKES.find((intake) => intake.id === id)?.label ?? id;
}
