// Source-only audit: never loads app bootstrap, deployment environment, or connects to a service.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const relative = (p) => path.relative(root, p).replaceAll("\\", "/");
const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const git = (...args) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trimEnd();
const output = (name, data) =>
  fs.writeFileSync(path.join(__dirname, name), JSON.stringify(data, null, 2) + "\n");
const status = git("status", "--porcelain=v1", "--untracked-files=all").split("\n");
const baseline = status.filter(Boolean).map((s) => {
  const file = s.slice(3).replace(/^"|"$/g, "");
  const full = path.join(root, file);
  return {
    status: s.slice(0, 2),
    file,
    sha256:
      fs.existsSync(full) && fs.statSync(full).isFile()
        ? crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex")
        : null,
  };
});
if (!fs.existsSync(path.join(__dirname, "application-start-state.json")))
  output("application-start-state.json", {
    date: "2026-10-10",
    branch: git("branch", "--show-current"),
    head: git("rev-parse", "HEAD"),
    commits: git("log", "-5", "--format=%h %s").split("\n"),
    stagedDiff: git("diff", "--cached", "--stat"),
    trackedDiff: git("diff", "--numstat"),
    files: baseline,
  });

const modules = new Map();
const controls = [];
const frontendCalls = [];
const interestingTags = new Set([
  "button",
  "Button",
  "a",
  "Link",
  "input",
  "Input",
  "textarea",
  "Textarea",
  "select",
  "Select",
  "SelectTrigger",
  "PillSelect",
  "Checkbox",
  "Switch",
  "form",
  "DropdownMenuItem",
  "DropdownMenuCheckboxItem",
  "DropdownMenuRadioItem",
  "TabsTrigger",
  "DialogTrigger",
  "SheetTrigger",
  "Toggle",
  "ToggleGroupItem",
  "PaginationLink",
  "RadioGroupItem",
]);
const resolveImport = (file, name) => {
  if (!name.startsWith(".") && !name.startsWith("@/")) return null;
  const base = name.startsWith("@/")
    ? path.join(root, "src", name.slice(2))
    : path.resolve(path.dirname(file), name);
  return (
    [
      base,
      base + ".tsx",
      base + ".ts",
      path.join(base, "index.tsx"),
      path.join(base, "index.ts"),
    ].find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? null
  );
};
for (const file of walk(path.join(root, "src")).filter(
  (p) => /\.tsx?$/.test(p) && !p.endsWith("routeTree.gen.ts"),
)) {
  const source = fs.readFileSync(file, "utf8");
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const info = { file: relative(file), imports: [], routes: [], components: [], calls: [] };
  const line = (n) => ast.getLineAndCharacterOfPosition(n.getStart(ast)).line + 1;
  const visit = (n, context = "module") => {
    if (ts.isFunctionDeclaration(n) && n.name) context = n.name.text;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) context = n.name.text;
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const imported = resolveImport(file, n.moduleSpecifier.text);
      if (imported) info.imports.push(relative(imported));
    }
    if (ts.isPropertyAssignment(n) && n.name.getText(ast) === "component")
      info.components.push(n.initializer.getText(ast));
    if (ts.isCallExpression(n)) {
      const fn = n.expression.getText(ast);
      if (fn === "createFileRoute" && n.arguments[0] && ts.isStringLiteral(n.arguments[0]))
        info.routes.push(n.arguments[0].text);
      if (
        (fn === "api" || fn === "download" || /^http\.(get|post|put|delete|upload)$/.test(fn)) &&
        n.arguments.length
      ) {
        const arg = n.arguments[fn === "api" ? 1 : 0];
        if (arg) {
          const raw = arg.getText(ast);
          const endpoint = raw.replace(/^[`'\"]|[`'\"]$/g, "").replace(/\$\{([^}]+)\}/g, "{$1}");
          const call = {
            file: info.file,
            line: line(n),
            function: context,
            method:
              fn === "download"
                ? "GET"
                : fn.startsWith("http.")
                  ? fn === "http.upload"
                    ? "POST"
                    : fn.slice(5).toUpperCase()
                  : n.arguments[0].getText(ast).replaceAll('"', "").replaceAll("'", ""),
            endpoint,
          };
          frontendCalls.push(call);
          info.calls.push(call);
        }
      }
    }
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(ast);
      if (interestingTags.has(tag)) {
        const attrs = n.attributes.properties.filter(ts.isJsxAttribute);
        const attr = (name) =>
          attrs.find((a) => a.name.getText(ast) === name)?.initializer?.getText(ast) ?? null;
        controls.push({
          id: `${info.file}:${line(n)}:${tag}`,
          file: info.file,
          line: line(n),
          component: context,
          tag,
          to: attr("to") ?? attr("href"),
          handler:
            attr("onClick") ??
            attr("onSelect") ??
            attr("onSubmit") ??
            attr("onChange") ??
            attr("onCheckedChange") ??
            attr("onValueChange"),
          label: attr("aria-label") ?? attr("title"),
          type: attr("type"),
          disabled: attr("disabled"),
          reviewed: "SOURCE_CANDIDATE",
          test: "NOT_INDIVIDUALLY_EXECUTED",
        });
      }
    }
    ts.forEachChild(n, (child) => visit(child, context));
  };
  visit(ast);
  modules.set(info.file, info);
}
const backendSource = fs.readFileSync(path.join(root, "api/routes/api.php"), "utf8");
const endpointPattern =
  /\$router->(get|post|put|patch|delete)\('([^']+)',\s*\[(\w+)::class,\s*'([^']+)'\](?:,\s*([\s\S]*?))?\);/g;
const endpoints = [...backendSource.matchAll(endpointPattern)].map((m) => ({
  method: m[1].toUpperCase(),
  path: m[2],
  controller: m[3],
  function: m[4],
  middleware: m[5] ?? "public",
  file: "api/routes/api.php",
  line: backendSource.slice(0, m.index).split("\n").length,
}));
const phpFiles = walk(path.join(root, "api/app")).filter((p) => p.endsWith(".php"));
const services = phpFiles.map((file) => {
  const source = fs.readFileSync(file, "utf8");
  return {
    file: relative(file),
    functions: [
      ...source.matchAll(/(?:public|private|protected)\s+(?:static\s+)?function\s+(\w+)/g),
    ].map((m) => m[1]),
    tables: [
      ...new Set(
        [...source.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+`?(\w+)/gi)]
          .map((m) => m[1])
          .filter((x) => !["SET", "the", "a", "its", "these", "this"].includes(x)),
      ),
    ],
  };
});
const migrations = walk(path.join(root, "api/database/migrations"))
  .filter((p) => p.endsWith(".sql"))
  .map((file) => ({
    file: relative(file),
    sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
    tables: [
      ...fs
        .readFileSync(file, "utf8")
        .matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)/gi),
    ].map((m) => m[1]),
  }));
const allTables = [...new Set(migrations.flatMap((m) => m.tables))].sort();
const reachable = (start) => {
  const found = new Set();
  const add = (file) => {
    if (found.has(file)) return;
    found.add(file);
    (modules.get(file)?.imports ?? []).forEach(add);
  };
  add(start);
  return found;
};
const routes = [...modules.values()].flatMap((m) =>
  m.routes.map((route) => {
    const files = reachable(m.file);
    const prefix = route.startsWith("/_shell")
      ? "Super Admin"
      : route.startsWith("/admin")
        ? "Admin/Manager"
        : route.startsWith("/affiliate")
          ? "Affiliate"
          : route.startsWith("/sales-agent")
            ? "Sales Agent"
            : route.startsWith("/student")
              ? "Learner"
              : "Public/Authentication";
    const pathName = route
      .split("/")
      .filter((part) => part && !part.startsWith("_"))
      .join("/");
    const calls = frontendCalls.filter((c) => files.has(c.file));
    return {
      routeId: route,
      publicPath: "/" + pathName,
      file: m.file,
      component: m.components,
      role: prefix,
      sourceImports: [...files],
      endpoints: calls,
      controls: controls.filter((c) => files.has(c.file)).map((c) => c.id),
      dataSource: calls.length
        ? "API source dependency; execution/persistence unverified"
        : "No centralized API reachable from this route module; inspect layout/shared context",
      persistence: "NOT_INDIVIDUALLY_VERIFIED",
      status: "PARTIAL",
      method: "AST source dependency inspection; layouts/auth gates separate",
    };
  }),
);
output("application-routes.json", routes);
output("application-controls.json", controls);
output("application-api.json", {
  endpoints,
  frontendCalls,
  services,
  migrations,
  declaredTables: allTables,
  note: "SQL identifier extraction is source-based. Historic CREATE TABLE declarations include retired tables; live test schema is a separate measurement.",
});
output("application-inventory-summary.json", {
  date: "2026-10-10",
  sourceModules: modules.size,
  routeDeclarations: routes.length,
  distinctPublicPaths: new Set(routes.map((r) => r.publicPath)).size,
  controls: controls.length,
  backendEndpoints: endpoints.length,
  rawBackendRegistrations: (backendSource.match(/\$router->(?:get|post|put|patch|delete)\(/g) ?? [])
    .length,
  frontendCalls: frontendCalls.length,
  phpAppFiles: phpFiles.length,
  migrations: migrations.length,
  historicalDeclaredTables: allTables.length,
  roles: Object.fromEntries(
    [...new Set(routes.map((r) => r.role))].map((role) => [
      role,
      routes.filter((r) => r.role === role).length,
    ]),
  ),
  method: "Unique source declarations, not runtime control instances or end-to-end completions.",
});
console.log(fs.readFileSync(path.join(__dirname, "application-inventory-summary.json"), "utf8"));
