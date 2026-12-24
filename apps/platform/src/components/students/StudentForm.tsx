import { useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Calendar,
  Check,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Shield,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiError, errorMessage } from "@/api/client";
import type { ApiStudent, StudentAccountStatus, StudentPayload } from "@/api/students";
import { generateTemporaryPassword } from "@/api/team";
import { useStudentActions, useStudentFormOptions } from "@/hooks/useStudents";
import { PasswordInput } from "../auth/PasswordInput";
import { resizePhoto } from "../student/profile/photo";

const NO_GROUP = "__none";
const NO_COURSE = "__none";

type FormErrors = Partial<
  Record<
    | "firstName"
    | "lastName"
    | "email"
    | "phone"
    | "city"
    | "address"
    | "dateOfBirth"
    | "photo"
    | "studentId"
    | "studentGroup"
    | "temporaryPassword"
    | "notes"
    | "course"
    | "status",
    string
  >
>;

interface StudentFormProps {
  /** The student being edited (from GET /api/students/{id}). */
  initialData?: ApiStudent | null;
  isEditing?: boolean;
}

function FieldError({ message }: { message: string | undefined }) {
  return message ? (
    <p role="alert" className="text-xs text-destructive">
      {message}
    </p>
  ) : null;
}

/** Create / edit a student through the Core PHP API; the API re-validates everything. */
export function StudentForm({ initialData, isEditing = false }: StudentFormProps) {
  const navigate = useNavigate();
  const { create, update } = useStudentActions();
  const options = useStudentFormOptions();
  const photoInput = useRef<HTMLInputElement>(null);
  const s = initialData;

  // Personal
  const [firstName, setFirstName] = useState(s?.firstName ?? "");
  const [lastName, setLastName] = useState(s?.lastName ?? "");
  const [email, setEmail] = useState(s?.email ?? "");
  const [phone, setPhone] = useState(s?.phone ?? "");
  const [dateOfBirth, setDateOfBirth] = useState(s?.dateOfBirth ?? "");
  const [gender, setGender] = useState<string>(s?.gender ?? "undisclosed");
  const [photo, setPhoto] = useState<string | null>(s?.photo ?? null);

  // Address
  const [country, setCountry] = useState(s?.address.country || "Pakistan");
  const [city, setCity] = useState(s?.address.city ?? "");
  const [address, setAddress] = useState(s?.address.line1 ?? "");

  // Account
  const [studentId, setStudentId] = useState(s?.id ?? "");
  const [status, setStatus] = useState<StudentAccountStatus>(s?.status ?? "active");
  const [studentGroup, setStudentGroup] = useState(s?.groupId ?? NO_GROUP);
  const [bio, setBio] = useState(s?.notes ?? "");
  const [temporaryPassword, setTemporaryPassword] = useState("");

  // Course enrollment (create only)
  const [selectedCourse, setSelectedCourse] = useState(NO_COURSE);
  const [intake, setIntake] = useState("");

  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const clear = (key: keyof FormErrors) =>
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  function validate() {
    const errs: FormErrors = {};
    if (!firstName.trim()) errs.firstName = "First name is required.";
    if (!lastName.trim()) errs.lastName = "Last name is required.";
    if (!email.trim()) errs.email = "Email is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      errs.email = "Please enter a valid email address.";
    if (!phone.trim()) errs.phone = "Phone number is required.";
    if (!city.trim()) errs.city = "City is required.";
    if (!isEditing && studentId && !/^STU-\d{4,8}$/.test(studentId.trim()))
      errs.studentId = "Use the format STU-12345, or leave it blank.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try {
      setPhoto(await resizePhoto(file));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "We couldn't use that image.");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) {
      toast.error("Please fill in all required fields.");
      return;
    }
    const intakeId = intake || options.data?.intakes.find((i) => i.id >= "2026-10")?.id || "";
    const body: StudentPayload = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      dateOfBirth,
      gender: gender as Exclude<StudentPayload["gender"], undefined>,
      address: {
        line1: address.trim(),
        line2: s?.address.line2 ?? "",
        city: city.trim(),
        province: s?.address.province ?? "",
        postalCode: s?.address.postalCode ?? "",
        country,
      },
      status,
      groupId: studentGroup === NO_GROUP ? null : studentGroup,
      notes: bio.trim(),
      photo,
      ...(isEditing
        ? {
            // Keep the fields this form doesn't show.
            altPhone: s?.altPhone ?? "",
            nationalId: s?.nationalId ?? "",
            nationality: s?.nationality ?? "",
            preferredContact: s?.preferredContact ?? "email",
            username: s?.username ?? "",
            studentType: s?.studentType ?? "individual",
          }
        : {
            learnerNumber: studentId.trim().toUpperCase(),
            temporaryPassword,
            enrollments:
              selectedCourse === NO_COURSE ? [] : [{ courseId: selectedCourse, intake: intakeId }],
          }),
    };

    setSubmitting(true);
    try {
      if (isEditing && s) {
        const saved = await update(s.id, body);
        toast.success("Changes saved successfully", {
          description: `Student ${saved.name} (${saved.id}) has been updated.`,
        });
        await navigate({ to: "/students/$id", params: { id: saved.id } });
      } else {
        const created = await create(body);
        toast.success("Student created successfully", {
          description: `${created.name} has been registered with ID ${created.id}.`,
        });
        await navigate({ to: "/students/$id", params: { id: created.id } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        // Map API field names onto this form's fields.
        const mapped: FormErrors = {};
        for (const [key, message] of Object.entries(err.errors)) {
          const field =
            key === "address.city"
              ? "city"
              : key === "address.line1"
                ? "address"
                : key === "learnerNumber"
                  ? "studentId"
                  : key === "groupId"
                    ? "studentGroup"
                    : key.startsWith("enrollments")
                      ? "course"
                      : key;
          mapped[field as keyof FormErrors] = message;
        }
        setErrors(mapped);
        toast.error(Object.values(mapped)[0] ?? err.message);
      } else {
        toast.error(errorMessage(err, "Couldn't save the student. Please try again."));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6 max-w-4xl pb-12">
      {/* SECTION 1: Personal Information */}
      <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
            <User className="size-4.5" />
          </span>
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Section 1: Personal Information
            </h3>
            <p className="text-xs text-muted-foreground">
              Student personal details, identification, and profile identity.
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="firstName" className="text-xs font-medium">
              First Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="firstName"
              placeholder="e.g. Muhammad"
              value={firstName}
              aria-invalid={Boolean(errors.firstName)}
              onChange={(e) => {
                setFirstName(e.target.value);
                clear("firstName");
              }}
              className="h-10"
            />
            <FieldError message={errors.firstName} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lastName" className="text-xs font-medium">
              Last Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="lastName"
              placeholder="e.g. Ali"
              value={lastName}
              aria-invalid={Boolean(errors.lastName)}
              onChange={(e) => {
                setLastName(e.target.value);
                clear("lastName");
              }}
              className="h-10"
            />
            <FieldError message={errors.lastName} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-medium">
              Work / Personal Email <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="name@example.com"
                value={email}
                aria-invalid={Boolean(errors.email)}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clear("email");
                }}
                className="h-10 pl-9"
              />
            </div>
            <FieldError message={errors.email} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone" className="text-xs font-medium">
              Phone Number <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="phone"
                placeholder="+92 301 5543210"
                value={phone}
                aria-invalid={Boolean(errors.phone)}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clear("phone");
                }}
                className="h-10 pl-9"
              />
            </div>
            <FieldError message={errors.phone} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dob" className="text-xs font-medium">
              Date of Birth
            </Label>
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="dob"
                type="date"
                value={dateOfBirth}
                onChange={(e) => {
                  setDateOfBirth(e.target.value);
                  clear("dateOfBirth");
                }}
                className="h-10 pl-9"
              />
            </div>
            <FieldError message={errors.dateOfBirth} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="gender" className="text-xs font-medium">
              Gender
            </Label>
            <Select value={gender} onValueChange={setGender}>
              <SelectTrigger id="gender" className="h-10">
                <SelectValue placeholder="Select gender" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="male">Male</SelectItem>
                <SelectItem value="female">Female</SelectItem>
                <SelectItem value="other">Other</SelectItem>
                <SelectItem value="undisclosed">Prefer not to say</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Profile Photo */}
        <div className="space-y-1.5 pt-2">
          <Label className="text-xs font-medium">Profile Photo</Label>
          <div className="flex items-center gap-4 rounded-xl border border-dashed border-border p-4 bg-surface/30">
            <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-secondary text-base font-bold text-secondary-foreground border border-border">
              {photo ? (
                <img src={photo} alt="" className="size-full object-cover" />
              ) : firstName ? (
                firstName[0]?.toUpperCase()
              ) : (
                "ST"
              )}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    void onPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => photoInput.current?.click()}
                >
                  <Upload className="mr-1.5 size-3.5" />
                  {photo ? "Change Photo" : "Upload Photo"}
                </Button>
                {photo ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setPhoto(null)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" />
                    Remove
                  </Button>
                ) : null}
                <span className="text-xs text-muted-foreground">PNG, JPG or WebP</span>
              </div>
              <FieldError message={errors.photo} />
              <p className="text-[11px] text-muted-foreground">
                An official headshot is recommended for digital credential verification.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: Address */}
      <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
            <MapPin className="size-4.5" />
          </span>
          <div>
            <h3 className="text-base font-semibold text-foreground">Section 2: Address</h3>
            <p className="text-xs text-muted-foreground">
              Location details for invoicing, logistics, and localized examination centres.
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="country" className="text-xs font-medium">
              Country
            </Label>
            <Select value={country} onValueChange={setCountry}>
              <SelectTrigger id="country" className="h-10">
                <SelectValue placeholder="Select country" />
              </SelectTrigger>
              <SelectContent>
                {[
                  "Pakistan",
                  "United Arab Emirates",
                  "Saudi Arabia",
                  "Qatar",
                  "Oman",
                  "United Kingdom",
                  "Other",
                ].map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="city" className="text-xs font-medium">
              City <span className="text-destructive">*</span>
            </Label>
            <Input
              id="city"
              placeholder="e.g. Karachi, Lahore, Islamabad"
              value={city}
              aria-invalid={Boolean(errors.city)}
              onChange={(e) => {
                setCity(e.target.value);
                clear("city");
              }}
              className="h-10"
            />
            <FieldError message={errors.city} />
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <Label htmlFor="address" className="text-xs font-medium">
              Street Address
            </Label>
            <Input
              id="address"
              placeholder="e.g. House 42, Street 18, Block 4"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="h-10"
            />
            <FieldError message={errors.address} />
          </div>
        </div>
      </div>

      {/* SECTION 3: Account */}
      <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
            <Shield className="size-4.5" />
          </span>
          <div>
            <h3 className="text-base font-semibold text-foreground">Section 3: Account</h3>
            <p className="text-xs text-muted-foreground">
              Identifier, status, and cohort assignment.
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="studentId" className="text-xs font-medium">
              Learner Number
            </Label>
            <Input
              id="studentId"
              value={studentId}
              placeholder={isEditing ? "" : "Assigned automatically"}
              readOnly={isEditing}
              disabled={isEditing}
              aria-invalid={Boolean(errors.studentId)}
              onChange={(e) => {
                setStudentId(e.target.value);
                clear("studentId");
              }}
              className="h-10 font-mono text-xs"
            />
            <FieldError message={errors.studentId} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="status" className="text-xs font-medium">
              Status
            </Label>
            <Select value={status} onValueChange={(v) => setStatus(v as StudentAccountStatus)}>
              <SelectTrigger id="status" className="h-10">
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="studentGroup" className="text-xs font-medium">
              Student Group
            </Label>
            <Select value={studentGroup} onValueChange={setStudentGroup} disabled={options.loading}>
              <SelectTrigger id="studentGroup" className="h-10">
                <SelectValue placeholder={options.loading ? "Loading…" : "Select group"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_GROUP}>No group</SelectItem>
                {options.data?.groups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={errors.studentGroup} />
          </div>

          {!isEditing ? (
            <div className="sm:col-span-3 space-y-1.5">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <PasswordInput
                    id="temporaryPassword"
                    label="Temporary Password (optional)"
                    autoComplete="new-password"
                    placeholder="Leave blank to set one later"
                    value={temporaryPassword}
                    onChange={(e) => {
                      setTemporaryPassword(e.target.value);
                      clear("temporaryPassword");
                    }}
                    error={errors.temporaryPassword}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => setTemporaryPassword(generateTemporaryPassword())}
                >
                  <KeyRound className="mr-1.5 size-3.5" />
                  Generate
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Lets the student sign in to the learner portal — they'll be asked to choose a new
                password first.
              </p>
            </div>
          ) : null}

          <div className="sm:col-span-3 space-y-1.5">
            <Label htmlFor="bio" className="text-xs font-medium">
              Professional Background / Notes
            </Label>
            <Textarea
              id="bio"
              rows={2}
              placeholder="e.g. Senior HSE Officer pursuing advanced safety management certifications."
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="resize-none text-sm"
            />
            <FieldError message={errors.notes} />
          </div>
        </div>
      </div>

      {/* SECTION 4: Course Enrollment */}
      {!isEditing ? (
        <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
              <GraduationCap className="size-4.5" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Section 4: Course Enrollment
              </h3>
              <p className="text-xs text-muted-foreground">
                Optional — enroll the student in a course straight away.
              </p>
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="course" className="text-xs font-medium">
                Select Course
              </Label>
              <Select value={selectedCourse} onValueChange={setSelectedCourse}>
                <SelectTrigger id="course" className="h-10">
                  <SelectValue placeholder="Select course" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_COURSE}>No course yet</SelectItem>
                  {options.data?.courses
                    .filter((c) => c.status === "active")
                    .map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.title}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <FieldError message={errors.course} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="intake" className="text-xs font-medium">
                Intake
              </Label>
              <Select
                value={intake || options.data?.intakes.find((i) => i.id >= "2026-10")?.id || ""}
                onValueChange={setIntake}
                disabled={selectedCourse === NO_COURSE}
              >
                <SelectTrigger id="intake" className="h-10">
                  <SelectValue placeholder="Select intake" />
                </SelectTrigger>
                <SelectContent>
                  {options.data?.intakes
                    .filter((i) => i.id >= "2026-10")
                    .map((i) => (
                      <SelectItem key={i.id} value={i.id}>
                        {i.label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      ) : null}

      {/* Bottom Action Buttons */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <Button asChild variant="outline" size="default" className="h-10 px-5">
          <Link to="/students">Cancel</Link>
        </Button>
        <Button type="submit" disabled={submitting} size="default" className="h-10 px-6 gap-2">
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Saving…
            </>
          ) : isEditing ? (
            <>
              <Check className="size-4" />
              Save Changes
            </>
          ) : (
            <>
              <CheckCircle2 className="size-4" />
              Create Student
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
