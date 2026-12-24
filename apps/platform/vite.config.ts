// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/**
 * Security (Phase 1.1, docs/security/PHASE_1_1_SECURITY_AUDIT.md): the dev server's root also
 * holds the PHP API (api/.env, private uploads, logs, database scripts) and the audit evidence
 * (audit/). Vite's own fs.deny list only covers .env and key files, and Vite's /api proxy rule is
 * case-sensitive while Windows paths are not, so /API/... and /@fs/.../api/... were served.
 * This middleware runs before Vite's own and refuses those folders and secret-like names by any
 * spelling. Requests that Vite proxies to PHP (/api...) are left to the proxy.
 */
function denyPrivateFiles(): Plugin {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const real = (p: string): string => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      return p;
    }
  };
  const privateDirs = ["api", "audit"].map((d) => real(path.join(root, d)).toLowerCase());
  const sensitive = /(?:^|\/)(?:\.env[^/]*|\.git|\.htaccess|\.htpasswd)(?:\/|$)|\.(?:log|sql)$/i;
  const isPrivate = (rawUrl: string): boolean => {
    let candidate: string = rawUrl.split(/[?#]/)[0] ?? "";
    for (let i = 0; i < 4; i++) {
      const p = candidate.replace(/\\/g, "/");
      if (sensitive.test(p.replace(/[. ]+$/, ""))) return true;
      const abs = real(
        p.toLowerCase().startsWith("/@fs/")
          ? path.resolve(p.slice(5))
          : path.resolve(root, "." + p),
      ).toLowerCase();
      if (privateDirs.some((d) => abs === d || abs.startsWith(d + path.sep))) return true;
      let next: string;
      try {
        next = decodeURIComponent(candidate);
      } catch {
        return true;
      }
      if (next === candidate) return false;
      candidate = next;
    }
    return true;
  };
  return {
    name: "tst-deny-private-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "/";
        if (url === "/api" || url.startsWith("/api/") || url.startsWith("/api?")) return next();
        if (!isPrivate(url)) return next();
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end("Not found");
      });
    },
  };
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    plugins: [denyPrivateFiles()],
    server: {
      // Security (Phase 1.1): loopback only. The shared config defaults to "::" (every network
      // interface), which exposed the dev server, and through its /api proxy the PHP API, to the
      // local network. Lovable's own sandbox still applies its required host after this.
      host: "127.0.0.1",
      port: 2026,
      // The Core PHP API (api/), served locally with:
      //   php -S 127.0.0.1:8000 -t api/public api/public/index.php
      // Same-origin /api keeps the session cookie first-party.
      proxy: {
        "/api": {
          target: process.env["API_PROXY_TARGET"] ?? "http://127.0.0.1:8000",
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: 2026,
    },
  },
});
