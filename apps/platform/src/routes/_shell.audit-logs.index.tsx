import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Coins,
  Download,
  FileCheck,
  Search,
  Shield,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { StatCard } from "@/components/common/StatCard";
import { DataTable, type Column } from "@/components/common/DataTable";
import { ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AdminPagination } from "@/components/admin/common/AdminPagination";
import { downloadCsv } from "@/components/admin/students/studentMeta";
import { activityApi, type ActivityEntry, type ActivityQuery } from "@/api/activity";
import { errorMessage } from "@/api/client";
import { useActivity } from "@/hooks/useActivity";

export const Route = createFileRoute("/_shell/audit-logs/")({
  head: () => ({
    meta: [
      { title: "Audit Logs — TST Platform" },
      {
        name: "description",
        content:
          "Who did what and when — the platform's audit trail of staff, system and financial events.",
      },
      { property: "og:title", content: "Audit Logs — TST Platform" },
    ],
  }),
  component: ActivityLogsPage,
});

type AuditLog = {
  id: string;
  actor: string;
  role: string;
  action: string;
  description: string;
  target: string;
  ip: string;
  at: string;
  status: ActivityEntry["status"];
};

const PAGE_SIZE = 25;

const toLog = (e: ActivityEntry): AuditLog => ({
  id: e.id,
  actor: e.actor.name,
  role: e.actor.role,
  action: e.title,
  description: e.description,
  target: e.record
    ? `${e.record.id}${e.record.label !== e.record.id ? ` · ${e.record.label}` : ""}`
    : "—",
  ip: e.ipAddress ?? "—",
  // Always Pakistan time, whatever the browser's zone — the table and the CSV say "PKT".
  at: new Date(e.occurredAt).toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
  status: e.status,
});

/** Largest page the activity API serves, and how many pages one export may fetch. */
const EXPORT_PAGE_SIZE = 100;
const EXPORT_MAX_PAGES = 50;

/**
 * Exports every entry matching the current tab and search — not just the page on screen — by
 * reading the API page by page. Very large results stop at EXPORT_MAX_PAGES × 100 rows and say so.
 */
async function exportAllCsv(name: string, query: ActivityQuery) {
  const rows: AuditLog[] = [];
  let totalPages = 1;
  let total = 0;
  for (let page = 1; page <= Math.min(totalPages, EXPORT_MAX_PAGES); page++) {
    const r = await activityApi.list({ ...query, page, pageSize: EXPORT_PAGE_SIZE });
    totalPages = r.totalPages;
    total = r.total;
    rows.push(...r.items.map(toLog));
  }
  exportCsv(name, rows);
  if (rows.length < total) {
    toast.warning(
      `Exported the newest ${rows.length} of ${total} entries. Narrow the search to export the rest.`,
    );
  }
}

function exportCsv(name: string, logs: AuditLog[]) {
  downloadCsv(
    `${name}-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Log ID", "Actor", "Role", "Action", "Description", "Target", "IP", "Time (PKT)", "Status"],
    logs.map((l) => [
      l.id,
      l.actor,
      l.role,
      l.action,
      l.description,
      l.target,
      l.ip,
      l.at,
      l.status,
    ]),
  );
  toast.success(`${logs.length} log entr${logs.length === 1 ? "y" : "ies"} exported.`);
}

/** One audit-log view (all / staff actions / financial), filtered and paginated on the server. */
function LogPanel({
  category,
  columns,
  searchPlaceholder,
  emptyTitle,
  stats,
  exportName,
  title,
  description,
  actions,
}: {
  category: ActivityQuery["category"];
  columns: Column<AuditLog>[];
  searchPlaceholder: string;
  emptyTitle: string;
  stats: (
    s: { total: number; today: number; failed: number; important: number },
    period: string,
  ) => React.ReactNode;
  exportName: string;
  title?: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useActivity({
    category: category ?? "all",
    search,
    range: "all",
    page,
    pageSize: PAGE_SIZE,
  });
  const logs = (q.data?.items ?? []).map(toLog);
  const [exporting, setExporting] = useState(false);
  const exportAll = async () => {
    setExporting(true);
    try {
      await exportAllCsv(exportName, { category: category ?? "all", search, range: "all" });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't export the audit log."));
    } finally {
      setExporting(false);
    }
  };
  const s = q.data?.stats ?? { total: 0, today: 0, failed: 0, important: 0 };
  return (
    <div className="space-y-6">
      {title ? (
        <PageHeader
          title={title}
          description={description}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              <Button
                size="sm"
                onClick={() => void exportAll()}
                disabled={!logs.length || exporting}
                title="Exports every entry matching this tab and search (times in PKT)"
              >
                <Download className="size-4 mr-2" />
                {exporting ? "Exporting…" : "Export all"}
              </Button>
            </div>
          }
        />
      ) : null}
      {stats(s, q.data?.period.label ?? "")}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-card p-3 rounded-lg border border-border">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9 h-9 text-xs"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          {q.data ? `${q.data.total} entries` : ""}
        </span>
      </div>
      {q.error ? (
        <ErrorState onRetry={q.refetch} />
      ) : (
        <DataTable
          columns={columns}
          rows={logs}
          getRowId={(l) => l.id}
          loading={q.loading}
          emptyTitle={emptyTitle}
          emptyDescription="Try broadening your search query."
        />
      )}
      {q.data && q.data.total > PAGE_SIZE ? (
        <AdminPagination
          label="Audit log pagination"
          page={q.data.page}
          pageCount={q.data.totalPages}
          pageSize={PAGE_SIZE}
          pageSizes={[PAGE_SIZE]}
          total={q.data.total}
          onPageChange={setPage}
          onPageSizeChange={() => undefined}
        />
      ) : null}
    </div>
  );
}

const statusBadge = (l: AuditLog) =>
  l.status === "failed" ? (
    <Badge variant="outline" className="ml-1 text-[10px] border-destructive/30 text-destructive">
      failed
    </Badge>
  ) : null;

function columns(labels: {
  id: string;
  actor: string;
  action: string;
  target: string;
  at: string;
}): Column<AuditLog>[] {
  return [
    {
      key: "id",
      header: labels.id,
      render: (l) => <span className="font-mono text-xs font-semibold text-primary">{l.id}</span>,
    },
    {
      key: "actor",
      header: labels.actor,
      render: (l) => (
        <div>
          <div className="font-medium text-foreground text-xs leading-tight">{l.actor}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {l.ip !== "—" ? l.ip : l.role}
          </div>
        </div>
      ),
    },
    {
      key: "action",
      header: labels.action,
      render: (l) => (
        <div className="max-w-[360px]">
          <span className="text-xs font-medium text-foreground">{l.action}</span>
          {statusBadge(l)}
          <div className="truncate text-[11px] text-muted-foreground" title={l.description}>
            {l.description}
          </div>
        </div>
      ),
    },
    {
      key: "target",
      header: labels.target,
      render: (l) => (
        <Badge variant="outline" className="text-xs font-mono">
          {l.target}
        </Badge>
      ),
    },
    {
      key: "at",
      header: labels.at,
      render: (l) => (
        <span className="text-xs text-muted-foreground whitespace-nowrap">{l.at}</span>
      ),
    },
  ];
}

function ActivityLogsPage() {
  const [tab, setTab] = useState("all");
  return (
    <PageContainer>
      <PageHeader
        title="Audit Logs"
        description="Who did what and when: administrator changes, financial operations, sign-ins and system events."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setTab("admin-actions")}>
              <Shield className="size-4 mr-2" />
              Admin Actions
            </Button>
            <Button variant="outline" size="sm" onClick={() => setTab("financial-logs")}>
              <FileCheck className="size-4 mr-2" />
              Financial Logs
            </Button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="admin-actions">Admin Actions</TabsTrigger>
          <TabsTrigger value="financial-logs">Financial Logs</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="space-y-6">
          <LogPanel
            category="all"
            exportName="audit-log"
            searchPlaceholder="Search logs by actor, action, or target..."
            emptyTitle="No audit logs matched"
            columns={columns({
              id: "Log ID",
              actor: "Actor & Source IP",
              action: "Operation Executed",
              target: "Target Entity",
              at: "Timestamp (PKT)",
            })}
            stats={(s) => (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Total Events Logged"
                  value={String(s.total)}
                  changeLabel="Kept in full — never purged"
                  icon={<Activity className="size-4" />}
                />
                <StatCard
                  label="Today"
                  value={String(s.today)}
                  changeLabel="Since midnight (PKT)"
                  icon={<CalendarClock className="size-4" />}
                />
                <StatCard
                  label="Financial & Security"
                  value={String(s.important)}
                  changeLabel="Payments, payouts, sign-ins, roles"
                  icon={<Shield className="size-4" />}
                />
                <StatCard
                  label="Failed or Flagged"
                  value={String(s.failed)}
                  changeLabel="Failures, rejections, mismatches"
                  icon={<AlertTriangle className="size-4" />}
                />
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="admin-actions">
          <LogPanel
            category="staff"
            exportName="admin-actions-log"
            title="Admin Actions Log"
            description="Operations performed by staff accounts — Super Admin and Admins."
            actions={
              <Button variant="outline" size="sm" onClick={() => setTab("all")}>
                All Logs
              </Button>
            }
            searchPlaceholder="Search administrator actions..."
            emptyTitle="No administrator action logs found"
            columns={columns({
              id: "Action ID",
              actor: "Administrator",
              action: "Change Made",
              target: "Record",
              at: "Execution Time",
            })}
            stats={(s) => (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mb-6">
                <StatCard
                  label="Staff Actions"
                  value={String(s.total)}
                  changeLabel="All time"
                  icon={<Shield className="size-4" />}
                />
                <StatCard
                  label="Today"
                  value={String(s.today)}
                  changeLabel="Since midnight (PKT)"
                  icon={<CalendarClock className="size-4" />}
                />
                <StatCard
                  label="Failed or Flagged"
                  value={String(s.failed)}
                  changeLabel="Refused or rejected operations"
                  icon={<AlertTriangle className="size-4" />}
                />
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="financial-logs">
          <LogPanel
            category="financial"
            exportName="financial-log"
            title="Financial Logs"
            description="Payments, commissions, wallet postings and payouts, as recorded by the platform."
            actions={
              <Button variant="outline" size="sm" onClick={() => setTab("all")}>
                All Logs
              </Button>
            }
            searchPlaceholder="Search financial movements..."
            emptyTitle="No financial audit logs found"
            columns={columns({
              id: "Log Ref",
              actor: "Authorizer / Officer",
              action: "Financial Operation",
              target: "Record",
              at: "Timestamp",
            })}
            stats={(s) => (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mb-6">
                <StatCard
                  label="Financial Events Logged"
                  value={String(s.total)}
                  changeLabel="All time"
                  icon={<Coins className="size-4" />}
                />
                <StatCard
                  label="Today"
                  value={String(s.today)}
                  changeLabel="Since midnight (PKT)"
                  icon={<CalendarClock className="size-4" />}
                />
                <StatCard
                  label="Failed or Flagged"
                  value={String(s.failed)}
                  changeLabel="Failed payments, rejected payouts, mismatches"
                  icon={<AlertTriangle className="size-4" />}
                />
              </div>
            )}
          />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}
