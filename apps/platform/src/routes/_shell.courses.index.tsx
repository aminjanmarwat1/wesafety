import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Award,
  BookOpen,
  Copy,
  Edit3,
  EyeOff,
  FolderPlus,
  GraduationCap,
  Layers,
  MoreHorizontal,
  Plus,
  Rocket,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { CourseForm } from "@/components/courses/CourseForm";
import {
  firstErrorMessage,
  type Course,
  type CourseStatus,
} from "@/components/courses/courseAdapters";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/api/client";
import type { ApiCourseCategory } from "@/api/course-categories";
import type { ApiCourseInstructor } from "@/api/course-instructors";
import type { CourseSort } from "@/api/courses";
import {
  useCourse,
  useCourseActionsApi,
  useCourseCategoryList,
  useCourseInstructorList,
  useCoursesPage,
} from "@/hooks/useCourses";
import { formatNumber } from "@/lib/format";

const courseSearchSchema = z.object({
  id: z.string().optional(),
});

export const Route = createFileRoute("/_shell/courses/")({
  validateSearch: courseSearchSchema,
  head: () => ({
    meta: [
      { title: "Courses — TST Partner Platform" },
      {
        name: "description",
        content: "Course catalogue with pricing, enrollments and commission rates.",
      },
      { property: "og:title", content: "Courses — TST Partner Platform" },
      {
        property: "og:description",
        content: "Manage course pricing, revenue and partner commission rates.",
      },
    ],
  }),
  component: CoursesPage,
});

/** Table column → API sort key. */
const SORTS: Record<string, CourseSort> = {
  title: "title",
  price: "price",
  enrollments: "enrollments",
  revenue: "revenue",
  rate: "commission",
};
const PAGE_SIZE = 10;

function CoursesPage() {
  const [tab, setTab] = useState("list");
  const [editCourseId, setEditCourseId] = useState<number | undefined>(undefined);

  const goToAddCourse = (id?: number) => {
    setEditCourseId(id);
    setTab("add");
  };

  // Search, filters, sorting and paging all run on the server.
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<CourseStatus | "all">("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const list = useCoursesPage({
    q: q || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    category: categoryFilter === "all" ? undefined : categoryFilter,
    sort: sort ? SORTS[sort.key] : undefined,
    dir: sort?.dir,
    page,
    per_page: PAGE_SIZE,
  });
  const categories = useCourseCategoryList();
  const actions = useCourseActionsApi();
  const [courseToDelete, setCourseToDelete] = useState<Course | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const stats = list.data?.stats;
  const filtered = q !== "" || statusFilter !== "all" || categoryFilter !== "all";

  const handleDeleteConfirm = async () => {
    if (!courseToDelete) return;
    setIsDeleting(true);
    try {
      await actions.remove(courseToDelete.id);
      toast.success("Course deleted successfully", {
        description: `"${courseToDelete.title}" (${courseToDelete.code}) was removed from the catalogue.`,
      });
    } catch (error) {
      // Courses with enrollments, orders or other history can't be deleted (409).
      toast.error(errorMessage(error, "Couldn't delete the course."), {
        action:
          courseToDelete.status !== "archived"
            ? { label: "Archive instead", onClick: () => void changeStatus(courseToDelete, "archived") }
            : undefined,
      });
    } finally {
      setCourseToDelete(null);
      setIsDeleting(false);
    }
  };

  const handleDuplicate = async (course: Course) => {
    try {
      const copied = await actions.duplicate(course.id);
      toast.success("Course duplicated", {
        description: `Created draft copy "${copied.title}" (${copied.code}).`,
      });
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't duplicate the course."));
    }
  };

  async function changeStatus(course: Course, next: "active" | "inactive" | "archived") {
    try {
      if (next === "active") await actions.activate(course.id);
      else if (next === "inactive") await actions.deactivate(course.id);
      else await actions.archive(course.id);
      toast.success(
        next === "active"
          ? `"${course.title}" is now active`
          : next === "inactive"
            ? `"${course.title}" deactivated`
            : `"${course.title}" archived`,
        { description: next === "active" ? "Open for new enrollments." : "Existing enrollments are kept." },
      );
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't update the course."), {
        action: { label: "Edit course", onClick: () => goToAddCourse(course.id) },
      });
    }
  }

  const columns: Column<Course>[] = [
    {
      key: "title",
      header: "Course",
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => goToAddCourse(row.id)}
            className="group block truncate font-medium text-foreground hover:text-primary transition-colors text-left"
          >
            {row.title}
          </button>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
            <span className="font-mono text-[11px] bg-muted/60 px-1 py-0.5 rounded">{row.code}</span>
            <span>·</span>
            <span>{row.category}</span>
            {row.level && (
              <>
                <span>·</span>
                <span className="text-[11px] text-muted-foreground/80">{row.level}</span>
              </>
            )}
          </p>
        </div>
      ),
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      sortValue: (row) => row.price,
      render: (row) => (
        <div>
          <CurrencyDisplay amount={row.price} />
          {row.originalPrice && row.originalPrice > row.price && (
            <p className="text-[11px] text-muted-foreground line-through">
              {row.originalPrice.toLocaleString()} PKR
            </p>
          )}
        </div>
      ),
    },
    {
      key: "enrollments",
      header: "Enrollments",
      align: "right",
      sortValue: (row) => row.enrollments,
      render: (row) => <span className="tabular font-medium">{formatNumber(row.enrollments)}</span>,
    },
    {
      key: "revenue",
      header: "Revenue",
      align: "right",
      sortValue: (row) => row.revenue,
      render: (row) => <CurrencyDisplay amount={row.revenue} />,
    },
    {
      key: "rate",
      header: "Commission",
      align: "right",
      sortValue: (row) => row.commissionRate,
      render: (row) => (
        <div className="text-right">
          <span className="tabular font-semibold text-primary">{row.commissionRate}%</span>
          <p className="text-[10px] text-muted-foreground">
            {Math.round((row.price * row.commissionRate) / 100).toLocaleString()} PKR / sale
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          {/* Quick Edit Button */}
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs gap-1"
            onClick={() => goToAddCourse(row.id)}
          >
            <Edit3 className="size-3.5 text-muted-foreground" />
            Edit
          </Button>

          {/* More Actions Dropdown (Duplicate, status & Delete) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-foreground"
              >
                <MoreHorizontal className="size-4" />
                <span className="sr-only">More course actions</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                onClick={() => goToAddCourse(row.id)}
                className="cursor-pointer gap-2"
              >
                <Edit3 className="size-4 text-muted-foreground" />
                <span>Edit Details</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => void handleDuplicate(row)}
                className="cursor-pointer gap-2"
              >
                <Copy className="size-4 text-muted-foreground" />
                <span>Duplicate Course</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {row.status !== "active" ? (
                <DropdownMenuItem
                  onClick={() => void changeStatus(row, "active")}
                  className="cursor-pointer gap-2"
                >
                  <Rocket className="size-4 text-muted-foreground" />
                  <span>Activate</span>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onClick={() => void changeStatus(row, "inactive")}
                  className="cursor-pointer gap-2"
                >
                  <EyeOff className="size-4 text-muted-foreground" />
                  <span>Deactivate</span>
                </DropdownMenuItem>
              )}
              {row.status !== "archived" ? (
                <DropdownMenuItem
                  onClick={() => void changeStatus(row, "archived")}
                  className="cursor-pointer gap-2"
                >
                  <Archive className="size-4 text-muted-foreground" />
                  <span>Archive</span>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setCourseToDelete(row)}
                className="cursor-pointer gap-2 text-destructive focus:text-destructive focus:bg-destructive-soft"
              >
                <Trash2 className="size-4" />
                <span>Delete Course</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Courses"
        description="Catalogue performance, curriculum offerings, and the commission rates paid to partners."
        actions={
          tab === "list" ? (
            <Button
              size="sm"
              className="h-9 gap-1.5 shadow-xs"
              onClick={() => goToAddCourse(undefined)}
            >
              <Plus className="size-4" />
              New Course
            </Button>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="list">All Courses</TabsTrigger>
          <TabsTrigger value="add" onClick={() => tab !== "add" && setEditCourseId(undefined)}>
            {editCourseId !== undefined && tab === "add" ? "Edit Course" : "Add Course"}
          </TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="instructors">Instructors</TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="space-y-6">
          {/* Summary Stat Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
            <StatCard
              label="Total Courses"
              value={formatNumber(stats?.total ?? 0)}
              changeLabel={`${stats?.active ?? 0} active in catalog`}
              icon={<BookOpen className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Total Enrollments"
              value={formatNumber(stats?.enrollments ?? 0)}
              changeLabel="Across all student cohorts"
              icon={<Users className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Catalog Revenue"
              value={`${formatNumber(stats?.revenue ?? 0)} PKR`}
              changeLabel="Gross sales generated"
              icon={<TrendingUp className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Avg. Partner Commission"
              value={`${(stats?.averageCommission ?? 0).toFixed(1)}%`}
              changeLabel={`Highest tier: ${stats?.maxCommission ?? 0}% rate`}
              icon={<Sparkles className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <DataTable
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(row) => String(row.id)}
            loading={list.loading}
            error={list.error}
            onRetry={list.refetch}
            searchPlaceholder="Search courses by title, code, category…"
            filters={
              <>
                <Select
                  value={statusFilter}
                  onValueChange={(v) => {
                    setStatusFilter(v as CourseStatus | "all");
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-9 w-[140px] text-xs" aria-label="Status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                    <SelectItem value="archived">Archived</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={categoryFilter}
                  onValueChange={(v) => {
                    setCategoryFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-9 w-[180px] text-xs" aria-label="Category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {categories.data?.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            }
            server={{
              search,
              onSearchChange: setSearch,
              sort,
              onSortChange: (key) => {
                setSort((current) =>
                  current?.key === key
                    ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
                    : { key, dir: key === "title" ? "asc" : "desc" },
                );
                setPage(1);
              },
              page: list.data?.pagination.page ?? page,
              perPage: list.data?.pagination.perPage ?? PAGE_SIZE,
              totalPages: list.data?.pagination.totalPages ?? 1,
              total: list.data?.pagination.total ?? 0,
              onPageChange: setPage,
              refreshing: list.refreshing,
            }}
            emptyTitle={filtered ? "No courses match your filters" : "No courses yet"}
            emptyDescription={
              filtered
                ? "Try a different search, or clear some filters."
                : "Publish a course to start attributing partner commission and enrolling students."
            }
          />

          {/* Delete Confirmation Dialog */}
          <Dialog
            open={Boolean(courseToDelete)}
            onOpenChange={(open) => !open && setCourseToDelete(null)}
          >
            <DialogContent className="sm:max-w-md">
              <DialogHeader className="gap-2">
                <div className="flex items-center gap-2.5 text-destructive">
                  <span className="grid size-9 place-items-center rounded-lg bg-destructive-soft">
                    <AlertTriangle className="size-5" />
                  </span>
                  <DialogTitle className="text-base">Delete Course Offering</DialogTitle>
                </div>
                <DialogDescription className="text-xs text-muted-foreground pt-1">
                  Are you sure you want to delete{" "}
                  <strong className="text-foreground font-semibold">
                    "{courseToDelete?.title}"
                  </strong>{" "}
                  ({courseToDelete?.code})? Only courses without enrollments, orders or other
                  history can be deleted — archive the others so student records stay intact.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2 sm:gap-0 pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCourseToDelete(null)}
                  disabled={isDeleting}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleDeleteConfirm()}
                  disabled={isDeleting}
                  className="text-xs gap-1.5"
                >
                  <Trash2 className="size-3.5" />
                  {isDeleting ? "Deleting…" : "Yes, Delete Course"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="add">
          <AddCoursePanel editCourseId={editCourseId} onSwitchTab={setTab} />
        </TabsContent>

        <TabsContent value="categories">
          <CourseCategoriesPanel
            onSwitchTab={setTab}
            onAddCourse={() => goToAddCourse(undefined)}
            onViewCourses={(id) => {
              setCategoryFilter(String(id));
              setPage(1);
              setTab("list");
            }}
          />
        </TabsContent>

        <TabsContent value="instructors">
          <CourseInstructorsPanel onAddCourse={() => goToAddCourse(undefined)} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function AddCoursePanel({
  editCourseId,
  onSwitchTab,
}: {
  editCourseId?: number | undefined;
  onSwitchTab: (tab: string) => void;
}) {
  const course = useCourse(editCourseId);
  const courseToEdit = course.data ?? null;
  const isEditing = editCourseId !== undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isEditing ? `Edit Course: ${courseToEdit?.title ?? "…"}` : "Add Course"}
        description={
          isEditing
            ? `Modify curriculum syllabus, pricing tiers and partner commission rates for ${courseToEdit?.code ?? "this course"}.`
            : "Create a new professional qualification or training course with customized partner commission rates."
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 shadow-2xs"
            onClick={() => onSwitchTab("list")}
          >
            <ArrowLeft className="size-4" />
            Back to Courses
          </Button>
        }
      />

      <div className="pt-2">
        {course.loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12" aria-busy="true">
            <Skeleton className="h-[520px] rounded-xl lg:col-span-8" />
            <Skeleton className="h-[420px] rounded-xl lg:col-span-4" />
          </div>
        ) : course.error ? (
          <div className="rounded-xl border border-border bg-card py-6 shadow-card">
            <ErrorState onRetry={course.refetch} />
          </div>
        ) : (
          <CourseForm
            key={courseToEdit ? `edit-${courseToEdit.id}` : "new"}
            initialData={courseToEdit}
            isEditing={isEditing && Boolean(courseToEdit)}
            onDone={() => onSwitchTab("list")}
          />
        )}
      </div>
    </div>
  );
}

function CourseCategoriesPanel({
  onSwitchTab,
  onAddCourse,
  onViewCourses,
}: {
  onSwitchTab: (tab: string) => void;
  onAddCourse: () => void;
  onViewCourses: (categoryId: number) => void;
}) {
  const categoriesQuery = useCourseCategoryList();
  const categories = categoriesQuery.data ?? [];
  const actions = useCourseActionsApi();

  // Dialog states
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ApiCourseCategory | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<ApiCourseCategory | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);

  // Form states
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formError, setFormError] = useState("");

  const handleOpenAdd = () => {
    setFormName("");
    setFormDescription("");
    setFormError("");
    setIsAddOpen(true);
  };

  const handleOpenEdit = (cat: ApiCourseCategory) => {
    setEditingCategory(cat);
    setFormName(cat.name);
    setFormDescription(cat.description || "");
    setFormError("");
  };

  const saveCategory = async (existing: ApiCourseCategory | null) => {
    if (!formName.trim()) {
      setFormError("Please enter a category name.");
      toast.error("Please enter a category name.");
      return;
    }
    setBusy(true);
    try {
      const body = { name: formName.trim(), description: formDescription.trim() };
      if (existing) {
        await actions.updateCategory(existing.id, body);
        toast.success("Category updated successfully", {
          description: `Changes to "${body.name}" have been saved.`,
        });
        setEditingCategory(null);
      } else {
        const created = await actions.createCategory(body);
        toast.success("Category added successfully", {
          description: `"${created.name}" is now available in the curriculum catalogue.`,
        });
        setIsAddOpen(false);
      }
    } catch (error) {
      const message = firstErrorMessage(error, "Couldn't save the category.");
      setFormError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdd = (e: React.FormEvent) => {
    e.preventDefault();
    void saveCategory(null);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingCategory) void saveCategory(editingCategory);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingCategory) return;
    if (deletingCategory.courseCount > 0 && !moveTo) {
      toast.error("Choose a category for this category's courses first.");
      return;
    }
    setBusy(true);
    try {
      const result = await actions.deleteCategory(deletingCategory.id, moveTo ? Number(moveTo) : null);
      toast.success("Category deleted", {
        description:
          result.moved > 0
            ? `"${deletingCategory.name}" was removed; ${result.moved} ${result.moved === 1 ? "course" : "courses"} moved.`
            : `"${deletingCategory.name}" was removed from the catalogue streams.`,
      });
      setDeletingCategory(null);
      setMoveTo("");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't delete the category."));
    } finally {
      setBusy(false);
    }
  };

  // Per-category figures come from the API (courses, enrollments and paid revenue).
  const categoryStats = categories.map((cat) => ({
    ...cat,
    count: cat.courseCount,
    enrollments: cat.enrollmentCount,
  }));

  // Find top revenue category
  const topCategory =
    categoryStats.length > 0
      ? [...categoryStats].sort((a, b) => b.revenue - a.revenue || b.enrollments - a.enrollments)[0]?.name ?? "—"
      : "None";

  const totalEnrollments = categoryStats.reduce((acc, c) => acc + c.enrollments, 0);
  const totalCourses = categoryStats.reduce((acc, c) => acc + c.count, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Course Categories"
        description="Curriculum domain hierarchy and performance across specialized vocational streams."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenAdd}
              className="h-9 gap-1.5 shadow-2xs"
            >
              <FolderPlus className="size-4" />
              Add Category
            </Button>
            <Button size="sm" className="h-9 gap-1.5 shadow-xs" onClick={onAddCourse}>
              <Plus className="size-4" />
              Add Course
            </Button>
          </div>
        }
      />

      {/* Stats row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
        <StatCard
          label="Active Categories"
          value={String(categories.length)}
          changeLabel="Professional disciplines"
          icon={<Layers className="size-4" />}
        />
        <StatCard
          label="Top Category"
          value={topCategory}
          changeLabel="Highest catalog revenue"
          icon={<TrendingUp className="size-4" />}
        />
        <StatCard
          label="Total Enrollments"
          value={totalEnrollments.toLocaleString()}
          changeLabel="Across all categories"
          icon={<Users className="size-4" />}
        />
        <StatCard
          label="Catalogue Breadth"
          value={`${totalCourses} Courses`}
          changeLabel="Accredited qualifications"
          icon={<BookOpen className="size-4" />}
        />
      </div>

      {categoriesQuery.loading ? (
        <div className="rounded-xl border border-border bg-card shadow-card">
          <LoadingState rows={4} />
        </div>
      ) : categoriesQuery.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={categoriesQuery.refetch} />
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <EmptyState
            title="No categories yet"
            description="Create a category to organise the catalogue."
          />
        </div>
      ) : null}

      {/* Category Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2">
        {categoryStats.map((item) => (
          <div
            key={item.id}
            className="rounded-xl border border-border bg-card p-5 shadow-card hover:shadow-elevated transition-all flex flex-col justify-between group"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary shadow-2xs">
                  <BookOpen className="size-4.5" />
                </span>

                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary" className="font-mono text-xs">
                    {item.count} {item.count === 1 ? "Course" : "Courses"}
                  </Badge>

                  {/* Actions Dropdown */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-foreground"
                      >
                        <MoreHorizontal className="size-3.5" />
                        <span className="sr-only">Category actions</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem
                        onClick={() => handleOpenEdit(item)}
                        className="cursor-pointer gap-2"
                      >
                        <Edit3 className="size-3.5 text-muted-foreground" />
                        <span>Edit Category</span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setDeletingCategory(item)}
                        className="cursor-pointer gap-2 text-destructive focus:text-destructive focus:bg-destructive-soft"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <div>
                <h3 className="text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                  {item.name}
                </h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {item.description}
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-4 mt-4 border-t border-border">
              <div className="flex items-center justify-between text-xs">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Enrollments</span>
                  <span className="font-medium text-foreground">
                    {item.enrollments.toLocaleString()}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-muted-foreground block text-[11px]">Revenue</span>
                  <span className="font-semibold text-foreground">
                    {item.revenue.toLocaleString()} PKR
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleOpenEdit(item)}
                  className="h-7 text-xs px-2 gap-1 text-muted-foreground hover:text-foreground"
                >
                  <Edit3 className="size-3" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs px-2"
                  onClick={() => onViewCourses(item.id)}
                >
                  View Courses
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* ADD CATEGORY DIALOG */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveAdd}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <FolderPlus className="size-4.5 text-primary" />
                Add New Course Category
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Create a new subject track for organizing curriculum and partner commission streams.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="catAddName" className="text-xs font-medium">
                  Category Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="catAddName"
                  placeholder="e.g. Cloud & Cybersecurity"
                  value={formName}
                  onChange={(e) => {
                    setFormName(e.target.value);
                    setFormError("");
                  }}
                  className="h-9 text-sm font-medium"
                  autoFocus
                />
                {formError ? <p className="text-xs text-destructive">{formError}</p> : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="catAddDesc" className="text-xs font-medium">
                  Category Summary & Scope
                </Label>
                <Textarea
                  id="catAddDesc"
                  rows={3}
                  placeholder="e.g. Enterprise cloud infrastructure, security compliance, penetration testing, and AWS/Azure architecture."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="text-xs resize-none"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsAddOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="text-xs gap-1.5" disabled={busy}>
                <Plus className="size-3.5" />
                {busy ? "Saving…" : "Add Category"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT CATEGORY DIALOG */}
      <Dialog
        open={Boolean(editingCategory)}
        onOpenChange={(open) => !open && setEditingCategory(null)}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveEdit}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <Edit3 className="size-4.5 text-primary" />
                Edit Category
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Update category classification title and syllabus scope.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="catEditName" className="text-xs font-medium">
                  Category Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="catEditName"
                  value={formName}
                  onChange={(e) => {
                    setFormName(e.target.value);
                    setFormError("");
                  }}
                  className="h-9 text-sm font-medium"
                  autoFocus
                />
                {formError ? <p className="text-xs text-destructive">{formError}</p> : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="catEditDesc" className="text-xs font-medium">
                  Category Summary & Scope
                </Label>
                <Textarea
                  id="catEditDesc"
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="text-xs resize-none"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingCategory(null)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="text-xs gap-1.5">
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DELETE CATEGORY CONFIRMATION DIALOG */}
      <Dialog
        open={Boolean(deletingCategory)}
        onOpenChange={(open) => !open && setDeletingCategory(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="gap-2">
            <div className="flex items-center gap-2.5 text-destructive">
              <span className="grid size-9 place-items-center rounded-lg bg-destructive-soft">
                <AlertTriangle className="size-5" />
              </span>
              <DialogTitle className="text-base">Delete Course Category</DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Are you sure you want to delete{" "}
              <strong className="text-foreground font-semibold">"{deletingCategory?.name}"</strong>?
              {deletingCategory && deletingCategory.courseCount > 0
                ? ` Its ${deletingCategory.courseCount} ${deletingCategory.courseCount === 1 ? "course moves" : "courses move"} to the category you choose below; nothing else changes for students.`
                : " It has no courses."}
            </DialogDescription>
          </DialogHeader>
          {deletingCategory && deletingCategory.courseCount > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="catMoveTo" className="text-xs font-medium">
                Move its courses to <span className="text-destructive">*</span>
              </Label>
              <Select value={moveTo} onValueChange={setMoveTo}>
                <SelectTrigger id="catMoveTo" className="h-9 text-xs">
                  <SelectValue placeholder="Select a category" />
                </SelectTrigger>
                <SelectContent>
                  {categories
                    .filter((c) => c.id !== deletingCategory.id)
                    .map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-0 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeletingCategory(null)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void handleDeleteConfirm()}
              disabled={busy}
              className="text-xs gap-1.5"
            >
              <Trash2 className="size-3.5" />
              {busy ? "Deleting…" : "Yes, Delete Category"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type InstructorStatusLabel = "Active" | "Inactive";

/** Initials for the avatar tile (titles like "Dr." / "Engr." are skipped). */
function instructorInitials(name: string) {
  return (
    name
      .replace(/^(Dr\.|Engr\.|Capt\. \(R\))\s*/, "")
      .split(/\s+/)
      .map((n) => n[0] ?? "")
      .slice(0, 2)
      .join("")
      .toUpperCase() || "IN"
  );
}

function CourseInstructorsPanel({ onAddCourse }: { onAddCourse: () => void }) {
  const instructorsQuery = useCourseInstructorList();
  const instructors = (instructorsQuery.data ?? []).map((i) => ({
    ...i,
    role: i.title,
    avatar: instructorInitials(i.name),
    statusLabel: (i.status === "active" ? "Active" : "Inactive") as InstructorStatusLabel,
  }));
  const actions = useCourseActionsApi();

  // Dialog states
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingInstructor, setEditingInstructor] = useState<ApiCourseInstructor | null>(null);
  const [deletingInstructor, setDeletingInstructor] = useState<ApiCourseInstructor | null>(null);

  // Form states for Add / Edit
  const [formName, setFormName] = useState("");
  const [formRole, setFormRole] = useState("");
  const [formStatus, setFormStatus] = useState<InstructorStatusLabel>("Active");
  const [formRating, setFormRating] = useState(""); // optional, staff-entered; never pre-filled

  const handleOpenAdd = () => {
    setFormName("");
    setFormRole("");
    setFormStatus("Active");
    setFormRating("");
    setIsAddOpen(true);
  };

  const handleOpenEdit = (inst: ApiCourseInstructor) => {
    setEditingInstructor(inst);
    setFormName(inst.name);
    setFormRole(inst.title);
    setFormStatus(inst.status === "active" ? "Active" : "Inactive");
    setFormRating(inst.rating !== null ? inst.rating.toFixed(1) : "");
  };

  const saveInstructor = async (existing: ApiCourseInstructor | null) => {
    if (!formName.trim() || !formRole.trim()) {
      toast.error("Please fill in both Name and Professional Role.");
      return;
    }
    const body = {
      name: formName.trim(),
      title: formRole.trim(),
      status: formStatus === "Active" ? ("active" as const) : ("inactive" as const),
      rating: formRating.trim() === "" ? null : Number(formRating),
    };
    try {
      if (existing) {
        await actions.updateInstructor(existing.id, body);
        toast.success("Instructor updated successfully", {
          description: `Details for ${body.name} have been saved.`,
        });
        setEditingInstructor(null);
      } else {
        const created = await actions.createInstructor(body);
        toast.success("Instructor added successfully", {
          description: `${created.name} was added to the faculty directory.`,
        });
        setIsAddOpen(false);
      }
    } catch (error) {
      toast.error(firstErrorMessage(error, "Couldn't save the instructor."));
    }
  };

  const handleSaveAdd = (e: React.FormEvent) => {
    e.preventDefault();
    void saveInstructor(null);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingInstructor) void saveInstructor(editingInstructor);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingInstructor) return;
    try {
      await actions.deleteInstructor(deletingInstructor.id);
      toast.success("Instructor removed", {
        description: `${deletingInstructor.name} was deleted from the directory.`,
      });
    } catch (error) {
      // Instructors still assigned to courses can't be removed (409).
      toast.error(errorMessage(error, "Couldn't remove the instructor."));
    } finally {
      setDeletingInstructor(null);
    }
  };

  const ratings = instructors.map((i) => i.rating).filter((r): r is number => r !== null);
  const averageRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0;
  const activeCourses = instructors.reduce((acc, i) => acc + i.activeCourseCount, 0);
  const learners = instructors.reduce((acc, i) => acc + i.studentCount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Instructors & Faculty"
        description="Qualified practitioners, chartered trainers, and certified assessors delivering TST curriculum."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenAdd}
              className="h-9 gap-1.5 shadow-2xs"
            >
              <UserPlus className="size-4" />
              Add Instructor
            </Button>
            <Button size="sm" className="h-9 gap-1.5 shadow-xs" onClick={onAddCourse}>
              <Plus className="size-4" />
              Add Course
            </Button>
          </div>
        }
      />

      {/* Stats row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
        <StatCard
          label="Certified Faculty"
          value={String(instructors.length)}
          changeLabel={`${instructors.filter((i) => i.status === "active").length} active trainers`}
          icon={<GraduationCap className="size-4" />}
        />
        <StatCard
          label="Active Curriculum"
          value={`${activeCourses} Courses`}
          changeLabel="active in the TST catalogue"
          icon={<BookOpen className="size-4" />}
        />
        <StatCard
          label="Avg. Staff-Entered Rating"
          value={ratings.length ? `${averageRating.toFixed(1)} / 5.0` : "—"}
          changeLabel="entered by staff; not learner feedback"
          icon={<Star className="size-4" />}
        />
        <StatCard
          label="Learners Trained"
          value={formatNumber(learners)}
          changeLabel="Corporate & private students"
          icon={<Users className="size-4" />}
        />
      </div>

      {instructorsQuery.loading ? (
        <div className="rounded-xl border border-border bg-card shadow-card">
          <LoadingState rows={4} />
        </div>
      ) : instructorsQuery.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={instructorsQuery.refetch} />
        </div>
      ) : instructors.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <EmptyState title="No instructors yet" description="Add a trainer to assign courses." />
        </div>
      ) : null}

      {/* Instructor Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2">
        {instructors.map((inst) => {
          const assignedCourses = inst.courses;
          return (
            <div
              key={inst.id}
              className="rounded-xl border border-border bg-card p-5 shadow-card hover:shadow-elevated transition-all flex flex-col justify-between group"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="grid size-12 place-items-center rounded-xl bg-[#013565] text-white font-bold text-sm shadow-xs shrink-0">
                      {inst.avatar}
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                        {inst.name}
                      </h3>
                      <p className="text-xs text-muted-foreground">{inst.role}</p>
                    </div>
                  </div>

                  {/* Actions & Status */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge
                      variant={inst.status === "active" ? "outline" : "secondary"}
                      className={`text-[10px] font-mono ${
                        inst.status === "active"
                          ? "text-success border-success/30 bg-success-soft/50"
                          : "text-muted-foreground"
                      }`}
                    >
                      {inst.statusLabel}
                    </Badge>

                    {/* Actions Menu */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-foreground"
                        >
                          <MoreHorizontal className="size-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem
                          onClick={() => handleOpenEdit(inst)}
                          className="cursor-pointer gap-2"
                        >
                          <Edit3 className="size-3.5 text-muted-foreground" />
                          <span>Edit Faculty</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setDeletingInstructor(inst)}
                          className="cursor-pointer gap-2 text-destructive focus:text-destructive focus:bg-destructive-soft"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Assigned Courses List */}
                <div className="space-y-1.5 pt-1">
                  <p className="text-xs text-muted-foreground font-medium flex items-center justify-between">
                    <span>Assigned Courses:</span>
                    <span className="text-[11px] font-mono">
                      ★ {inst.rating !== null ? inst.rating.toFixed(1) : "—"}
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {assignedCourses.length > 0 ? (
                      assignedCourses.map((c) => (
                        <Badge key={c.id} variant="secondary" className="text-[11px]">
                          {c.title}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground italic">
                        Curriculum pending assignment
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Bottom Card Actions */}
              <div className="pt-4 mt-4 border-t border-border flex items-center justify-between text-xs">
                <div className="flex items-center gap-1 text-muted-foreground">
                  <Award className="size-3.5 text-primary" />
                  <span>Certified Assessor</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenEdit(inst)}
                    className="h-7 text-xs px-2 gap-1 text-muted-foreground hover:text-foreground"
                  >
                    <Edit3 className="size-3" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-2"
                    onClick={onAddCourse}
                  >
                    Assign Course
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ADD INSTRUCTOR DIALOG */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveAdd}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <UserPlus className="size-4.5 text-primary" />
                Add New Faculty Member
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Register a certified trainer or lead auditor for course delivery.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="addName" className="text-xs font-medium">
                  Full Name & Title <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="addName"
                  placeholder="e.g. Engr. Hamza Rashid (CSP)"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="h-9 text-sm"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="addRole" className="text-xs font-medium">
                  Professional Role / Specialty <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="addRole"
                  placeholder="e.g. Senior Process Safety & Risk Lead"
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="addStatus" className="text-xs font-medium">
                    Faculty Status
                  </Label>
                  <Select value={formStatus} onValueChange={(v: any) => setFormStatus(v)}>
                    <SelectTrigger id="addStatus" className="h-9 text-xs">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="addRating" className="text-xs font-medium">
                    Staff-entered rating (optional)
                  </Label>
                  <Input
                    id="addRating"
                    value={formRating}
                    onChange={(e) => setFormRating(e.target.value)}
                    className="h-9 text-xs font-mono"
                    placeholder="5.0"
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsAddOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="text-xs gap-1.5">
                <UserPlus className="size-3.5" />
                Add Instructor
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT INSTRUCTOR DIALOG */}
      <Dialog
        open={Boolean(editingInstructor)}
        onOpenChange={(open) => !open && setEditingInstructor(null)}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveEdit}>
            <DialogHeader>
              <DialogTitle className="text-base flex items-center gap-2">
                <Edit3 className="size-4.5 text-primary" />
                Edit Faculty Profile
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Update credentials, designation, and active teaching status.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="editName" className="text-xs font-medium">
                  Full Name & Title <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="editName"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="h-9 text-sm"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="editRole" className="text-xs font-medium">
                  Professional Role / Specialty <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="editRole"
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="editStatus" className="text-xs font-medium">
                    Faculty Status
                  </Label>
                  <Select value={formStatus} onValueChange={(v: any) => setFormStatus(v)}>
                    <SelectTrigger id="editStatus" className="h-9 text-xs">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="editRating" className="text-xs font-medium">
                    Cohort Rating
                  </Label>
                  <Input
                    id="editRating"
                    value={formRating}
                    onChange={(e) => setFormRating(e.target.value)}
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingInstructor(null)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="text-xs gap-1.5">
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DELETE INSTRUCTOR CONFIRMATION DIALOG */}
      <Dialog
        open={Boolean(deletingInstructor)}
        onOpenChange={(open) => !open && setDeletingInstructor(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="gap-2">
            <div className="flex items-center gap-2.5 text-destructive">
              <span className="grid size-9 place-items-center rounded-lg bg-destructive-soft">
                <AlertTriangle className="size-5" />
              </span>
              <DialogTitle className="text-base">Remove Faculty Member</DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Are you sure you want to remove{" "}
              <strong className="text-foreground font-semibold">
                "{deletingInstructor?.name}"
              </strong>{" "}
              from the faculty directory? Instructors still assigned to courses can't be removed —
              assign those courses to someone else first, or mark the instructor inactive.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeletingInstructor(null)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void handleDeleteConfirm()}
              className="text-xs gap-1.5"
            >
              <Trash2 className="size-3.5" />
              Yes, Remove Instructor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
