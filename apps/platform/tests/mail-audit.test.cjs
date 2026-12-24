const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function mailComponents(hooks = {}) {
  const module = { exports: {} };
  const box = ({ children }) => React.createElement("div", null, children);
  const imports = {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": new Proxy({}, { get: () => box }),
    sonner: { toast: { success() {}, error() {} } },
    "@/lib/utils": { cn: (...v) => v.filter(Boolean).join(" ") },
    "@/api/client": { errorMessage: (_e, fallback) => fallback },
    "@/hooks/useMail": { useMailActions: () => ({}), ...hooks },
    "@/components/admin/settings/useSettingsForm": { useSettingsForm: () => ({}) },
    "@/components/admin/settings/SettingsBits": {
      SettingsCard: ({ children, title, description, action }) =>
        React.createElement("section", null, title, description, action, children),
      SelectControl: ({ options }) =>
        React.createElement(
          "select",
          null,
          options.map(({ value, label }) =>
            React.createElement("option", { value, key: value }, label),
          ),
        ),
    },
  };
  const source = fs.readFileSync(
    path.join(__dirname, "../src/components/super-admin/settings/MailSettingsPanel.tsx"),
    "utf8",
  );
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(js + "\nmodule.exports.audit = { StatusCard, DeliveryLog };", {
    module,
    exports: module.exports,
    require: (name) => imports[name] || new Proxy({}, { get: () => box }),
  });
  return module.exports.audit;
}

test("mail statistics failures, genuine zeros and delivery review API contract", () => {
  const output = execFileSync(
    process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
    [path.join(__dirname, "mail-audit.test.php")],
    { encoding: "utf8", timeout: 10000 },
  );
  assert.match(output, /3 mail audit scenarios passed/);
});

test("actual mail status card distinguishes failed statistics from successful zeros", () => {
  const { StatusCard } = mailComponents();
  const render = (outbox) =>
    renderToStaticMarkup(
      React.createElement(StatusCard, {
        s: { outbox, status: "not_configured", configured: false, lastTest: null },
        onToggle() {},
        busy: false,
      }),
    );
  const failed = render(null);
  assert.match(failed, /Queue statistics unavailable/);
  assert.doesNotMatch(failed, /0 waiting|0 failed/);
  const empty = render({ pending: 0, failed: 0, sent24h: 0, review: 0 });
  assert.match(empty, /0 waiting/);
  assert.match(empty, /0 failed/);
  assert.doesNotMatch(empty, /statistics unavailable/);
});

test("actual delivery log offers investigation with safe identifiers and no ambiguous retry", () => {
  const { DeliveryLog } = mailComponents({
    useMailDeliveries: () => ({
      data: {
        items: [
          {
            id: "fixture-reference",
            messageId: "<fixture@portal.invalid>",
            subject: "Fixture",
            recipient: "pr•••@example.invalid",
            category: "account",
            status: "skipped",
            errorCategory: "delivery_unknown",
            error: "Review relay logs.",
            createdAt: "2026-10-10T00:00:00Z",
            attempts: 1,
            canRetry: false,
          },
        ],
        totalPages: 1,
      },
    }),
  });
  const html = renderToStaticMarkup(React.createElement(DeliveryLog));
  assert.match(html, /value="review"/);
  assert.match(html, /Needs delivery review/);
  assert.match(html, /Outbox reference: fixture-reference/);
  assert.match(html, /&lt;fixture@portal.invalid&gt;/);
  assert.doesNotMatch(html, />Retry</);
  assert.doesNotMatch(html, /links are never kept/);
});
