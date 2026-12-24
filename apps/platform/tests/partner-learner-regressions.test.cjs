const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const runtime = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const noop = () => {};
const state = (data, extra = {}) => ({
  data,
  error: false,
  loading: false,
  refetch: noop,
  ...extra,
});
const primitive = ({ children }) => React.createElement("div", null, children);

// Render actual changed components and execute their handlers with isolated hooks. No HTTP,
// sessions, application bootstrap, deployment environment or database is loaded.
function fixture(file, overrides = {}) {
  const captures = [];
  const pure = new Set([
    "src/lib/format.ts",
    "src/components/student/studentMeta.ts",
    "src/components/student/settings/settingsMeta.ts",
    "src/components/sales-agent/settings/settingsMeta.ts",
    "src/services/salesAgentPortalApi.ts",
    "src/components/affiliate/settings/settingsMeta.ts",
    "src/components/affiliate/settings/useAffiliateSettingsForm.ts",
    "src/components/student/payments/paymentMeta.ts",
    "src/components/sales-agent/orders/orderMeta.ts",
    "src/components/sales-agent/customers/customerMeta.ts",
    "src/components/sales-agent/enrollments/EnrollmentProgress.tsx",
  ]);
  const recordJsx =
    (method) =>
    (type, props, ...args) => {
      if (typeof type === "string" && (props?.onSubmit || props?.onClick))
        captures.push({ type, ...props });
      return runtime[method](type, props, ...args);
    };
  const settingsBits = {
    SettingsCard: ({ title, description, children }) =>
      React.createElement("section", null, title, description, children),
    SettingRow: ({ label, description, children }) =>
      React.createElement("div", null, label, description, children),
    ToggleRow: ({ label, description, checked, disabled }) =>
      React.createElement(
        "label",
        null,
        label,
        description,
        React.createElement("input", { type: "checkbox", checked, disabled, readOnly: true }),
      ),
    SelectControl: ({ id, value, options = [] }) =>
      React.createElement(
        "select",
        { id, value, onChange: noop },
        options.map((o) =>
          React.createElement("option", { key: o.value, value: o.value }, o.label),
        ),
      ),
    SaveBar: primitive,
    NotAvailable: primitive,
  };
  function load(current) {
    const module = { exports: {} };
    const resolve = (name) => {
      if (Object.hasOwn(overrides, name)) return overrides[name];
      if (name === "react" || name === "lucide-react") return require(name);
      if (name === "react/jsx-runtime")
        return { ...runtime, jsx: recordJsx("jsx"), jsxs: recordJsx("jsxs") };
      if (name === "sonner") return { toast: { success: noop, error: noop, info: noop } };
      if (name === "@/lib/utils") return { cn: (...args) => args.filter(Boolean).join(" ") };
      if (name === "@/lib/dateRange") return { dateRangeBounds: () => null };
      if (name === "@/components/ui/button")
        return {
          Button: (props) => {
            captures.push({ type: "Button", ...props });
            return props.asChild
              ? props.children
              : React.createElement("button", {
                  disabled: props.disabled,
                  type: props.type,
                  title: props.title,
                  onClick: props.onClick,
                  children: props.children,
                });
          },
        };
      if (name.endsWith("/SettingsBits")) return settingsBits;
      if (name.endsWith("/FormBits"))
        return {
          FormField: ({ label, children }) => React.createElement("div", null, label, children),
        };
      if (name.endsWith("/AdminKpiCard"))
        return {
          AdminKpiCard: ({ label, value, hint }) =>
            React.createElement("p", null, label, value, hint),
        };
      if (name.endsWith("/formUtils")) return { focusById: noop, inputA11y: () => ({}) };
      if (name === "@/components/common/states")
        return {
          ErrorState: ({ title, description, onRetry }) =>
            React.createElement(
              "div",
              { role: "alert" },
              title,
              description,
              settingsBits.SettingRow({
                children: resolve("@/components/ui/button").Button({
                  children: "Try again",
                  onClick: onRetry,
                }),
              }),
            ),
          EmptyState: ({ title, description, action }) =>
            React.createElement("div", null, title, description, action),
        };
      if (name === "@/components/layout/PageContainer")
        return {
          PageContainer: primitive,
          PageHeader: ({ title, description }) =>
            React.createElement("header", null, title, description),
        };
      if (name === "@tanstack/react-router")
        return { Link: ({ to, children }) => React.createElement("a", { href: to }, children) };
      const resolved = name.startsWith("@/")
        ? `src/${name.slice(2)}`
        : name.startsWith(".")
          ? path.posix.normalize(path.posix.join(path.posix.dirname(current), name))
          : null;
      if (resolved) {
        for (const extension of [".ts", ".tsx"]) {
          const candidate = `${resolved}${extension}`;
          if (pure.has(candidate)) return load(candidate);
        }
      }
      return new Proxy({}, { get: () => primitive });
    };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, current), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    vm.runInNewContext(
      code,
      { module, exports: module.exports, require: resolve, Date, Intl },
      {
        filename: current,
      },
    );
    return module.exports;
  }
  return { exports: load(file), captures };
}

const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));

test("learner certificates distinguish unavailable authority from empty credentials and transport failure", () => {
  for (const code of ["lms_certificates_unavailable", null]) {
    let retried = 0;
    const f = fixture("src/components/student/certificates/CertificatesPage.tsx", {
      "@/hooks/useStudentPortal": {
        useStudentCertificates: () =>
          state(undefined, {
            error: true,
            errorCode: code,
            refetch: () => retried++,
          }),
      },
    });
    const html = render(f.exports.CertificatesPage, {
      selectedId: null,
      onSelect: noop,
      status: "all",
      onStatus: noop,
    });
    assert.match(
      html,
      code ? /Certificate status unavailable/ : /We couldn&#x27;t load your certificates/,
    );
    assert.doesNotMatch(html, /No certificates yet|All issued|Total Certificates/);
    f.captures.find((c) => c.children === "Try again").onClick();
    assert.equal(retried, 1);
  }
});

test("sales enrollment detail does not invent a class time or LMS learning results", () => {
  const f = fixture("src/components/sales-agent/enrollments/EnrollmentDrawer.tsx", {
    "@/hooks/useSalesAgentPortal": {
      useSalesEnrollment: () =>
        state({
          row: {
            id: "EN-fixture",
            student: "Fixture",
            course: "Course",
            stage: "completed",
            startsAt: "2026-10-12",
            endsAt: "2026-10-19",
            days: 7,
            progress: 100,
            day: 7,
          },
          order: { id: "OR-fixture", payment: "paid", amount: 100, paid: 100, method: "cash" },
          student: { name: "Fixture", phone: "", email: null },
          milestones: [],
          activity: [],
        }),
    },
    "./enrollmentMeta": {
      STAGE: { completed: { label: "Completed", tone: "success" } },
      shortDay: (day) => day,
    },
  });
  const html = render(f.exports.EnrollmentDrawer, {
    id: "EN-fixture",
    onClose: noop,
    onPlace: noop,
  });
  assert.match(html, /Requested dates; LMS schedule not verified/);
  assert.match(html, /Unavailable until verified by the LMS/);
  assert.match(html, /Not verified by the LMS/);
  assert.doesNotMatch(html, /Starts 09:00|Issued|100%/);
});

test("member email descriptions explain independent channels and security exceptions", () => {
  for (const enabled of [true, false]) {
    const affiliate = fixture("src/components/affiliate/settings/SettingsSections.tsx", {
      "@/hooks/useAffiliatePortal": { useAffiliateMutations: () => ({ saveSettings: noop }) },
    }).exports.NotificationsSection;
    const settings = {
      notifications: { email: true, course: false, payouts: false },
      learning: { courseView: "grid" },
      savedAt: { learning: null, sales: null, display: null },
      emailDelivery: enabled,
    };
    const student = fixture("src/components/student/settings/StudentSettingsPage.tsx", {
      "@/hooks/useStudentPortal": {
        useSettingsActions: () => ({ updateSettings: noop }),
        useStudentSettings: () => state(settings),
      },
    }).exports.StudentSettingsPage;
    const sales = fixture("src/components/sales-agent/settings/SettingsPage.tsx", {
      "@/hooks/useSalesAgentPortal": {
        useSalesSettings: () => state(settings),
        useSalesMutations: () => ({ updateSettings: noop }),
      },
    }).exports.SettingsPage;
    for (const html of [
      render(affiliate, { view: settings, onDirtyChange: noop }),
      render(student, { section: "notifications", onSectionChange: noop }),
      render(sales, { section: "notifications", onSectionChange: noop }),
    ]) {
      assert.match(html, enabled ? /independently of the in-app switches/ : /In-app/);
      assert.match(html, /Security and account emails/);
      assert.doesNotMatch(html, /notifications I&#x27;ve turned on|notifications always appear/);
    }
  }
});

test("popular sorting is unavailable for new preferences and saved legacy sort is honest", () => {
  for (const sort of ["price", "popular"]) {
    const f = fixture("src/components/sales-agent/settings/SettingsPage.tsx", {
      "@/hooks/useSalesAgentPortal": {
        useSalesSettings: () => state({ sales: { courseView: sort }, savedAt: { sales: null } }),
        useSalesMutations: () => ({ updateSettings: noop }),
      },
    });
    const html = render(f.exports.SettingsPage, { section: "sales", onSectionChange: noop });
    assert.doesNotMatch(html, /Most popular first/);
    assert.match(html, /By price|Alphabetical/);
    assert.equal(html.includes('value="popular"'), sort === "popular");
    if (sort === "popular") assert.match(html, /Legacy setting \(alphabetical\)/);
  }
});

test("course catalog actions are disabled in both empty and filtered learner states", () => {
  for (const courses of [
    [],
    [
      {
        id: "course-fixture",
        title: "Fixture",
        code: "FIX",
        category: "Safety",
        instructor: null,
        awardingBody: "",
        status: "active",
        enrolledAt: "2026-01-01",
      },
    ],
  ]) {
    const f = fixture("src/components/student/courses/MyCoursesPage.tsx", {
      "@/hooks/useStudentPortal": {
        useStudentCourses: () => state(courses),
        useStudentSettings: () => state({ learning: { courseView: "grid" } }),
      },
    });
    const html = render(f.exports.MyCoursesPage, {
      state: {
        q: courses.length ? "absent" : "",
        status: "all",
        category: "all",
        instructor: "all",
      },
      onChange: noop,
    });
    assert.match(html, /LMS course catalog is not connected/);
    const action = f.captures.find((p) =>
      React.Children.toArray(p.children).includes("Course catalog unavailable"),
    );
    assert.ok(action && action.disabled && !action.onClick);
    assert.doesNotMatch(html, /Browse Courses|coming soon/);
  }
});

test("capped payment totals and filters declare their scope; full zero history stays a genuine total", () => {
  for (const total of [0, 101]) {
    const rows = total
      ? Array.from({ length: 100 }, (_, i) => ({
          id: `PMT-${i}`,
          type: "payment",
          description: "Fixture course · Cash",
          reference: { label: `ORD-${i}` },
          sourceStatus: "paid",
          sourceStatusLabel: "Paid",
          at: "2026-01-01T00:00:00Z",
          amount: 10,
        }))
      : [];
    const f = fixture("src/components/student/payments/StudentPaymentsPage.tsx", {
      "@/hooks/useStudentPortal": {
        useStudentPayments: () => state({ items: rows, total }),
        useStudentOrders: () => state([]),
      },
    });
    const html = render(f.exports.StudentPaymentsPage, {
      state: { q: "", status: "all", method: "all", date: { preset: "all" } },
      selectedId: null,
      onChange: noop,
      onSelect: noop,
    });
    if (total) {
      assert.match(html, /Spent in shown records/);
      assert.match(html, /latest 100 payment and refund records/);
      assert.match(html, /Older records are not searched/);
      assert.doesNotMatch(html, /Total Spent/);
    } else {
      assert.match(html, /Total Spent/);
      assert.doesNotMatch(html, /Older records/);
      assert.match(html, /PKR 0/);
    }
  }
});

test("customer API failure offers retry and blocks order submission", async () => {
  let retries = 0;
  let writes = 0;
  const f = fixture("src/components/sales-agent/orders/CreateOrderDrawer.tsx", {
    "@/hooks/useSalesAgentPortal": {
      useSalesOrderParties: () => state(undefined, { error: true, refetch: () => retries++ }),
      useSalesMutations: () => ({ createOrder: async () => writes++ }),
    },
    "../useSalesPreferences": {
      useCourseOptions: () => [],
      useCoursePrice: () => () => 0,
      useSalesTerms: () => ({
        rate: 10,
        pendingDays: 7,
        canDiscount: false,
        loading: false,
        error: false,
      }),
    },
  });
  const html = render(f.exports.CreateOrderDrawer, { open: true, onClose: noop, onCreated: noop });
  assert.match(html, /Customers could not be loaded/);
  f.captures.find((p) => p.children === "Try again").onClick();
  assert.equal(retries, 1);
  assert.ok(f.captures.find((p) => p.type === "submit").disabled);
  f.captures.find((p) => p.type === "form").onSubmit({ preventDefault: noop });
  await Promise.resolve();
  assert.equal(writes, 0);
});

test("failed course/pricing metadata is recoverable and never displayed as a zero-rate sale", () => {
  let retries = 0;
  const f = fixture("src/components/sales-agent/orders/CreateOrderDrawer.tsx", {
    "../useSalesPreferences": {
      useSalesTerms: () => ({ error: true, loading: false, rate: 0, refetch: () => retries++ }),
    },
  });
  const html = render(f.exports.CreateOrderDrawer, { open: true, onClose: noop, onCreated: noop });
  assert.match(html, /Course and pricing data could not be loaded/);
  assert.doesNotMatch(html, /earn 0%/);
  assert.ok(!f.captures.some((p) => p.type === "submit"));
  f.captures.find((p) => p.children === "Try again").onClick();
  assert.equal(retries, 1);
});

test("generated date options and a successful commercial-seat action make no LMS enrollment promise", async () => {
  const messages = [];
  const writes = [];
  const f = fixture("src/components/sales-agent/customers/CustomerActions.tsx", {
    sonner: { toast: { success: (...args) => messages.push(args), error: noop } },
    "@/hooks/useSalesAgentPortal": {
      useSalesCustomer: () =>
        state({
          lead: { id: "LEAD-fixture", name: "Fixture" },
          enrollments: [{ status: "awaiting", course: "Fixture course" }],
          customer: { courses: [] },
        }),
      useSalesMutations: () => ({
        enroll: async (...args) => {
          writes.push(args);
          return { course: "Fixture course" };
        },
      }),
    },
    "../useSalesPreferences": {
      useCourseOptions: () => [],
      useCoursePrice: () => () => 10,
      useSalesTerms: () => ({ batches: ["2026-10-12"] }),
    },
  });
  const html = render(f.exports.CustomerActionSheet, {
    target: { customerId: "STU-fixture", name: "Fixture", action: "enroll" },
    onClose: noop,
  });
  assert.match(html, /Proposed commercial start date/);
  assert.match(html, /LMS availability unconfirmed/);
  assert.match(html, /does not confirm enrollment in the LMS/);
  assert.doesNotMatch(html, /Next batch|09:00/);
  f.captures.find((p) => p.type === "form").onSubmit({ preventDefault: noop });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(writes.length, 1);
  assert.match(messages[0][0], /Commercial seat recorded/);
  assert.match(messages[0][1].description, /LMS access requires separate confirmation/);
});
