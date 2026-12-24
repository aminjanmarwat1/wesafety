import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  BookOpen,
  Check,
  Contact,
  FolderKanban,
  KeyRound,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useStudentGroups, useStudentMutations, useStudentOptions } from "@/hooks/useAdminStudents";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  FieldError,
  emptyStudentInput,
  type StudentEnrollment,
  type StudentInput,
} from "@/services/adminStudentsApi";
import { PasswordInput } from "../../auth/PasswordInput";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { passwordStrength } from "../profile/profileMeta";
import { generateTemporaryPassword } from "@/api/team";
import { StudentFieldErrors } from "./studentAdapters";
import { usePasswordPolicy } from "@/hooks/useAccountSettings";
import type { PasswordPolicy } from "@/api/auth";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9\s-]{6,19}$/;
const CNIC = /^\d{5}-\d{7}-\d$/;
const USERNAME = /^[a-z0-9._-]{3,30}$/;
const POSTAL = /^[A-Za-z0-9 -]{3,10}$/;
const NO_GROUP = "__none";

const COUNTRIES = [
  "Pakistan",
  "United Arab Emirates",
  "Saudi Arabia",
  "Qatar",
  "Oman",
  "United Kingdom",
  "Other",
];
const PROVINCES = [
  "Punjab",
  "Sindh",
  "Khyber Pakhtunkhwa",
  "Balochistan",
  "Islamabad Capital Territory",
  "Gilgit-Baltistan",
  "Azad Jammu & Kashmir",
];

type Errors = Record<string, string>;

function validate(input: StudentInput, mode: "create" | "edit", policy: PasswordPolicy): Errors {
  const errors: Errors = {};
  const required = (key: string, value: string, label: string) => {
    if (!value.trim()) errors[key] = `${label} is required.`;
  };
  required("firstName", input.firstName, "First name");
  required("lastName", input.lastName, "Last name");
  if (input.firstName.length > 50) errors["firstName"] = "Keep it under 50 characters.";
  if (input.lastName.length > 50) errors["lastName"] = "Keep it under 50 characters.";

  if (input.dateOfBirth) {
    const dob = new Date(`${input.dateOfBirth}T00:00:00`);
    const age = (Date.now() - dob.getTime()) / (365.25 * 86_400_000);
    if (Number.isNaN(age) || age < 0) errors["dateOfBirth"] = "Enter a date in the past.";
    else if (age < 14) errors["dateOfBirth"] = "Students must be at least 14 years old.";
  }
  if (input.nationalId && input.nationality === "Pakistani" && !CNIC.test(input.nationalId)) {
    errors["nationalId"] = "Use the CNIC format 12345-1234567-1.";
  }

  required("email", input.email, "Email address");
  if (input.email && !EMAIL.test(input.email.trim()))
    errors["email"] = "Enter a valid email address.";
  required("phone", input.phone, "Phone number");
  if (input.phone && !PHONE.test(input.phone.trim()))
    errors["phone"] = "Enter a valid phone number, e.g. +92 300 1234567.";
  if (input.altPhone && !PHONE.test(input.altPhone.trim()))
    errors["altPhone"] = "Enter a valid phone number.";

  required("address.line1", input.address.line1, "Address");
  required("address.city", input.address.city, "City");
  required("address.country", input.address.country, "Country");
  if (input.address.postalCode && !POSTAL.test(input.address.postalCode.trim())) {
    errors["address.postalCode"] = "Enter a valid postal code.";
  }

  if (mode === "create" && input.temporaryPassword) {
    if (passwordStrength(input.temporaryPassword, policy).checks.some((c) => !c.ok))
      errors["temporaryPassword"] = "The password needs to meet all the requirements.";
  }
  if (input.username && !USERNAME.test(input.username)) {
    errors["username"] =
      "3–30 characters: lowercase letters, numbers, dots, dashes or underscores.";
  }

  if (mode === "create") {
    const seen = new Set<string>();
    input.enrollments.forEach((row, index) => {
      if (!row.courseId) errors[`enrollments.${index}`] = "Choose a course or remove this row.";
      else if (seen.has(row.courseId))
        errors[`enrollments.${index}`] = "This course is already listed.";
      seen.add(row.courseId);
    });
  }
  return errors;
}

const fieldId = (key: string) => `sf-${key.replace(/\./g, "-")}`;

function focusField(key: string) {
  const element = document.getElementById(fieldId(key));
  element?.scrollIntoView({ block: "center", behavior: "smooth" });
  element?.focus({ preventScroll: true });
}

// --- Small form building blocks ---------------------------------------------------

function Field({
  name,
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  name: string;
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={fieldId(name)} className="text-xs">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
      {error ? (
        <p
          id={`${fieldId(name)}-error`}
          role="alert"
          className="flex items-center gap-1.5 text-xs font-medium text-destructive"
        >
          <AlertCircle className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

const inputProps = (name: string, error: string | undefined) => ({
  id: fieldId(name),
  "aria-invalid": Boolean(error),
  "aria-describedby": error ? `${fieldId(name)}-error` : undefined,
  className: cn("h-10", error && "border-destructive focus-visible:ring-destructive"),
});

function Section({
  id,
  icon,
  title,
  description,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card"
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          {icon}
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-sm font-semibold text-foreground">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function ChoiceChips<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div id={fieldId(name)} role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-9 rounded-lg border px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            value === option.value
              ? "border-primary/40 bg-primary-soft font-medium text-foreground"
              : "border-border text-muted-foreground hover:bg-surface hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// --- Form ---------------------------------------------------------------------------

const SECTIONS = [
  { id: "personal", label: "Personal information", keys: ["firstName", "lastName"] },
  { id: "contact", label: "Contact information", keys: ["email", "phone"] },
  { id: "address", label: "Address", keys: ["address.line1", "address.city", "address.country"] },
  { id: "account", label: "Account information", keys: [] },
  { id: "group", label: "Student group", keys: [] },
  { id: "enrollment", label: "Course enrollment", keys: [] },
] as const;

/** Which form section an error key belongs to, for the section progress list. */
function sectionOf(key: string): (typeof SECTIONS)[number]["id"] {
  if (key.startsWith("address.")) return "address";
  if (key.startsWith("enrollments.")) return "enrollment";
  if (["email", "phone", "altPhone"].includes(key)) return "contact";
  if (["username", "notes", "temporaryPassword", "status"].includes(key)) return "account";
  return "personal";
}

function readKey(input: StudentInput, key: string) {
  if (key.startsWith("address."))
    return input.address[key.slice(8) as keyof StudentInput["address"]];
  return String(input[key as keyof StudentInput] ?? "");
}

export function StudentForm({
  mode,
  studentId,
  initial,
  existingEnrollments = [],
}: {
  mode: "create" | "edit";
  studentId?: string;
  initial?: StudentInput;
  existingEnrollments?: StudentEnrollment[];
}) {
  const policy = usePasswordPolicy();
  const navigate = useNavigate();
  const { create, update } = useStudentMutations();
  const groups = useStudentGroups();
  const { publishedCourses, openIntakes, coursePrice, courseTitle, intakeLabel } =
    useStudentOptions();
  const start = useRef(initial ?? emptyStudentInput());
  const [values, setValues] = useState<StudentInput>(start.current);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const leaving = useRef(false);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);

  // Server-side field errors arrive while the form is disabled; focus once it's usable.
  useEffect(() => {
    if (pendingFocus && !saving) {
      focusField(pendingFocus);
      setPendingFocus(null);
    }
  }, [pendingFocus, saving]);

  const dirty = JSON.stringify(values) !== JSON.stringify(start.current);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !leaving.current,
    enableBeforeUnload: () => dirty && !leaving.current,
    withResolver: true,
  });

  function set<K extends keyof StudentInput>(key: K, value: StudentInput[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    clearError(key);
  }
  function setAddress(key: keyof StudentInput["address"], value: string) {
    setValues((prev) => ({ ...prev, address: { ...prev.address, [key]: value } }));
    clearError(`address.${key}`);
  }
  function clearError(key: string) {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function save(addAnother: boolean) {
    setFormError(null);
    const nextErrors = validate(values, mode, policy);
    setErrors(nextErrors);
    const firstKey = Object.keys(nextErrors)[0];
    if (firstKey) {
      focusField(firstKey.startsWith("enrollments.") ? `${firstKey}.course` : firstKey);
      toast.error("Please fix the highlighted fields.");
      return;
    }

    setSaving(true);
    try {
      if (mode === "create") {
        const student = await create(values);
        const name = `${student.firstName} ${student.lastName}`;
        if (addAnother) {
          toast.success(`${name} was added (${student.id}).`);
          start.current = { ...emptyStudentInput(), groupId: values.groupId };
          setValues(start.current);
          window.scrollTo({ top: 0, behavior: "smooth" });
          focusField("firstName");
        } else {
          toast.success(`${name} was added (${student.id}).`, {
            description: values.temporaryPassword
              ? "They can sign in with the temporary password and will be asked to change it."
              : "Without a temporary password they can't sign in yet.",
          });
          leaving.current = true;
          await navigate({ to: "/admin/students/$id", params: { id: student.id } });
        }
      } else if (studentId) {
        await update(studentId, values);
        toast.success("Changes saved.");
        leaving.current = true;
        await navigate({ to: "/admin/students/$id", params: { id: studentId } });
      }
    } catch (error) {
      if (error instanceof FieldError) {
        // The API reports every rejected field; enrollment rows map onto their row.
        const raw =
          error instanceof StudentFieldErrors ? error.errors : { [error.field]: error.message };
        const mapped = Object.fromEntries(
          Object.entries(raw).map(([key, message]) => [
            key.replace(/^(enrollments\.\d+)\..*$/, "$1"),
            message,
          ]),
        );
        setErrors(mapped);
        const first = Object.keys(mapped)[0] ?? error.field;
        // Focused by the effect below once the fieldset is enabled again.
        setPendingFocus(first.startsWith("enrollments.") ? `.course` : first);
      } else {
        setFormError(
          error instanceof Error ? error.message : "Something went wrong. Please try again.",
        );
      }
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  const selectedGroup = groups.data?.find((group) => group.id === values.groupId) ?? null;
  const enrollmentTotal = values.enrollments.reduce(
    (sum, row) => sum + coursePrice(row.courseId),
    0,
  );
  const suggestedUsername = values.email.includes("@")
    ? values.email.split("@")[0]!.toLowerCase()
    : "";
  const pakistani = values.address.country === "Pakistan";

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px]"
    >
      <div className="min-w-0 space-y-5">
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {formError}
          </div>
        ) : null}

        <fieldset disabled={saving} className="space-y-5">
          <Section
            id="personal"
            icon={<UserRound className="size-4" />}
            title="Personal information"
            description="Legal name and identity details."
          >
            <Field name="firstName" label="First name" required error={errors["firstName"]}>
              <Input
                {...inputProps("firstName", errors["firstName"])}
                autoComplete="given-name"
                value={values.firstName}
                onChange={(e) => set("firstName", e.target.value)}
                placeholder="Ayesha"
              />
            </Field>
            <Field name="lastName" label="Last name" required error={errors["lastName"]}>
              <Input
                {...inputProps("lastName", errors["lastName"])}
                autoComplete="family-name"
                value={values.lastName}
                onChange={(e) => set("lastName", e.target.value)}
                placeholder="Siddiqui"
              />
            </Field>
            <Field name="dateOfBirth" label="Date of birth" error={errors["dateOfBirth"]}>
              <Input
                {...inputProps("dateOfBirth", errors["dateOfBirth"])}
                type="date"
                autoComplete="bday"
                max={new Date().toISOString().slice(0, 10)}
                value={values.dateOfBirth}
                onChange={(e) => set("dateOfBirth", e.target.value)}
              />
            </Field>
            <Field name="gender" label="Gender" error={undefined}>
              <Select
                value={values.gender}
                onValueChange={(v) => set("gender", v as StudentInput["gender"])}
              >
                <SelectTrigger id={fieldId("gender")} className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                  <SelectItem value="undisclosed">Prefer not to say</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field name="nationality" label="Nationality" error={undefined}>
              <Input
                {...inputProps("nationality", undefined)}
                value={values.nationality}
                onChange={(e) => set("nationality", e.target.value)}
                placeholder="Pakistani"
              />
            </Field>
            <Field
              name="nationalId"
              label={values.nationality === "Pakistani" ? "CNIC" : "National ID / passport"}
              error={errors["nationalId"]}
              hint="Used on certificates and exam registrations."
            >
              <Input
                {...inputProps("nationalId", errors["nationalId"])}
                value={values.nationalId}
                onChange={(e) => set("nationalId", e.target.value)}
                placeholder={
                  values.nationality === "Pakistani" ? "35202-1234567-1" : "Document number"
                }
              />
            </Field>
          </Section>

          <Section
            id="contact"
            icon={<Contact className="size-4" />}
            title="Contact information"
            description="How we reach the student."
          >
            <Field
              name="email"
              label="Email address"
              required
              error={errors["email"]}
              className="sm:col-span-2"
            >
              <Input
                {...inputProps("email", errors["email"])}
                type="email"
                autoComplete="email"
                value={values.email}
                onChange={(e) => set("email", e.target.value)}
                placeholder="name@example.com"
              />
            </Field>
            <Field name="phone" label="Mobile number" required error={errors["phone"]}>
              <Input
                {...inputProps("phone", errors["phone"])}
                type="tel"
                autoComplete="tel"
                value={values.phone}
                onChange={(e) => set("phone", e.target.value)}
                placeholder="+92 300 1234567"
              />
            </Field>
            <Field name="altPhone" label="Alternative number" error={errors["altPhone"]}>
              <Input
                {...inputProps("altPhone", errors["altPhone"])}
                type="tel"
                value={values.altPhone}
                onChange={(e) => set("altPhone", e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <div className="space-y-1.5 sm:col-span-2">
              <p className="text-xs font-medium">Preferred contact method</p>
              <ChoiceChips
                name="preferredContact"
                value={values.preferredContact}
                onChange={(v) => set("preferredContact", v)}
                options={[
                  { value: "email", label: "Email" },
                  { value: "phone", label: "Phone call" },
                  { value: "whatsapp", label: "WhatsApp" },
                ]}
              />
            </div>
          </Section>

          <Section
            id="address"
            icon={<MapPin className="size-4" />}
            title="Address"
            description="Used for invoices and posting certificates."
          >
            <Field
              name="address.line1"
              label="Address line 1"
              required
              error={errors["address.line1"]}
              className="sm:col-span-2"
            >
              <Input
                {...inputProps("address.line1", errors["address.line1"])}
                autoComplete="address-line1"
                value={values.address.line1}
                onChange={(e) => setAddress("line1", e.target.value)}
                placeholder="House 14, Street 7"
              />
            </Field>
            <Field
              name="address.line2"
              label="Address line 2"
              error={undefined}
              className="sm:col-span-2"
            >
              <Input
                {...inputProps("address.line2", undefined)}
                autoComplete="address-line2"
                value={values.address.line2}
                onChange={(e) => setAddress("line2", e.target.value)}
                placeholder="Area or neighbourhood (optional)"
              />
            </Field>
            <Field name="address.city" label="City" required error={errors["address.city"]}>
              <Input
                {...inputProps("address.city", errors["address.city"])}
                autoComplete="address-level2"
                value={values.address.city}
                onChange={(e) => setAddress("city", e.target.value)}
                placeholder="Lahore"
              />
            </Field>
            <Field
              name="address.province"
              label={pakistani ? "Province" : "State / region"}
              error={undefined}
            >
              {pakistani ? (
                <Select
                  value={values.address.province}
                  onValueChange={(v) => setAddress("province", v)}
                >
                  <SelectTrigger id={fieldId("address.province")} className="h-10">
                    <SelectValue placeholder="Select a province" />
                  </SelectTrigger>
                  <SelectContent>
                    {PROVINCES.map((province) => (
                      <SelectItem key={province} value={province}>
                        {province}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  {...inputProps("address.province", undefined)}
                  value={values.address.province}
                  onChange={(e) => setAddress("province", e.target.value)}
                />
              )}
            </Field>
            <Field
              name="address.postalCode"
              label="Postal code"
              error={errors["address.postalCode"]}
            >
              <Input
                {...inputProps("address.postalCode", errors["address.postalCode"])}
                autoComplete="postal-code"
                value={values.address.postalCode}
                onChange={(e) => setAddress("postalCode", e.target.value)}
                placeholder="54000"
              />
            </Field>
            <Field
              name="address.country"
              label="Country"
              required
              error={errors["address.country"]}
            >
              <Select
                value={values.address.country}
                onValueChange={(v) => {
                  setAddress("country", v);
                  setAddress("province", "");
                }}
              >
                <SelectTrigger
                  id={fieldId("address.country")}
                  className="h-10"
                  aria-invalid={Boolean(errors["address.country"])}
                >
                  <SelectValue placeholder="Select a country" />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map((country) => (
                    <SelectItem key={country} value={country}>
                      {country}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </Section>

          <Section
            id="account"
            icon={<KeyRound className="size-4" />}
            title="Account information"
            description="Learner portal sign-in and status."
          >
            <Field
              name="username"
              label="Username"
              error={errors["username"]}
              hint={
                !values.username && suggestedUsername
                  ? `Leave blank to use "${suggestedUsername}".`
                  : "Used to sign in alongside their email."
              }
            >
              <Input
                {...inputProps("username", errors["username"])}
                autoComplete="off"
                value={values.username}
                onChange={(e) => set("username", e.target.value.toLowerCase())}
                placeholder={suggestedUsername || "e.g. ayesha.siddiqui"}
              />
            </Field>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Account status</p>
              <ChoiceChips
                name="status"
                value={values.status}
                onChange={(v) => set("status", v)}
                options={[
                  { value: "active", label: "Active" },
                  { value: "inactive", label: "Inactive" },
                  { value: "suspended", label: "Suspended" },
                  { value: "pending", label: "Pending" },
                ]}
              />
            </div>
            {mode === "create" ? (
              <Field
                name="temporaryPassword"
                label="Temporary password"
                error={errors["temporaryPassword"]}
                hint="Optional. Lets the student sign in — they must choose a new password first."
                className="sm:col-span-2"
              >
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <PasswordInput
                      id={fieldId("temporaryPassword")}
                      label=""
                      autoComplete="new-password"
                      placeholder="Leave blank to set one later"
                      value={values.temporaryPassword ?? ""}
                      onChange={(e) => set("temporaryPassword", e.target.value)}
                      aria-invalid={Boolean(errors["temporaryPassword"])}
                      className="h-10"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10"
                    onClick={() => set("temporaryPassword", generateTemporaryPassword())}
                  >
                    Generate
                  </Button>
                </div>
              </Field>
            ) : null}
            {mode === "create" ? (
              <label
                htmlFor="sf-sendWelcome"
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-surface sm:col-span-2"
              >
                <Checkbox
                  id="sf-sendWelcome"
                  checked={values.sendWelcome}
                  onCheckedChange={(v) => set("sendWelcome", v === true)}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium">Send welcome email</span>
                  <span className="block text-xs text-muted-foreground">
                    Email sending isn't set up yet — share the temporary password with the student
                    instead.
                  </span>
                </span>
              </label>
            ) : null}
            <Field
              name="notes"
              label="Internal notes"
              error={undefined}
              hint="Visible to Admins only."
              className="sm:col-span-2"
            >
              <Textarea
                id={fieldId("notes")}
                rows={3}
                value={values.notes}
                onChange={(e) => set("notes", e.target.value)}
                placeholder="e.g. Company-sponsored, invoice Engro HR"
              />
            </Field>
          </Section>

          <Section
            id="group"
            icon={<FolderKanban className="size-4" />}
            title="Student group"
            description="Groups organise cohorts, corporate batches and scholarships."
          >
            <Field
              name="groupId"
              label="Group"
              error={undefined}
              hint={selectedGroup?.description ?? undefined}
            >
              <Select
                value={values.groupId ?? NO_GROUP}
                onValueChange={(v) => set("groupId", v === NO_GROUP ? null : v)}
                disabled={groups.loading}
              >
                <SelectTrigger id={fieldId("groupId")} className="h-10">
                  <SelectValue
                    placeholder={groups.loading ? "Loading groups…" : "Select a group"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_GROUP}>No group</SelectItem>
                  {groups.data?.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name} ({group.memberCount})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="flex items-end">
              <Link
                to="/admin/students/groups"
                className="rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                Manage groups
              </Link>
            </div>
          </Section>

          <section
            id="enrollment"
            aria-labelledby="enrollment-title"
            className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card"
          >
            <div className="flex items-start gap-3 border-b border-border px-5 py-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <BookOpen className="size-4" />
              </span>
              <div>
                <h2 id="enrollment-title" className="text-sm font-semibold text-foreground">
                  Course enrollment
                </h2>
                <p className="text-xs text-muted-foreground">
                  {mode === "create"
                    ? "Optional — enroll the student straight away."
                    : "Manage enrollments from the student profile."}
                </p>
              </div>
            </div>
            <div className="space-y-3 p-5">
              {mode === "edit" ? (
                existingEnrollments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Not enrolled in any courses yet.</p>
                ) : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {existingEnrollments.map((enrollment) => (
                      <li
                        key={enrollment.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {courseTitle(enrollment.courseId)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {intakeLabel(enrollment.intake)}
                          </span>
                        </span>
                        <StatusBadge status={enrollment.status} />
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <>
                  {values.enrollments.map((row, index) => {
                    const error = errors[`enrollments.${index}`];
                    return (
                      <div key={index} className="rounded-lg border border-border p-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end">
                          <div className="space-y-1.5">
                            <Label
                              htmlFor={fieldId(`enrollments.${index}.course`)}
                              className="text-xs"
                            >
                              Course
                            </Label>
                            <Select
                              value={row.courseId}
                              onValueChange={(courseId) => {
                                set(
                                  "enrollments",
                                  values.enrollments.map((r, i) =>
                                    i === index ? { ...r, courseId } : r,
                                  ),
                                );
                                clearError(`enrollments.${index}`);
                              }}
                            >
                              <SelectTrigger
                                id={fieldId(`enrollments.${index}.course`)}
                                className={cn("h-10", error && "border-destructive")}
                                aria-invalid={Boolean(error)}
                              >
                                <SelectValue placeholder="Select a course" />
                              </SelectTrigger>
                              <SelectContent>
                                {publishedCourses.map((course) => (
                                  <SelectItem key={course.id} value={course.id}>
                                    {course.title} ·{" "}
                                    {formatCurrency(course.price, { compact: true })}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5">
                            <Label
                              htmlFor={fieldId(`enrollments.${index}.intake`)}
                              className="text-xs"
                            >
                              Intake
                            </Label>
                            <Select
                              value={row.intake}
                              onValueChange={(intake) =>
                                set(
                                  "enrollments",
                                  values.enrollments.map((r, i) =>
                                    i === index ? { ...r, intake } : r,
                                  ),
                                )
                              }
                            >
                              <SelectTrigger
                                id={fieldId(`enrollments.${index}.intake`)}
                                className="h-10"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {openIntakes.map((intake) => (
                                  <SelectItem key={intake.id} value={intake.id}>
                                    {intake.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-10 text-muted-foreground hover:text-destructive"
                            aria-label={`Remove course ${index + 1}`}
                            onClick={() => {
                              set(
                                "enrollments",
                                values.enrollments.filter((_, i) => i !== index),
                              );
                              setErrors((prev) =>
                                Object.fromEntries(
                                  Object.entries(prev).filter(
                                    ([key]) => !key.startsWith("enrollments."),
                                  ),
                                ),
                              );
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                        {error ? (
                          <p
                            role="alert"
                            className="mt-2 flex items-center gap-1.5 text-xs font-medium text-destructive"
                          >
                            <AlertCircle className="size-3.5 shrink-0" />
                            {error}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={values.enrollments.length >= publishedCourses.length}
                      onClick={() =>
                        set("enrollments", [
                          ...values.enrollments,
                          { courseId: "", intake: openIntakes[0]?.id ?? "" },
                        ])
                      }
                    >
                      <Plus className="size-4" />
                      {values.enrollments.length === 0
                        ? "Enroll in a course"
                        : "Add another course"}
                    </Button>
                    {enrollmentTotal > 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Course fees:{" "}
                        <span className="font-semibold text-foreground">
                          {formatCurrency(enrollmentTotal)}
                        </span>
                      </p>
                    ) : null}
                  </div>
                </>
              )}
            </div>
          </section>
        </fieldset>
      </div>

      {/* Sticky summary: section progress + actions */}
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-xl border border-border bg-card p-4 shadow-card">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Sections
          </p>
          <ol className="mb-4 space-y-0.5">
            {SECTIONS.map((section) => {
              const hasError = Object.keys(errors).some((key) => sectionOf(key) === section.id);
              const complete =
                section.keys.length > 0 &&
                section.keys.every((key) => readKey(values, key).trim() !== "");
              return (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        "grid size-4 shrink-0 place-items-center rounded-full border",
                        hasError
                          ? "border-destructive bg-destructive text-destructive-foreground"
                          : complete
                            ? "border-success bg-success text-success-foreground"
                            : "border-border",
                      )}
                      aria-hidden="true"
                    >
                      {hasError ? (
                        <span className="text-[10px] font-bold">!</span>
                      ) : complete ? (
                        <Check className="size-3" />
                      ) : null}
                    </span>
                    {section.label}
                  </a>
                </li>
              );
            })}
          </ol>
          <div className="space-y-2">
            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {mode === "create" ? "Add student" : "Save changes"}
            </Button>
            {mode === "create" ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={saving}
                onClick={() => void save(true)}
              >
                Save &amp; add another
              </Button>
            ) : null}
            <Button asChild type="button" variant="ghost" className="w-full">
              {mode === "edit" && studentId ? (
                <Link to="/admin/students/$id" params={{ id: studentId }}>
                  Cancel
                </Link>
              ) : (
                <Link to="/admin/students">Cancel</Link>
              )}
            </Button>
          </div>
          <p className="mt-3 text-center text-[11px] text-muted-foreground">
            <span className="text-destructive">*</span> Required fields
          </p>
        </div>
      </aside>

      <ConfirmDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.status === "blocked") blocker.reset();
        }}
        title="Discard unsaved changes?"
        description="You've made changes that haven't been saved. If you leave now, they'll be lost."
        confirmLabel="Discard changes"
        destructive
        onConfirm={async () => {
          if (blocker.status === "blocked") blocker.proceed();
        }}
      />
    </form>
  );
}
