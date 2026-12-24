const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { execFile } = require("node:child_process");
const ts = require("typescript");
const React = require("react");

// Regressions for the full-system test fixes (P10, ADM-14, ADM-15, P11). Actual application modules
// run with isolated hooks/APIs: no HTTP, session, deployment environment or database is loaded.
const root = path.resolve(__dirname, "..");
// Run in a zone far from Pakistan so browser-zone formatting can't pass the PKT check by accident.
process.env.TZ = "America/New_York";
const pass = ({ children }) => React.createElement("div", null, children);
const unknown = new Proxy({}, { get: () => pass });

function load(file, overrides = {}, { globals = {}, expose = [] } = {}) {
  const module = { exports: {} };
  const resolve = (name) => {
    if (name in overrides) return overrides[name];
    if (["react", "react/jsx-runtime", "lucide-react"].includes(name)) return require(name);
    if (name === "@tanstack/react-router")
      return { createFileRoute: () => (config) => config, Link: pass, useNavigate: () => () => {} };
    return unknown;
  };
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(
    `${code}\n${expose.map((name) => `module.exports.${name} = ${name};`).join("\n")}`,
    { module, exports: module.exports, require: resolve, Date, Intl, JSON, Math, ...globals },
    { filename: file },
  );
  return module.exports;
}

/** Minimal hook runtime: re-render by calling run() again; effects run on demand. */
function hookRuntime() {
  const slots = [];
  const effects = [];
  let cursor = 0;
  return {
    effects,
    reset: () => {
      cursor = 0;
    },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [
          slots[index],
          (next) => {
            slots[index] = typeof next === "function" ? next(slots[index]) : next;
          },
        ];
      },
      useEffect: (effect) => effects.push(effect),
      useCallback: (callback) => callback,
    },
  };
}

test("P10: suspended and cancelled sales seats are never shown as in progress (PHP)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "sales-enrollment-status.test.php")],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /7 sales enrollment status checks passed\./);
});

test("P10: sales stage and status labels cover suspended and make no certificate claim", () => {
  const stages = load("src/components/sales-agent/enrollments/enrollmentMeta.ts");
  assert.ok(stages.ENROLLMENT_STAGES.includes("suspended"));
  assert.equal(stages.STAGE.suspended.label, "Suspended");
  assert.doesNotMatch(stages.STAGE.completed.hint, /certificate/i);
  const meta = load("src/components/sales-agent/customers/customerMeta.ts");
  assert.equal(meta.ENROLLMENT_STATUS.suspended.label, "Suspended");
});

test("ADM-14: Super Admin quick-action favourites persist under their own key across reloads", () => {
  const storage = new Map();
  const window = {
    localStorage: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) },
  };
  const mount = () => {
    const rt = hookRuntime();
    const { useQuickActionPrefs } = load(
      "src/hooks/useQuickActionPrefs.ts",
      { react: rt.react },
      { globals: { window } },
    );
    const opts = { storageKey: "tst.superAdmin.quickActions", defaultFavorites: ["a", "b"] };
    const run = () => {
      rt.reset();
      return useQuickActionPrefs(opts);
    };
    run();
    rt.effects.shift()(); // read storage after mount
    return run;
  };
  let run = mount();
  assert.deepEqual([...run().prefs.favorites], ["a", "b"], "first visit starts from the defaults");
  assert.equal(run().prefs.recent.length, 0, "no invented history");
  run().toggleFavorite("a");
  run().markUsed("b");
  run = mount(); // reload
  const prefs = run().prefs;
  assert.deepEqual(
    [...prefs.favorites],
    ["b"],
    "unfavourited action stays unfavourited after reload",
  );
  assert.equal(prefs.recent[0].id, "b", "last use survives reload");
  assert.ok(!storage.has("tst.admin.quickActions"), "Admin preferences untouched");
});

test("ADM-15: audit-log times are PKT and Export reads every page, warning at the cap", async () => {
  const downloads = [];
  const toasts = [];
  const pages = { total: 0, totalPages: 0, calls: [] };
  const route = load(
    "src/routes/_shell.audit-logs.index.tsx",
    {
      "@/api/activity": {
        activityApi: {
          list: async (q) => {
            pages.calls.push(q);
            const count = Math.min(q.pageSize, pages.total - (q.page - 1) * q.pageSize);
            return {
              total: pages.total,
              totalPages: pages.totalPages,
              items: Array.from({ length: Math.max(0, count) }, (_, i) => ({
                id: `LOG-${q.page}-${i}`,
                actor: { name: "A", role: "Admin" },
                title: "t",
                description: "d",
                record: null,
                ipAddress: null,
                occurredAt: "2026-10-10T19:30:00Z",
                status: "success",
              })),
            };
          },
        },
      },
      "@/api/client": { errorMessage: (_e, f) => f },
      "@/components/admin/students/studentMeta": {
        downloadCsv: (name, header, rows) => downloads.push({ name, header, rows }),
      },
      sonner: {
        toast: {
          success: (m) => toasts.push(["success", m]),
          warning: (m) => toasts.push(["warning", m]),
          error: (m) => toasts.push(["error", m]),
        },
      },
    },
    { expose: ["toLog", "exportAllCsv"] },
  );
  // 19:30 UTC = 00:30 next day in Pakistan (UTC+5), whatever this machine's zone is.
  const log = route.toLog({
    id: "X",
    actor: { name: "A", role: "Admin" },
    title: "t",
    description: "d",
    record: null,
    ipAddress: null,
    occurredAt: "2026-10-10T19:30:00Z",
    status: "success",
  });
  assert.match(log.at, /11 Oct 2026/);
  assert.match(log.at, /00:30/);

  pages.total = 250;
  pages.totalPages = 3;
  await route.exportAllCsv("audit", { category: "all", search: "x", range: "all" });
  assert.equal(pages.calls.length, 3, "all three pages read");
  assert.ok(
    pages.calls.every((c) => c.pageSize === 100 && c.search === "x"),
    "same filter, 100/page",
  );
  assert.equal(downloads[0].rows.length, 250, "every matching entry exported");
  assert.match(downloads[0].header.join(), /Time \(PKT\)/);
  assert.ok(!toasts.some(([kind]) => kind === "warning"), "no cap warning below the limit");

  pages.calls = [];
  pages.total = 6000;
  pages.totalPages = 60;
  await route.exportAllCsv("audit", { category: "all", search: "", range: "all" });
  assert.equal(pages.calls.length, 50, "stops at the page cap");
  assert.ok(
    toasts.some(([kind, m]) => kind === "warning" && /5000 of 6000/.test(m)),
    "says the export was capped",
  );
});

test("P11: learner payment history reads every page, not only the newest 100", async () => {
  let options;
  const calls = [];
  const portal = load("src/hooks/useStudentPortal.ts", {
    "@tanstack/react-query": {
      useQuery: (o) => {
        options = o;
        return { data: undefined, error: null, isLoading: true, refetch() {} };
      },
      useMutation: () => ({}),
      useQueryClient: () => ({}),
    },
    "@/api/transactions": {
      transactionsApi: {
        list: async (q) => {
          calls.push(q);
          return {
            total: 250,
            totalPages: 3,
            page: q.page,
            items: Array.from({ length: q.page < 3 ? 100 : 50 }, (_, i) => ({
              id: `${q.page}-${i}`,
            })),
          };
        },
      },
    },
    react: { useMemo: (f) => f() },
  });
  portal.useStudentPayments();
  const result = await options.queryFn();
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.pageSize === 100 && c.view === "course"));
  assert.equal(result.items.length, 250, "all 250 records available to totals and filters");
  assert.equal(result.total, 250, "total > items.length only when the cap is reached");
});
