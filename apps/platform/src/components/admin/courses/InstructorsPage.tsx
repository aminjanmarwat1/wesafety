import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, Info, Mail, Search, UserRoundX, Users, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useInstructors } from "@/hooks/useAdminCourses";
import { formatNumber, initials } from "@/lib/format";
import { formatDay } from "../students/studentMeta";

/** Read-only directory: instructor accounts are created and managed by Super Admins. */
export function InstructorsPage() {
  const instructors = useInstructors();
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const rows = (instructors.data ?? []).filter(
    (i) =>
      !term ||
      [i.name, i.title, i.email, ...i.categories].some((field) =>
        field.toLowerCase().includes(term),
      ),
  );

  return (
    <PageContainer>
      <PageHeader
        title="Instructors"
        description="Who teaches each course, and how many students they reach."
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, title or subject…"
            aria-label="Search instructors"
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
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5" />
          Instructor accounts are managed by a Super Admin.
        </p>
      </div>

      {instructors.loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((key) => (
            <Skeleton key={key} className="h-52 rounded-xl" />
          ))}
        </div>
      ) : instructors.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={instructors.refetch} />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card shadow-card">
          <EmptyState
            icon={<UserRoundX className="size-5" />}
            title={`No instructors match "${search.trim()}"`}
            description="Try another name or subject."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((instructor) => (
            <article
              key={instructor.id}
              className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card"
            >
              <div className="flex items-start gap-3">
                <span
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary"
                  aria-hidden="true"
                >
                  {initials(instructor.name.replace(/^(Dr\.|Engr\.|Capt\. \(R\))\s*/, ""))}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-semibold text-foreground">{instructor.name}</h2>
                  <p className="truncate text-xs text-muted-foreground">{instructor.title}</p>
                </div>
              </div>
              <p className="mt-3 line-clamp-2 flex-1 text-sm text-muted-foreground">
                {instructor.bio}
              </p>
              {instructor.categories.length ? (
                <p className="mt-3 truncate text-xs text-muted-foreground">
                  Teaches: {instructor.categories.join(", ")}
                </p>
              ) : null}
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border/60 pt-3 text-sm">
                <Link
                  to="/admin/courses"
                  search={{ instructor: instructor.id }}
                  className="flex items-center gap-2 rounded-md outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <BookOpen className="size-4 text-muted-foreground" />
                  <span>
                    <span className="font-semibold">{instructor.courseCount}</span> courses
                    <span className="block text-[11px] text-muted-foreground">
                      {instructor.publishedCount} published
                    </span>
                  </span>
                </Link>
                <span className="flex items-center gap-2">
                  <Users className="size-4 text-muted-foreground" />
                  <span>
                    <span className="font-semibold">{formatNumber(instructor.studentCount)}</span>{" "}
                    students
                    <span className="block text-[11px] text-muted-foreground">
                      Since {formatDay(instructor.joinedAt)}
                    </span>
                  </span>
                </span>
              </div>
              <a
                href={`mailto:${instructor.email}`}
                className="mt-3 flex items-center gap-1.5 truncate rounded-sm text-xs text-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                <Mail className="size-3.5 shrink-0" />
                {instructor.email}
              </a>
            </article>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
