const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

test("DataTable recomputes search when switching between client and server mode", () => {
  const slots = [],
    memo = [];
  let cursor = 0,
    memoCursor = 0;
  const react = {
    ...React,
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [
        slots[i],
        (value) => {
          slots[i] = typeof value === "function" ? value(slots[i]) : value;
        },
      ];
    },
    useMemo(fn, deps) {
      const i = memoCursor++,
        prev = memo[i];
      if (!prev || deps.some((d, n) => d !== prev.deps[n])) memo[i] = { deps, value: fn() };
      return memo[i].value;
    },
  };
  const pass = ({ children }) => React.createElement("div", null, children);
  const source = fs.readFileSync(
    process.env.DATA_TABLE_SOURCE || path.join(__dirname, "../src/components/common/DataTable.tsx"),
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require(name) {
      if (name === "react") return react;
      if (name === "react/jsx-runtime" || name === "lucide-react") return require(name);
      if (name === "@/lib/utils") return { cn: (...values) => values.filter(Boolean).join(" ") };
      return new Proxy({}, { get: () => pass });
    },
  });
  const props = {
    columns: [{ header: "Name", accessor: "name" }],
    rows: [
      { id: "a", name: "Alpha" },
      { id: "b", name: "Beta" },
    ],
    getRowId: (r) => r.id,
    searchIn: (r) => r.name,
  };
  const render = (extra = {}) => {
    cursor = 0;
    memoCursor = 0;
    return renderToStaticMarkup(module.exports.DataTable({ ...props, ...extra }));
  };
  render();
  slots[0] = "Alpha";
  assert.doesNotMatch(render(), />Beta</);
  const server = {
    search: "",
    onSearchChange() {},
    sort: null,
    onSortChange() {},
    page: 1,
    perPage: 8,
    totalPages: 1,
    total: 2,
    onPageChange() {},
  };
  assert.match(render({ server }), />Beta</);
  assert.doesNotMatch(render(), />Beta</);
});
