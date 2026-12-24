import type { ImportRowResult } from "@/api/students";

/**
 * Minimal RFC 4180 CSV parser: quoted fields, escaped quotes, CRLF/LF, BOM. Used only to
 * show the headers and sample values for column mapping — the API parses and validates
 * the file itself.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((value) => value.trim() !== ""));
}

export type TargetField =
  | "firstName"
  | "lastName"
  | "fullName"
  | "email"
  | "phone"
  | "city"
  | "country"
  | "group"
  | "course";

export const TARGETS: { key: TargetField; label: string; hint: string; aliases: string[] }[] = [
  {
    key: "firstName",
    label: "First name",
    hint: "Required unless Full name is mapped",
    aliases: ["first name", "firstname", "first", "given name"],
  },
  {
    key: "lastName",
    label: "Last name",
    hint: "Required unless Full name is mapped",
    aliases: ["last name", "lastname", "surname", "family name"],
  },
  {
    key: "fullName",
    label: "Full name",
    hint: "Split into first and last name",
    aliases: ["name", "full name", "fullname", "student name", "student"],
  },
  {
    key: "email",
    label: "Email",
    hint: "Required",
    aliases: ["email", "email address", "e-mail", "mail"],
  },
  {
    key: "phone",
    label: "Phone",
    hint: "Optional",
    aliases: ["phone", "mobile", "phone number", "contact", "cell"],
  },
  { key: "city", label: "City", hint: "Optional", aliases: ["city", "town"] },
  {
    key: "country",
    label: "Country",
    hint: "Defaults to Pakistan",
    aliases: ["country", "nation"],
  },
  {
    key: "group",
    label: "Group",
    hint: "Matched to an existing group name",
    aliases: ["group", "student group", "cohort", "batch"],
  },
  {
    key: "course",
    label: "Course",
    hint: "Course name — enrolls in the next intake",
    aliases: ["course", "program", "programme", "course name"],
  },
];

export type Mapping = Record<TargetField, number>;

const normalize = (value: string) =>
  value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");

export function autoMap(headers: string[]): Mapping {
  const mapping = Object.fromEntries(TARGETS.map((t) => [t.key, -1])) as Mapping;
  const used = new Set<number>();
  for (const target of TARGETS) {
    const index = headers.findIndex(
      (header, i) => !used.has(i) && target.aliases.includes(normalize(header)),
    );
    if (index >= 0) {
      mapping[target.key] = index;
      used.add(index);
    }
  }
  return mapping;
}

export function mappingProblems(mapping: Mapping): string[] {
  const problems: string[] = [];
  if (mapping.email < 0) problems.push("Map a column to Email.");
  const hasNames = mapping.firstName >= 0 && mapping.lastName >= 0;
  if (!hasNames && mapping.fullName < 0)
    problems.push("Map First name and Last name, or map Full name.");
  const used = Object.values(mapping).filter((index) => index >= 0);
  if (new Set(used).size !== used.length)
    problems.push("Each column can only be mapped to one field.");
  return problems;
}

/** The column mapping as the API expects it (unmapped fields left out). */
export function toApiMapping(mapping: Mapping): Partial<Record<TargetField, number>> {
  return Object.fromEntries(Object.entries(mapping).filter(([, index]) => index >= 0));
}

/** A preview row from the API (POST /api/students/import with dryRun). */
export interface PreviewRow {
  line: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  groupLabel: string;
  courseLabel: string;
  issues: string[];
  status: "valid" | "invalid" | "duplicate" | "imported";
  /** Can be imported (warnings allowed, errors not). */
  ok: boolean;
}

export function toPreviewRow(row: ImportRowResult): PreviewRow {
  return {
    line: row.line,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phone: row.phone,
    city: row.city,
    country: row.country,
    groupLabel: row.group ?? "",
    courseLabel: row.course ?? "",
    issues: [...row.errors, ...row.warnings],
    status: row.status,
    ok: row.status === "valid" || row.status === "imported",
  };
}
