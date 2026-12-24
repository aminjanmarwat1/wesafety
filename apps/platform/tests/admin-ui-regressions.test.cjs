const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const pass = ({ children }) => React.createElement("div", null, children);
const unknown = new Proxy({}, { get: () => pass });
const query = (data, error = false) => ({ data, error, loading: false, refetch() {} });
const textOf = (node) =>
  Array.isArray(node)
    ? node.map(textOf).join("")
    : React.isValidElement(node)
      ? textOf(node.props.children)
      : typeof node === "string"
        ? node
        : "";

// Actual application code runs with isolated API hooks/UI primitives. No bootstrap,
// HTTP, browser session, deployment environment, provider or database is loaded.
function load(file, overrides = {}, { buttons = [], globals = {}, expose = [] } = {}) {
  const module = { exports: {} };
  const resolve = (name) => {
    if (name in overrides) return overrides[name];
    if (["react", "react/jsx-runtime", "lucide-react"].includes(name)) return require(name);
    if (name === "@/lib/utils") return { cn: (...args) => args.filter(Boolean).join(" ") };
    if (name === "@/lib/format") return load("src/lib/format.ts");
    if (name === "@/data/quickActions") return load("src/data/quickActions.ts");
    if (name === "@/components/common/StatCard") return load("src/components/common/StatCard.tsx");
    if (name.endsWith("notificationMeta"))
      return load("src/components/admin/notifications/notificationMeta.ts");
    if (name === "@/components/common/states")
      return {
        ErrorState: ({ title = "Request failed", onRetry }) =>
          React.createElement("p", { role: "alert", onClick: onRetry }, title),
        EmptyState: ({ title }) => React.createElement("p", null, title),
      };
    if (name === "@/components/layout/PageContainer")
      return {
        PageContainer: pass,
        PageHeader: ({ title, actions }) => React.createElement("header", null, title, actions),
      };
    if (name === "@/components/ui/tabs")
      return {
        Tabs: pass,
        TabsList: pass,
        TabsTrigger: pass,
        TabsContent: ({ value, children }) =>
          ["overview", "all"].includes(value) ? children : null,
      };
    if (name === "@/components/ui/button")
      return {
        Button: (props) => {
          buttons.push({ ...props, label: textOf(props.children) });
          return props.asChild
            ? props.children
            : React.createElement("button", null, props.children);
        },
      };
    if (name === "@tanstack/react-router")
      return {
        createFileRoute: () => (config) => config,
        Link: ({ to, search, children }) =>
          React.createElement(
            "a",
            { href: `${to}${search ? `?${new URLSearchParams(search)}` : ""}` },
            children,
          ),
        useNavigate: () => () => {},
      };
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
    { module, exports: module.exports, require: resolve, Date, Intl, URLSearchParams, ...globals },
    { filename: file },
  );
  return module.exports;
}

const render = (Component, props = {}) =>
  renderToStaticMarkup(React.createElement(Component, props));

test("Quick Actions unmatched search renders a working clear-search button", () => {
  const buttons = [];
  const updates = [];
  let stateIndex = 0;
  const state = ["no-such-action", [], null];
  const { QuickActionsPanel } = load(
    "src/routes/_shell.dashboard.index.tsx",
    {
      react: {
        ...React,
        useState: () => {
          const index = stateIndex++;
          return [state[index], (value) => updates.push({ index, value })];
        },
        useMemo: (factory) => factory(),
      },
      "@/components/common/states": load("src/components/common/states.tsx", {}, { buttons }),
      "@/hooks/useQuickActionPrefs": {
        useQuickActionPrefs: () => ({
          prefs: { favorites: [], recent: [] },
          toggleFavorite() {},
          markUsed() {},
        }),
      },
    },
    { buttons, expose: ["QuickActionsPanel"] },
  );
  const html = render(QuickActionsPanel);
  assert.ok(html.includes("No quick actions found"));
  const clear = buttons.find((button) => button.label === "Clear search");
  assert.ok(clear, "clear-search action must be a rendered button");
  clear.onClick();
  assert.deepEqual(updates, [{ index: 0, value: "" }]);
});

test("initials handles empty, single and multiple names", () => {
  const { initials } = load("src/lib/format.ts");
  assert.equal(initials("   "), "");
  assert.equal(initials("Amin"), "AM");
  assert.equal(initials(" Amin Jan Marwat "), "AM");
});
const headerMocks = {
  "@/config/navigation": { navSections: [], bottomNavItems: [] },
  "@/lib/superAdminAuth": {
    superAdminIdentity: () => ({ name: "Test Admin", email: "test@example.invalid" }),
  },
  "@/lib/roles": {
    currentUser: { role: "super_admin" },
    roleLabels: { super_admin: "Super Admin" },
  },
};

test("profile and programme API failures end loading and show a retryable error", () => {
  const { ProfileSection } = load("src/components/admin/settings/PersonalSettings.tsx", {
    "@/hooks/useAdminProfile": { useAdminProfile: () => query(undefined, true) },
  });
  const profile = render(ProfileSection);
  assert.ok(profile.includes('role="alert"'));
  assert.ok(!profile.includes('aria-busy="true"'));
  const sections = load("src/components/admin/settings/ProgrammeSettings.tsx", {
    "@/hooks/useAccountSettings": { usePlatformSettings: () => query(undefined, true) },
  });
  for (const name of ["CommissionsSection", "ReferralsSection", "LoyaltySection"]) {
    const html = render(sections[name]);
    assert.ok(html.includes('role="alert"'));
    assert.ok(!html.includes("0%"));
  }
});

test("both notification bells distinguish failed summaries from a successful empty inbox", () => {
  for (const admin of [false, true]) {
    for (const error of [false, true]) {
      const cached = error ? [{ id: "stale", title: "Cached secret title" }] : [];
      const file = admin
        ? "src/components/admin/notifications/NotificationBell.tsx"
        : "src/components/layout/Header.tsx";
      const hooks = admin ? "@/hooks/useAdminNotifications" : "@/hooks/useNotifications";
      const summary = query(
        { latest: cached, unread: error ? 39 : 0, unreadCount: error ? 39 : 0 },
        error,
      );
      const exports = load(file, {
        ...headerMocks,
        [hooks]: {
          useNotificationSummary: () => summary,
          useNotificationActions: () => ({}),
          useNotificationMutations: () => ({}),
        },
        "@/hooks/useAdminSettings": { useAdminSettings: () => query(undefined) },
      });
      const html = render(exports[admin ? "NotificationBell" : "NotificationMenu"]);
      if (error) {
        assert.ok(html.includes("Unavailable") && html.includes('role="alert"'));
        assert.ok(!html.includes("caught up") && !html.includes("39 unread"));
        assert.ok(!html.includes("Cached secret title"));
      } else {
        assert.ok(!html.includes("Unavailable"));
        assert.ok(html.includes("caught up"));
      }
    }
  }
});

test("Super Admin account menu links to the implemented account security screen", () => {
  const { UserMenu } = load("src/components/layout/Header.tsx", headerMocks);
  const html = render(UserMenu);
  assert.ok(html.includes('href="/settings?tab=security"'));
  assert.ok(html.includes("Account security"));
  assert.ok(!html.includes("My profile"));
});

test("recent export failures do not display the genuine empty-history prompt", () => {
  for (const error of [false, true]) {
    const { ReportsOverview } = load("src/components/admin/reports/ReportsOverview.tsx", {
      "@/hooks/useReports": {
        useReportsOverview: () => query([]),
        useRecentExports: () => query([], error),
      },
    });
    const html = render(ReportsOverview);
    assert.equal(html.includes('role="alert"'), error);
    assert.equal(html.includes("Exports you make appear here."), !error);
  }
});

test("wallet, referral and redemption KPI failures hide values and preserve successful zeros", () => {
  for (const error of [false, true]) {
    const wallet = load("src/routes/_shell.wallets.index.tsx", {
      "@/hooks/useWallet": {
        useWalletStats: () =>
          query(
            {
              totals: {
                available: 0,
                pending: 0,
                earned: 0,
                reversed: 0,
                active: 0,
                wallets: 0,
                onHold: 0,
              },
              recent: [],
            },
            error,
          ),
        useWallets: () =>
          query({ items: [], pagination: { totalPages: 1, total: 0 }, stats: {}, can: {} }, error),
      },
    });
    const walletHtml = render(wallet.Route.component);
    assert.equal((walletHtml.match(/Unavailable/g) || []).length, error ? 5 : 0);
    if (!error) assert.ok(walletHtml.includes("PKR 0"));

    const referrals = load(
      "src/routes/_shell.referrals.index.tsx",
      {
        "@/hooks/useAffiliates": {
          useReferralsList: () =>
            query(
              {
                items: [],
                stats: {
                  total: 0,
                  registered: 0,
                  qualified: 0,
                  converted: 0,
                  revenue: 0,
                  commission: 0,
                },
                pagination: { page: 1, perPage: 10, totalPages: 1, total: 0 },
              },
              error,
            ),
        },
      },
      { expose: ["AllReferralsPanel", "PendingReferralsPanel", "ConvertedReferralsPanel"] },
    );
    for (const [name, metrics] of [
      ["AllReferralsPanel", 4],
      ["PendingReferralsPanel", 4],
      ["ConvertedReferralsPanel", 3],
    ]) {
      const html = render(referrals[name]);
      assert.equal((html.match(/load this metric/g) || []).length, error ? metrics : 0);
      if (!error) assert.ok(html.includes(">0</p>"));
    }

    const redemptions = load("src/routes/_shell.loyalty.redemptions.index.tsx", {
      "@/hooks/useLoyalty": {
        useRedemptions: () =>
          query(
            {
              items: [],
              stats: {
                pending: { count: 0, points: 0 },
                approved: 0,
                completed30: { count: 0, points: 0 },
              },
              counts: { pending: 0 },
              total: 0,
              pageCount: 1,
            },
            error,
          ),
        useLoyaltyOptions: () => query({ can: {} }),
      },
      "@/components/admin/loyalty/useRedemptionActions": { useRedemptionActions: () => ({}) },
    });
    const redemptionHtml = render(redemptions.Route.component);
    assert.equal((redemptionHtml.match(/load this metric/g) || []).length, error ? 4 : 0);
    if (!error) assert.ok(redemptionHtml.includes(">0</p>"));
  }
});

test("Admin mark-all rejection shows an error and no successful mutation toast", async () => {
  const buttons = [];
  const success = [];
  const errors = [];
  const { NotificationBell } = load(
    "src/components/admin/notifications/NotificationBell.tsx",
    {
      "@/hooks/useAdminNotifications": {
        useNotificationSummary: () => query({ latest: [], unread: 1 }),
        useNotificationMutations: () => ({
          markAllRead: async () => {
            throw new Error("isolated");
          },
        }),
      },
      "@/hooks/useAdminSettings": { useAdminSettings: () => query(undefined) },
      sonner: { toast: { error: (v) => errors.push(v), success: (v) => success.push(v) } },
    },
    { buttons },
  );
  render(NotificationBell);
  buttons.find((button) => button.label.includes("Mark all as read")).onClick();
  await new Promise(setImmediate);
  assert.equal(errors.length, 1);
  assert.equal(success.length, 0);
});

test("actual quick-action hook starts without invented use and records only subsequent actions", () => {
  const slots = [];
  let cursor = 0;
  const effects = [];
  const storage = new Map();
  const hooks = {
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
    useEffect(effect) {
      effects.push(effect);
    },
    useCallback: (callback) => callback,
  };
  const { useQuickActionPrefs } = load(
    "src/hooks/useQuickActionPrefs.ts",
    { react: hooks },
    {
      globals: {
        window: {
          localStorage: {
            getItem: (key) => storage.get(key),
            setItem: (key, value) => storage.set(key, value),
          },
        },
      },
    },
  );
  const run = () => {
    cursor = 0;
    return useQuickActionPrefs();
  };
  run();
  effects.shift()();
  const initial = run();
  assert.equal(initial.prefs.recent.length, 0);
  const before = Date.now();
  initial.markUsed("create-order");
  const recent = run().prefs.recent;
  assert.equal(recent.length, 1);
  assert.equal(recent[0].id, "create-order");
  assert.ok(Date.parse(recent[0].usedAt) >= before);
  assert.equal(JSON.parse(storage.get("tst.admin.quickActions")).recent.length, 1);
});

test("actual notification preference validation accepts complete optional email opt-out", () => {
  const php = process.env.PHP_BINARY || "C:/xampp/php/php.exe";
  const result = spawnSync(php, [path.join(__dirname, "notification-preferences.test.php")], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.ok(result.stdout.includes("4 grouped checks passed"));
});
