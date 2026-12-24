const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const passthrough = ({ children }) => React.createElement("div", null, children);
const mocks = new Proxy({}, { get: () => passthrough });
const state = (data, error = false) => ({ data, error, loading: false, refetch() {} });

// Execute the actual TSX components with isolated API hooks and simple UI primitives.
// No HTTP requests, real sessions, database changes or browser environment are involved.
function load(file, overrides = {}) {
  const module = { exports: {} };
  const resolve = (name) => {
    if (name in overrides) return overrides[name];
    if (name === "react" || name === "react/jsx-runtime" || name === "lucide-react")
      return require(name);
    if (name === "@/lib/utils") return { cn: (...args) => args.filter(Boolean).join(" ") };
    if (name === "@/lib/format") return load("src/lib/format.ts");
    if (name === "@/data/quickActions") return load("src/data/quickActions.ts");
    if (name === "@/components/common/StatCard") return load("src/components/common/StatCard.tsx");
    if (name.endsWith("/AdminKpiCard"))
      return load("src/components/admin/dashboard/AdminKpiCard.tsx");
    if (name === "@/components/common/states")
      return {
        ErrorState: ({ title = "Request failed" }) =>
          React.createElement("p", { role: "alert" }, title),
        EmptyState: ({ title }) => React.createElement("p", null, title),
        LoadingState: () => React.createElement("p", null, "Loading"),
      };
    if (name === "@/components/layout/PageContainer")
      return {
        PageContainer: passthrough,
        PageHeader: ({ title, description, actions }) =>
          React.createElement("header", null, title, description, actions),
      };
    if (name === "@/components/ui/tabs")
      return {
        Tabs: passthrough,
        TabsList: passthrough,
        TabsTrigger: passthrough,
        TabsContent: ({ value, children }) => (value === "overview" ? children : null),
      };
    if (name === "@/components/ui/button")
      return {
        Button: ({ children, disabled, onClick, title, asChild }) =>
          asChild
            ? children
            : React.createElement("button", { disabled, onClick, title }, children),
      };
    if (name === "@tanstack/react-router")
      return {
        createFileRoute: () => (config) => config,
        Link: ({ to, children }) => React.createElement("a", { href: to }, children),
        useNavigate: () => () => {},
      };
    return mocks;
  };
  const code = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(
    code,
    { module, exports: module.exports, require: resolve, Date, Intl },
    { filename: file },
  );
  return module.exports;
}

function dashboard({ overviewError = false, payoutError = false, cached = false } = {}) {
  const overview = state(
    !overviewError || cached
      ? {
          summary: {
            totalRevenue: 0,
            totalOrders: 0,
            activeAffiliates: 0,
            revenueChange: 20,
            ordersChange: null,
            affiliatesChange: 0,
          },
          topCourses: [],
          topAffiliates: [],
          recentActivity: [],
          recentOrders: [],
          revenueSeries: [],
          channelMix: [],
        }
      : undefined,
    overviewError,
  );
  const { Route } = load("src/routes/_shell.dashboard.index.tsx", {
    "@/hooks/useAnalytics": { useDashboardOverview: () => overview },
    "@/hooks/useCommissions": { useCommissionStats: () => state({ months: [] }) },
    "@/hooks/useWallet": { useWalletStats: () => state({ recent: [] }) },
    "@/hooks/usePayouts": {
      usePayoutStats: () => state({ open: { amount: 0 }, awaitingReview: 0 }, payoutError),
    },
    "@/hooks/useReports": { useReportExport: () => () => {} },
  });
  return renderToStaticMarkup(React.createElement(Route.component));
}

test("failed overview shows unavailable metrics and errors instead of empty results", () => {
  for (const cached of [false, true]) {
    const html = dashboard({ overviewError: true, cached });
    assert.equal((html.match(/Unavailable/g) || []).length, 3);
    for (const empty of [
      "No course sales",
      "No referred sales",
      "No activity yet",
      "No orders yet",
    ])
      assert.ok(!html.includes(empty));
    assert.ok((html.match(/role="alert"/g) || []).length >= 6);
    assert.ok(!html.includes(">20</span>"));
  }
});

test("successful zero data remains zero and correctly displays genuine empty results", () => {
  const html = dashboard();
  assert.ok(!html.includes("Unavailable"));
  assert.ok(html.includes("PKR 0"));
  assert.ok(html.includes("No course sales in the last 30 days"));
  assert.ok(html.includes("No referred sales in the last 30 days"));
});

test("payout failure is independent from a successful revenue overview", () => {
  const html = dashboard({ payoutError: true });
  assert.equal((html.match(/Unavailable/g) || []).length, 1);
  assert.ok(html.includes("No course sales in the last 30 days"));
  assert.ok(!html.includes("Current open requests: 0 awaiting review"));
});

test("both KPI components hide stale values/trends on error and preserve genuine zero on success", () => {
  for (const [file, name] of [
    ["src/components/common/StatCard.tsx", "StatCard"],
    ["src/components/admin/dashboard/AdminKpiCard.tsx", "AdminKpiCard"],
  ]) {
    const Component = load(file)[name];
    const props = {
      label: "Metric",
      value: "9876",
      change: 42,
      hint: "stale hint",
      changeLabel: "stale hint",
      icon: null,
    };
    const failed = renderToStaticMarkup(React.createElement(Component, { ...props, error: true }));
    assert.ok(failed.includes("Unavailable"));
    assert.ok(!failed.includes("9876") && !failed.includes("stale hint") && !failed.includes("42"));
    const zero = renderToStaticMarkup(
      React.createElement(Component, { ...props, value: "0", change: null }),
    );
    assert.ok(zero.includes(">0</p>"));
    const loading = renderToStaticMarkup(
      React.createElement(Component, { ...props, loading: true }),
    );
    assert.ok(loading.includes('aria-busy="true"'));
    assert.ok(!loading.includes("9876"));
  }
});

test("fixed overview period is text; unrelated widgets have explicit periods; export stays 30d", () => {
  const html = dashboard();
  assert.ok(html.includes("Revenue, orders and sales export: last 30 days"));
  assert.ok(!/<button[^>]*>[^<]*Last 30 days/.test(html));
  assert.ok(html.includes("last 12 months") && html.includes("across all dates"));
  assert.match(read("src/routes/_shell.dashboard.index.tsx"), /date: \{ preset: "30d" \}/);
  assert.match(
    read("api/app/Services/DashboardService.php"),
    /\$period = Period::resolve\('30d'\)/,
  );
});

test("unsupported custom range is absent from both Activity selectors", () => {
  for (const file of [
    "src/routes/_shell.dashboard.index.tsx",
    "src/components/activity/ActivityFilters.tsx",
  ]) {
    assert.ok(!read(file).includes('<SelectItem value="custom">'));
  }
});

test("study nudge is visibly draft-only and cannot dispatch", () => {
  const source = read("src/routes/_shell.enrollments.index.tsx");
  assert.ok(
    source.includes("Draft Study Nudge") && source.includes("This draft is not saved or sent"),
  );
  assert.ok(
    !source.includes("Dispatch Nudge") &&
      !source.includes("handleSendReminder") &&
      !source.includes("Send Cohort Nudge"),
  );
  assert.match(source, /<Button[^>]*disabled[^>]*>\s*Delivery unavailable/);
});

test("learner loyalty failure is independent of the learner dashboard", () => {
  const data = {
    student: { name: "Learner", studentId: "STU-TEST" },
    featured: null,
    courses: [],
    activity: [],
    kpis: { enrolled: 0, active: 0, completed: 0, certificates: 0 },
  };
  for (const error of [false, true]) {
    const { StudentDashboardPage } = load(
      "src/components/student/dashboard/StudentDashboardPage.tsx",
      {
        "@/hooks/useStudentPortal": { useStudentDashboard: () => state(data) },
        "@/hooks/useLoyalty": {
          useMyLoyalty: () =>
            state({ available: 0, tier: "Bronze", nextTier: "Silver", toNextTier: 100 }, error),
        },
        "@/lib/studentAuth": { getStudentSession: () => null },
        "../studentMeta": { initials: () => "L", soon: () => () => {} },
      },
    );
    const html = renderToStaticMarkup(React.createElement(StudentDashboardPage));
    assert.equal(html.includes("Loyalty points unavailable"), error);
    assert.equal(html.includes("Unavailable"), error);
    if (!error) assert.ok(html.includes("0 points"));
  }
});

test("learner loyalty uses a loading state while its separate request is pending", () => {
  const { StudentDashboardPage } = load(
    "src/components/student/dashboard/StudentDashboardPage.tsx",
    {
      "@/hooks/useStudentPortal": {
        useStudentDashboard: () =>
          state({
            student: { name: "Learner", studentId: "STU-TEST" },
            featured: null,
            courses: [],
            activity: [],
            kpis: { enrolled: 0, active: 0, completed: 0, certificates: 0 },
          }),
      },
      "@/hooks/useLoyalty": { useMyLoyalty: () => ({ ...state(undefined), loading: true }) },
      "@/lib/studentAuth": { getStudentSession: () => null },
      "../studentMeta": { initials: () => "L", soon: () => () => {} },
    },
  );
  const html = renderToStaticMarkup(React.createElement(StudentDashboardPage));
  assert.ok(html.includes('aria-busy="true"'));
  assert.ok(!html.includes("0 points") && !html.includes("Unavailable"));
});
