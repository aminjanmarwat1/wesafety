import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  BadgePercent,
  Check,
  FolderTree,
  ImageIcon,
  Info,
  Layers,
  Loader2,
  NotebookText,
  Rocket,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCourseCategories, useCourseMutations, useInstructors } from "@/hooks/useAdminCourses";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { OPEN_INTAKES } from "@/lib/intakes";
import {
  emptyCourseInput,
  type CourseInput,
  type CourseLevel,
  type CourseStatus,
  type CoverTone,
  type DeliveryMode,
} from "./courseTypes";
import { FieldError } from "@/services/adminStudentsApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { ChoiceChips, FormField, FormSection } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { CourseFieldErrors } from "./courseAdapters";
import { CourseThumb } from "./CourseBits";
import { STATUS_META, TONES } from "./courseMeta";

/** Numbers are edited as text so partially-typed values don't jump around. */
type FormValues = Omit<CourseInput, "price" | "salePrice" | "durationWeeks" | "hours"> & {
  price: string;
  salePrice: string;
  durationWeeks: string;
  hours: string;
};

type Errors = Record<string, string>;

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const id = (name: string) => `cf-${name}`;

function toValues(input: CourseInput): FormValues {
  return {
    ...input,
    price: input.price ? String(input.price) : "",
    salePrice: input.salePrice !== null ? String(input.salePrice) : "",
    durationWeeks: String(input.durationWeeks),
    hours: String(input.hours),
  };
}

function toInput(values: FormValues): CourseInput {
  return {
    ...values,
    title: values.title.trim(),
    shortTitle: values.shortTitle.trim() || values.title.trim().split(/\s+/).slice(0, 3).join(" "),
    subtitle: values.subtitle.trim(),
    description: values.description.trim(),
    price: Number(values.price) || 0,
    salePrice: values.salePrice.trim() ? Number(values.salePrice) : null,
    durationWeeks: Number(values.durationWeeks),
    hours: Number(values.hours),
    featured: values.status === "active" && values.featured,
  };
}

function validate(values: FormValues): Errors {
  const errors: Errors = {};
  const publishing = values.status === "active";
  if (!values.title.trim()) errors["title"] = "Course title is required.";
  else if (values.title.length > 120) errors["title"] = "Keep the title under 120 characters.";
  if (values.shortTitle.length > 30)
    errors["shortTitle"] = "Keep the short title under 30 characters.";
  if (values.subtitle.length > 160) errors["subtitle"] = "Keep the subtitle under 160 characters.";
  if (publishing && values.description.trim().length < 40) {
    errors["description"] = "Active courses need a description of at least 40 characters.";
  }

  const weeks = Number(values.durationWeeks);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 104)
    errors["durationWeeks"] = "Enter 1–104 weeks.";
  const hours = Number(values.hours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 2000)
    errors["hours"] = "Enter 1–2,000 hours.";
  if (publishing && values.intakes.length === 0)
    errors["intakes"] = "Choose at least one intake to activate the course.";

  if (!values.categoryId) errors["categoryId"] = "Choose a category.";
  if (!values.instructorId) errors["instructorId"] = "Choose an instructor.";

  const price = Number(values.price);
  if (values.price.trim() === "" || !Number.isFinite(price) || price < 0)
    errors["price"] = "Enter a price of 0 or more.";
  else if (publishing && price === 0) errors["price"] = "Set a price before activating the course.";
  if (values.salePrice.trim()) {
    const sale = Number(values.salePrice);
    if (!Number.isFinite(sale) || sale <= 0)
      errors["salePrice"] = "Enter a sale price above 0, or leave it empty.";
    else if (sale >= price)
      errors["salePrice"] = "The sale price must be lower than the regular price.";
  }
  return errors;
}

const SECTIONS = [
  {
    id: "basic",
    label: "Basic information",
    keys: ["title", "shortTitle", "subtitle", "description"],
  },
  { id: "details", label: "Course details", keys: ["durationWeeks", "hours", "intakes"] },
  { id: "category", label: "Category", keys: ["categoryId"] },
  { id: "instructor", label: "Instructor", keys: ["instructorId"] },
  { id: "pricing", label: "Pricing", keys: ["price", "salePrice"] },
  { id: "status", label: "Status", keys: [] },
  { id: "image", label: "Course image", keys: ["image"] },
] as const;

export function CourseForm({
  mode,
  courseId,
  initial,
  affiliateCommission,
}: {
  mode: "create" | "edit";
  courseId?: string;
  initial?: CourseInput;
  /** Read-only here; shown so Admins know what affiliates earn. */
  affiliateCommission?: number;
}) {
  const navigate = useNavigate();
  const { create, update } = useCourseMutations();
  const can = useCan();
  const categories = useCourseCategories();
  const instructors = useInstructors();
  const start = useRef(toValues(initial ?? emptyCourseInput()));
  const [values, setValues] = useState<FormValues>(start.current);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const leaving = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const dirty = JSON.stringify(values) !== JSON.stringify(start.current);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !leaving.current,
    enableBeforeUnload: () => dirty && !leaving.current,
    withResolver: true,
  });

  useEffect(() => {
    if (pendingFocus && !saving) {
      focusById(id(pendingFocus));
      setPendingFocus(null);
    }
  }, [pendingFocus, saving]);

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
  }

  function handleImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setErrors((prev) => ({ ...prev, image: "Use a PNG, JPG or WebP image." }));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((prev) => ({ ...prev, image: "Images must be 2 MB or smaller." }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => set("image", typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () =>
      setErrors((prev) => ({ ...prev, image: "We couldn't read that image." }));
    reader.readAsDataURL(file);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const nextErrors = validate(values);
    setErrors(nextErrors);
    const first = Object.keys(nextErrors)[0];
    if (first) {
      focusById(id(first));
      toast.error("Please fix the highlighted fields.");
      return;
    }

    setSaving(true);
    try {
      if (mode === "create") {
        const { course, imageError } = await create(toInput(values));
        toast.success(
          `${course.title} was ${course.status === "active" ? "created and is active" : "saved as a draft"}.`,
        );
        if (imageError) toast.error(`The course was saved, but the image wasn't: ${imageError}`);
        leaving.current = true;
        await navigate({ to: "/admin/courses/$id", params: { id: course.id } });
      } else if (courseId) {
        const { imageError } = await update(courseId, toInput(values), start.current.image);
        toast.success("Changes saved.");
        if (imageError) toast.error(`Your changes were saved, but the image wasn't: ${imageError}`);
        leaving.current = true;
        await navigate({ to: "/admin/courses/$id", params: { id: courseId } });
      }
    } catch (error) {
      if (error instanceof CourseFieldErrors) {
        setErrors(error.errors);
        setPendingFocus(error.field);
      } else if (error instanceof FieldError) {
        setErrors({ [error.field]: error.message });
        setPendingFocus(error.field);
      } else {
        setFormError(
          error instanceof Error ? error.message : "Something went wrong. Please try again.",
        );
      }
    } finally {
      setSaving(false);
    }
  }

  const instructor = instructors.data?.find((i) => i.id === values.instructorId);
  const category = categories.data?.find((c) => c.id === values.categoryId);
  const price = Number(values.price) || 0;
  const sale = values.salePrice.trim() ? Number(values.salePrice) : null;
  const effective = sale !== null && sale > 0 && sale < price ? sale : price;
  const commission = affiliateCommission ?? 10;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]"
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
          <FormSection
            id="basic"
            icon={<NotebookText className="size-4" />}
            title="Basic information"
            description="How the course appears in the catalog."
          >
            <FormField
              id={id("title")}
              label="Course title"
              required
              error={errors["title"]}
              className="sm:col-span-2"
            >
              <Input
                {...inputA11y(id("title"), errors["title"])}
                value={values.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="e.g. IOSH Managing Safely"
              />
            </FormField>
            <FormField
              id={id("shortTitle")}
              label="Short title"
              error={errors["shortTitle"]}
              hint="Used in tables and receipts. Leave blank to generate one."
            >
              <Input
                {...inputA11y(id("shortTitle"), errors["shortTitle"])}
                value={values.shortTitle}
                onChange={(e) => set("shortTitle", e.target.value)}
                placeholder="e.g. IOSH MS"
              />
            </FormField>
            <FormField id={id("subtitle")} label="Subtitle" error={errors["subtitle"]}>
              <Input
                {...inputA11y(id("subtitle"), errors["subtitle"])}
                value={values.subtitle}
                onChange={(e) => set("subtitle", e.target.value)}
                placeholder="One line on who it's for"
              />
            </FormField>
            <FormField
              id={id("description")}
              label="Description"
              required={values.status === "active"}
              error={errors["description"]}
              hint={`${values.description.trim().length} characters · at least 40 needed to activate.`}
              className="sm:col-span-2"
            >
              <Textarea
                id={id("description")}
                rows={5}
                value={values.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="What learners will achieve, entry requirements and how they're assessed."
                aria-invalid={Boolean(errors["description"])}
                aria-describedby={errors["description"] ? `${id("description")}-error` : undefined}
                className={cn(errors["description"] && "border-destructive")}
              />
            </FormField>
          </FormSection>

          <FormSection
            id="details"
            icon={<Layers className="size-4" />}
            title="Course details"
            description="Format, length and certification."
          >
            <FormField id={id("level")} label="Level" error={undefined}>
              <Select value={values.level} onValueChange={(v) => set("level", v as CourseLevel)}>
                <SelectTrigger id={id("level")} className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["Beginner", "Intermediate", "Advanced", "All levels"] as const).map(
                    (level) => (
                      <SelectItem key={level} value={level}>
                        {level}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id={id("deliveryMode")} label="Delivery mode" error={undefined}>
              <Select
                value={values.deliveryMode}
                onValueChange={(v) => set("deliveryMode", v as DeliveryMode)}
              >
                <SelectTrigger id={id("deliveryMode")} className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["Online", "Live online", "Classroom", "Blended"] as const).map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {mode}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              id={id("durationWeeks")}
              label="Duration (weeks)"
              required
              error={errors["durationWeeks"]}
            >
              <Input
                {...inputA11y(id("durationWeeks"), errors["durationWeeks"])}
                type="number"
                inputMode="numeric"
                min={1}
                max={104}
                value={values.durationWeeks}
                onChange={(e) => set("durationWeeks", e.target.value)}
              />
            </FormField>
            <FormField
              id={id("hours")}
              label="Guided learning hours"
              required
              error={errors["hours"]}
            >
              <Input
                {...inputA11y(id("hours"), errors["hours"])}
                type="number"
                inputMode="numeric"
                min={1}
                value={values.hours}
                onChange={(e) => set("hours", e.target.value)}
              />
            </FormField>
            <FormField id={id("language")} label="Language" error={undefined}>
              <Input
                {...inputA11y(id("language"), undefined)}
                value={values.language}
                onChange={(e) => set("language", e.target.value)}
              />
            </FormField>
            <FormField id={id("awardingBody")} label="Awarding body" error={undefined}>
              <Input
                {...inputA11y(id("awardingBody"), undefined)}
                value={values.awardingBody}
                onChange={(e) => set("awardingBody", e.target.value)}
                placeholder="e.g. NEBOSH, IOSH, TST Partner"
              />
            </FormField>
            <div className="space-y-1.5 sm:col-span-2">
              <p id={`${id("intakes")}-label`} className="text-xs font-medium">
                Open intakes{" "}
                {values.status === "active" ? <span className="text-destructive">*</span> : null}
              </p>
              <div
                id={id("intakes")}
                role="group"
                aria-labelledby={`${id("intakes")}-label`}
                tabIndex={-1}
                className="flex flex-wrap gap-2 outline-none"
              >
                {OPEN_INTAKES.map((intake) => {
                  const checked = values.intakes.includes(intake.id);
                  return (
                    <label
                      key={intake.id}
                      htmlFor={`${id("intakes")}-${intake.id}`}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors",
                        checked
                          ? "border-primary/40 bg-primary-soft"
                          : "border-border hover:bg-surface",
                      )}
                    >
                      <Checkbox
                        id={`${id("intakes")}-${intake.id}`}
                        checked={checked}
                        onCheckedChange={(on) =>
                          set(
                            "intakes",
                            on === true
                              ? [...values.intakes, intake.id].sort()
                              : values.intakes.filter((i) => i !== intake.id),
                          )
                        }
                      />
                      {intake.label}
                    </label>
                  );
                })}
              </div>
              {errors["intakes"] ? (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-destructive"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  {errors["intakes"]}
                </p>
              ) : null}
            </div>
            <label
              htmlFor={id("certificate")}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 hover:bg-surface sm:col-span-2"
            >
              <Checkbox
                id={id("certificate")}
                checked={values.certificate}
                onCheckedChange={(on) => set("certificate", on === true)}
                className="mt-0.5"
              />
              <span>
                <span className="block text-sm font-medium">Certificate on completion</span>
                <span className="block text-xs text-muted-foreground">
                  Learners receive a certificate when they finish.
                </span>
              </span>
            </label>
          </FormSection>

          <FormSection
            id="category"
            icon={<FolderTree className="size-4" />}
            title="Category"
            description="Where the course sits in the catalog."
          >
            <FormField
              id={id("categoryId")}
              label="Category"
              required
              error={errors["categoryId"]}
              hint={category?.description}
            >
              <Select
                value={values.categoryId}
                onValueChange={(v) => v && set("categoryId", v)}
                disabled={categories.loading}
              >
                <SelectTrigger
                  id={id("categoryId")}
                  className={cn("h-10", errors["categoryId"] && "border-destructive")}
                  aria-invalid={Boolean(errors["categoryId"])}
                >
                  <SelectValue
                    placeholder={categories.loading ? "Loading…" : "Select a category"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {categories.data?.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <div className="flex items-end">
              <Link
                to="/admin/courses/categories"
                className="rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                Manage categories
              </Link>
            </div>
          </FormSection>

          <FormSection
            id="instructor"
            icon={<UserRound className="size-4" />}
            title="Instructor"
            description="Who teaches the course."
          >
            <FormField
              id={id("instructorId")}
              label="Lead instructor"
              required
              error={errors["instructorId"]}
            >
              <Select
                value={values.instructorId}
                onValueChange={(v) => v && set("instructorId", v)}
                disabled={instructors.loading}
              >
                <SelectTrigger
                  id={id("instructorId")}
                  className={cn("h-10", errors["instructorId"] && "border-destructive")}
                  aria-invalid={Boolean(errors["instructorId"])}
                >
                  <SelectValue
                    placeholder={instructors.loading ? "Loading…" : "Select an instructor"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {instructors.data?.map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      {i.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {instructor ? (
              <div className="rounded-lg border border-border bg-surface/60 p-3 text-sm">
                <p className="font-medium">{instructor.name}</p>
                <p className="text-xs text-muted-foreground">{instructor.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {instructor.courseCount} {instructor.courseCount === 1 ? "course" : "courses"} ·{" "}
                  {instructor.studentCount} students
                </p>
              </div>
            ) : null}
          </FormSection>

          <FormSection
            id="pricing"
            icon={<BadgePercent className="size-4" />}
            title="Pricing"
            description="What students pay, in PKR."
          >
            <FormField
              id={id("price")}
              label="Regular price (PKR)"
              required
              error={errors["price"]}
            >
              <Input
                {...inputA11y(id("price"), errors["price"])}
                type="number"
                inputMode="numeric"
                min={0}
                step={500}
                value={values.price}
                onChange={(e) => set("price", e.target.value)}
                placeholder="42000"
              />
            </FormField>
            <FormField
              id={id("salePrice")}
              label="Sale price (PKR)"
              error={errors["salePrice"]}
              hint="Optional. Must be lower than the regular price."
            >
              <Input
                {...inputA11y(id("salePrice"), errors["salePrice"])}
                type="number"
                inputMode="numeric"
                min={0}
                step={500}
                value={values.salePrice}
                onChange={(e) => set("salePrice", e.target.value)}
                placeholder="Optional"
              />
            </FormField>
            <label
              htmlFor={id("installments")}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 hover:bg-surface sm:col-span-2"
            >
              <Checkbox
                id={id("installments")}
                checked={values.installments}
                onCheckedChange={(on) => set("installments", on === true)}
                className="mt-0.5"
              />
              <span>
                <span className="block text-sm font-medium">Allow installments</span>
                <span className="block text-xs text-muted-foreground">
                  Students can pay in 3 monthly payments.
                </span>
              </span>
            </label>
            <div className="flex items-start gap-2 rounded-lg border border-info/20 bg-info-soft px-3 py-2.5 text-xs text-info sm:col-span-2">
              <Info className="mt-px size-4 shrink-0" />
              <span>
                Affiliates earn <strong>{commission}%</strong> commission (
                {formatCurrency(Math.round((effective * commission) / 100))} per sale at this
                price). Commission rates are set by a Super Admin.
              </span>
            </div>
          </FormSection>

          <FormSection
            id="status"
            icon={<Rocket className="size-4" />}
            title="Status"
            description="Control whether students can find and enroll in this course."
            grid={false}
          >
            <ChoiceChips<CourseStatus>
              id={id("status")}
              label="Visibility"
              value={values.status}
              onChange={(v) => set("status", v)}
              options={[
                {
                  value: "draft",
                  label: STATUS_META.draft.label,
                  description: "Hidden while you prepare it",
                },
                {
                  value: "active",
                  label: STATUS_META.active.label,
                  description: "Visible and open for enrollment",
                },
                // New courses start as Draft or Active; the rest apply to existing courses.
                ...(mode === "edit" && ["active", "inactive"].includes(start.current.status)
                  ? [
                      {
                        value: "inactive" as const,
                        label: STATUS_META.inactive.label,
                        description: "Hidden, no new enrollments",
                      },
                    ]
                  : []),
                ...(mode === "edit" &&
                (can("courses.archive") || start.current.status === "archived")
                  ? [
                      {
                        value: "archived" as const,
                        label: STATUS_META.archived.label,
                        description: "Hidden, history kept",
                      },
                    ]
                  : []),
              ]}
            />
            {values.status === "active" ? (
              <label
                htmlFor={id("featured")}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 hover:bg-surface"
              >
                <Checkbox
                  id={id("featured")}
                  checked={values.featured}
                  onCheckedChange={(on) => set("featured", on === true)}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium">Feature on the learner portal</span>
                  <span className="block text-xs text-muted-foreground">
                    Shown at the top of the course catalog.
                  </span>
                </span>
              </label>
            ) : null}
          </FormSection>

          <FormSection
            id="image"
            icon={<ImageIcon className="size-4" />}
            title="Course image"
            description="Shown on the catalog card and course page. 16:9 works best."
            grid={false}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,320px)_minmax(0,1fr)] sm:items-start">
              <CourseThumb
                title={values.title || "New course"}
                cover={values.cover}
                image={values.image}
                size="hero"
              />
              <div className="space-y-3">
                <input
                  ref={fileInput}
                  id={id("image")}
                  type="file"
                  accept={IMAGE_TYPES.join(",")}
                  className="sr-only"
                  onChange={handleImage}
                  aria-describedby={errors["image"] ? `${id("image")}-error` : undefined}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload className="size-4" />
                    {values.image ? "Replace image" : "Upload image"}
                  </Button>
                  {values.image ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground"
                      onClick={() => set("image", null)}
                    >
                      <Trash2 className="size-4" />
                      Remove
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 2 MB.</p>
                {errors["image"] ? (
                  <p
                    id={`${id("image")}-error`}
                    role="alert"
                    className="flex items-center gap-1.5 text-xs font-medium text-destructive"
                  >
                    <AlertCircle className="size-3.5 shrink-0" />
                    {errors["image"]}
                  </p>
                ) : null}
                {!values.image ? (
                  <div className="space-y-1.5">
                    <p id="cover-label" className="text-xs font-medium">
                      Or pick a cover colour
                    </p>
                    <div role="radiogroup" aria-labelledby="cover-label" className="flex gap-2">
                      {(Object.keys(TONES) as CoverTone[]).map((tone) => (
                        <button
                          key={tone}
                          type="button"
                          role="radio"
                          aria-checked={values.cover === tone}
                          aria-label={TONES[tone].label}
                          onClick={() => set("cover", tone)}
                          className={cn(
                            "size-7 rounded-full bg-gradient-to-br outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring",
                            TONES[tone].cover,
                            values.cover === tone && "ring-2 ring-foreground",
                          )}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </FormSection>
        </fieldset>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-xl border border-border bg-card p-4 shadow-card">
          <CourseThumb
            title={values.title || "New course"}
            cover={values.cover}
            image={values.image}
            size="hero"
            className="mb-3"
          />
          <p className="truncate text-sm font-semibold">{values.title || "Untitled course"}</p>
          <p className="mb-4 text-xs text-muted-foreground">
            {effective > 0 ? formatCurrency(effective) : "No price yet"} ·{" "}
            {STATUS_META[values.status].label}
          </p>
          <ol className="mb-4 space-y-0.5">
            {SECTIONS.map((section) => {
              const hasError = section.keys.some((key) => errors[key]);
              const complete =
                (section.id === "basic" && values.title.trim() !== "") ||
                (section.id === "details" && values.durationWeeks !== "" && values.hours !== "") ||
                (section.id === "category" && values.categoryId !== "") ||
                (section.id === "instructor" && values.instructorId !== "") ||
                (section.id === "pricing" && values.price !== "");
              return (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground outline-none hover:bg-surface hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-4 shrink-0 place-items-center rounded-full border",
                        hasError
                          ? "border-destructive bg-destructive text-destructive-foreground"
                          : complete
                            ? "border-success bg-success text-success-foreground"
                            : "border-border",
                      )}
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
              {mode === "create"
                ? values.status === "active"
                  ? "Create active course"
                  : "Save course"
                : "Save changes"}
            </Button>
            <Button asChild type="button" variant="ghost" className="w-full">
              {mode === "edit" && courseId ? (
                <Link to="/admin/courses/$id" params={{ id: courseId }}>
                  Cancel
                </Link>
              ) : (
                <Link to="/admin/courses">Cancel</Link>
              )}
            </Button>
          </div>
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
