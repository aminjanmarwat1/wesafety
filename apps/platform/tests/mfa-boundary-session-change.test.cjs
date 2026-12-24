const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");

// Regression: signing out on a protected page must not remount the portal under the MFA boundary.
// A remount re-runs the portal's sign-in guard, which sent a signed-out Super Admin to /login
// instead of /secure-admin-login (stauth "super admin portal + boundaries", 12 October).
// The real boundary runs with stubbed router/query/session modules; no DOM, network or session.
function transpile(file) {
  return ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
}

function loadBoundary() {
  const state = { role: "superAdmin", session: "superAdmin:sa@tst:1", pathname: "/dashboard" };
  const portalAuth = {
    currentRole: () => state.role,
    sessionCacheKey: () => state.session,
    clearAllSessions() {},
  };
  // The real staff-role rule, so the regression exercises the actual staff path.
  const enforcement = { exports: {} };
  vm.runInNewContext(transpile("src/lib/mfaEnforcement.ts"), {
    module: enforcement,
    exports: enforcement.exports,
    require: (name) => (name === "@/lib/portalAuth" ? portalAuth : { mfaApi: { state() {} } }),
  });
  const code = transpile("src/components/auth/MfaEnrollmentBoundary.tsx");
  const module = { exports: {} };
  const stub = () => null;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require(name) {
      if (name === "react")
        // After mount: the boundary's "ready" flag is true and effects are not needed here.
        return {
          ...React,
          useState: (initial) => [initial === false ? true : initial, () => {}],
          useEffect() {},
        };
      if (name === "react/jsx-runtime") return require(name);
      if (name === "@tanstack/react-router") return { useRouterState: () => state.pathname };
      if (name === "@tanstack/react-query")
        return { useQuery: () => ({ isPending: true }), useQueryClient: () => ({}) };
      if (name === "@/lib/portalAuth") return portalAuth;
      if (name === "@/lib/mfaEnforcement") return enforcement.exports;
      if (name === "@/lib/passwordChange") return { isPasswordChangeRequired: () => false };
      if (name === "@/api/client")
        return { errorMessage: (_e, f) => f, onMfaEnrollmentRequired: () => () => {} };
      return new Proxy({}, { get: () => stub });
    },
  });
  return { Boundary: module.exports.MfaEnrollmentBoundary, state };
}

const identity = (element) => ({
  type: typeof element?.type === "function" ? element.type.name : String(element?.type),
  key: element?.key ?? null,
});

test("MFA boundary keeps one element identity when a staff session ends on the same page", () => {
  const { Boundary, state } = loadBoundary();
  const page = React.createElement("section", null, "portal");
  const signedIn = identity(Boundary({ children: page }));
  state.role = null; // signOutSuperAdmin() cleared the session; navigation has not committed yet
  state.session = "anonymous";
  const signedOut = identity(Boundary({ children: page }));
  assert.deepEqual(
    signedOut,
    signedIn,
    "a changed element type or key here remounts the portal and re-runs its sign-in guard",
  );
});

test("MFA boundary keeps one element identity while sign-out navigates to a public sign-in page", () => {
  // The router updates the pathname before the new route's matches commit; a different element here
  // remounts the old portal, whose guard then replaces the pending navigation with /login.
  const { Boundary, state } = loadBoundary();
  const page = React.createElement("section", null, "portal");
  const signedIn = identity(Boundary({ children: page }));
  state.role = null;
  state.session = "anonymous";
  state.pathname = "/secure-admin-login";
  assert.deepEqual(identity(Boundary({ children: page })), signedIn);
});

test("MFA boundary keeps one element identity when the signed-in role changes on the same page", () => {
  const { Boundary, state } = loadBoundary();
  const page = React.createElement("section", null, "portal");
  state.role = "admin";
  state.session = "admin:a@tst:1";
  const staff = identity(Boundary({ children: page }));
  state.role = "student";
  state.session = "student:s@tst:2";
  assert.deepEqual(identity(Boundary({ children: page })), staff);
});
