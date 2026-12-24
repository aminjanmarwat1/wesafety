import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  FolderTree,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { useCourseCategories, useCourseMutations } from "@/hooks/useAdminCourses";
import { useCan } from "@/hooks/useCan";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FieldError } from "@/services/adminStudentsApi";
import type { CategoryInput, CategoryWithCounts, CoverTone } from "./courseTypes";
import { formatDay } from "../students/studentMeta";
import { TONES } from "./courseMeta";

const EMPTY: CategoryInput = { name: "", description: "", color: "blue" };

function CategoryDialog({
  category,
  open,
  onOpenChange,
}: {
  /** `null` creates a new category. */
  category: CategoryWithCounts | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { createCategory, updateCategory } = useCourseMutations();
  const [values, setValues] = useState<CategoryInput>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null | undefined>(undefined);

  // Reset the form each time the dialog opens.
  const key = open ? (category?.id ?? null) : undefined;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (open) {
      setValues(
        category
          ? { name: category.name, description: category.description, color: category.color }
          : EMPTY,
      );
      setError(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!values.name.trim()) {
      setError("Category name is required.");
      document.getElementById("category-name")?.focus();
      return;
    }
    setBusy(true);
    try {
      if (category) {
        await updateCategory(category.id, values);
        toast.success(`"${values.name.trim()}" updated.`);
      } else {
        await createCategory(values);
        toast.success(`"${values.name.trim()}" created.`);
      }
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof FieldError || err instanceof Error
          ? err.message
          : "Couldn't save the category.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="rounded-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="space-y-5">
          <DialogHeader>
            <DialogTitle>{category ? "Edit category" : "New category"}</DialogTitle>
            <DialogDescription>
              Categories group courses in the catalog and in reports.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="category-name">
                Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="category-name"
                value={values.name}
                maxLength={50}
                onChange={(e) => {
                  setValues({ ...values, name: e.target.value });
                  setError(null);
                }}
                placeholder="e.g. Construction Safety"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "category-name-error" : undefined}
                className={cn("h-10", error && "border-destructive")}
              />
              {error ? (
                <p
                  id="category-name-error"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-destructive"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  {error}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="category-description">Description</Label>
              <Textarea
                id="category-description"
                rows={3}
                maxLength={200}
                value={values.description}
                onChange={(e) => setValues({ ...values, description: e.target.value })}
                placeholder="What kind of courses belong here"
              />
            </div>
            <div className="space-y-1.5">
              <p id="category-color-label" className="text-sm font-medium">
                Colour
              </p>
              <div role="radiogroup" aria-labelledby="category-color-label" className="flex gap-2">
                {(Object.keys(TONES) as CoverTone[]).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    role="radio"
                    aria-checked={values.color === tone}
                    aria-label={TONES[tone].label}
                    onClick={() => setValues({ ...values, color: tone })}
                    className={cn(
                      "size-7 rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring",
                      TONES[tone].dot,
                      values.color === tone && "ring-2 ring-foreground",
                    )}
                  />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {category ? "Save changes" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Deleting a non-empty category asks where its courses should go. */
function DeleteCategoryDialog({
  category,
  others,
  onOpenChange,
}: {
  category: CategoryWithCounts | null;
  others: CategoryWithCounts[];
  onOpenChange: (open: boolean) => void;
}) {
  const { deleteCategory } = useCourseMutations();
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((category?.id ?? null) !== openedFor) {
    setOpenedFor(category?.id ?? null);
    setMoveTo("");
    setError(null);
  }

  async function confirm() {
    if (!category) return;
    if (category.courseCount > 0 && !moveTo) {
      setError("Choose where to move the courses.");
      return;
    }
    setBusy(true);
    try {
      const moved = await deleteCategory(category.id, moveTo || null);
      const target = others.find((c) => c.id === moveTo)?.name;
      toast.success(
        moved > 0
          ? `"${category.name}" deleted. ${moved} ${moved === 1 ? "course" : "courses"} moved to ${target}.`
          : `"${category.name}" deleted.`,
      );
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete the category.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={category !== null} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete "{category?.name}"?</DialogTitle>
          <DialogDescription>
            {category && category.courseCount > 0
              ? `It has ${category.courseCount} ${category.courseCount === 1 ? "course" : "courses"}. Move them to another category first — nothing else changes for students.`
              : "This category has no courses."}
          </DialogDescription>
        </DialogHeader>
        {category && category.courseCount > 0 ? (
          <div className="space-y-1.5">
            <Label htmlFor="move-to">Move courses to</Label>
            <Select
              value={moveTo}
              onValueChange={(value) => {
                setMoveTo(value);
                setError(null);
              }}
            >
              <SelectTrigger id="move-to" className="h-10" aria-invalid={Boolean(error)}>
                <SelectValue placeholder="Select a category" />
              </SelectTrigger>
              <SelectContent>
                {others.map((other) => (
                  <SelectItem key={other.id} value={other.id}>
                    {other.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="flex items-center gap-1.5 text-xs font-medium text-destructive"
          >
            <AlertCircle className="size-3.5 shrink-0" />
            {error}
          </p>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void confirm()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {category && category.courseCount > 0 ? "Move courses & delete" : "Delete category"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CourseCategoriesPage() {
  const categories = useCourseCategories();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ category: CategoryWithCounts | null } | null>(null);
  const [deleting, setDeleting] = useState<CategoryWithCounts | null>(null);

  const term = search.trim().toLowerCase();
  const rows = (categories.data ?? []).filter(
    (c) =>
      !term || c.name.toLowerCase().includes(term) || c.description.toLowerCase().includes(term),
  );

  return (
    <PageContainer>
      <PageHeader
        title="Course categories"
        description="Group courses in the catalog and in reports."
        actions={
          can("courses.edit") ? (
            <Button size="sm" className="h-9" onClick={() => setEditing({ category: null })}>
              <Plus className="size-4" />
              New category
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 relative w-full sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search categories…"
          aria-label="Search categories"
          className="h-9 bg-card pl-9 pr-9"
        />
        {search ? (
          <button
            type="button"
            onClick={() => setSearch("")}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
        {categories.loading ? (
          <LoadingState rows={6} />
        ) : categories.error ? (
          <ErrorState onRetry={categories.refetch} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<FolderTree className="size-5" />}
            title={term ? `No categories match "${search.trim()}"` : "No categories yet"}
            description={term ? "Try another name." : "Create a category to organise the catalog."}
            action={
              term ? (
                <Button variant="outline" size="sm" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="relative overflow-x-auto scrollbar-slim">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-5 py-3 text-left font-semibold">
                    Category
                  </th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">
                    Courses
                  </th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">
                    Students
                  </th>
                  <th scope="col" className="px-5 py-3 text-left font-semibold">
                    Created
                  </th>
                  <th scope="col" className="w-12 px-3 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((category) => (
                  <tr
                    key={category.id}
                    className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            "mt-1.5 size-2.5 shrink-0 rounded-full",
                            TONES[category.color].dot,
                          )}
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-foreground">{category.name}</p>
                          <p className="max-w-md truncate text-xs text-muted-foreground">
                            {category.description || "No description."}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="tabular px-5 py-3 text-right">
                      {category.courseCount > 0 ? (
                        <Link
                          to="/admin/courses"
                          search={{ category: category.id }}
                          className="font-medium text-primary outline-none hover:underline focus-visible:underline"
                        >
                          {formatNumber(category.courseCount)}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className="tabular px-5 py-3 text-right font-medium">
                      {formatNumber(category.studentCount)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">
                      {formatDay(category.createdAt)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      {can("courses.edit") || can("courses.delete") ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            aria-label={`Actions for ${category.name}`}
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          {can("courses.edit") ? (
                            <DropdownMenuItem onSelect={() => setEditing({ category })}>
                              <Pencil className="size-4" />
                              Edit
                            </DropdownMenuItem>
                          ) : null}
                          {can("courses.edit") && can("courses.delete") ? (
                            <DropdownMenuSeparator />
                          ) : null}
                          {can("courses.delete") ? (
                            <DropdownMenuItem
                              onSelect={() => setDeleting(category)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="size-4" />
                              Delete
                            </DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CategoryDialog
        category={editing?.category ?? null}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      />
      <DeleteCategoryDialog
        category={deleting}
        others={(categories.data ?? []).filter((c) => c.id !== deleting?.id)}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </PageContainer>
  );
}
