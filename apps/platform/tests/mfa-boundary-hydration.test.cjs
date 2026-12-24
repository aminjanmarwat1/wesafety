const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

test("MFA boundary keeps server and first-client markup identical before protected content mounts", () => {
  let role = null,
    pathname = "/admin/students",
    roleReads = 0,
    protectedRenders = 0;
  const source = fs.readFileSync(
    process.env.MFA_BOUNDARY_SOURCE ||
      path.join(__dirname, "../src/components/auth/MfaEnrollmentBoundary.tsx"),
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
      if (name === "react" || name === "react/jsx-runtime") return require(name);
      if (name === "@tanstack/react-router") return { useRouterState: () => pathname };
      if (name === "@tanstack/react-query")
        return {
          useQuery: () => ({ isPending: true }),
          useQueryClient: () => ({ invalidateQueries() {} }),
        };
      if (name === "@/lib/portalAuth")
        return {
          currentRole: () => {
            roleReads++;
            return role;
          },
          sessionCacheKey: () => "fixture-owner",
        };
      if (name === "@/lib/passwordChange") return { isPasswordChangeRequired: () => false };
      if (name === "@/components/common/states")
        return {
          LoadingState: () =>
            React.createElement("div", { "aria-busy": true }, "Checking security"),
          ErrorState: () => null,
        };
      return new Proxy({}, { get: () => () => null });
    },
  });
  const protectedContent = () => {
    protectedRenders++;
    return React.createElement("p", null, "Protected business data");
  };
  const render = () =>
    renderToStaticMarkup(
      React.createElement(
        module.exports.MfaEnrollmentBoundary,
        null,
        React.createElement(protectedContent),
      ),
    );
  const server = render();
  role = "admin";
  const firstClient = render();
  assert.equal(firstClient, server);
  assert.match(server, /aria-busy="true"/);
  assert.equal(roleReads, 0, "browser storage cannot affect the hydration snapshot");
  assert.equal(
    protectedRenders,
    0,
    "protected widgets cannot start work before security resolution",
  );
  pathname = "/login";
  assert.match(render(), /Protected business data/, "public authentication remains reachable");
});
