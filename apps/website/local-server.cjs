const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, 'dist');
const wesafetyRoot = path.resolve(__dirname, '..', 'wesafety', 'public');
const port = Number(process.env.PORT) || 3000;
const phpPort = Number(process.env.PHP_PORT) || 8000;
const vitePort = Number(process.env.VITE_PORT) || 5173;

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
};

// ---------------------------------------------------------------------------
// WeSafety Central Platform shell = the Super Admin dashboard.
// These paths serve apps/wesafety/public/index.html, and ONLY to a validated Super Admin
// session (see the gate below). NOTE: /admin/* is deliberately NOT here: it is the React
// TST admin portal that non-Super-Admin staff use, and it enforces its own sign-in.
// ---------------------------------------------------------------------------
const WESAFETY_ROUTES = [
  '/dashboard',
  '/wesafety',
  '/kpi',
  '/team',
  '/apps-registry',
  '/subscriptions',
  '/users-management',
  '/safety-culture',
  '/iso-auditor',
  '/iso-system-builder',
  '/risk-assessment',
  '/ohs-compliance-audit',
];

// Partner & learner portals and Vite dev assets that route to Vite
const VITE_PORTAL_PREFIXES = [
  '/login',
  '/admin',
  '/secure-admin-login',
  '/customer',
  '/workspace',
  '/tst-admin',
  '/student',
  '/affiliate',
  '/sales-agent',
  '/change-password',
  '/reset-password',
  '/orders',
  '/commissions',
  '/analytics',
  '/announcements',
  '/audit-logs',
  '/courses',
  '/enrollments',
  '/help',
  '/lms',
  '/loyalty',
  '/materials',
  '/notifications',
  '/payouts',
  '/referrals',
  '/reports',
  '/settings',
  '/users-roles',
  '/wallets',
  '/transactions',
  // Vite internal/dev routes:
  '/@',
  '/src',
  '/node_modules',
  '/virtual:',
  '/__vite',
  '/__react-refresh',
  '/.output',
];

function isVitePortalPath(pathname) {
  return VITE_PORTAL_PREFIXES.some(
    (prefix) =>
      pathname === prefix ||
      pathname.startsWith(prefix + '/') ||
      (prefix.startsWith('/@') && pathname.startsWith(prefix)),
  );
}

function isWeSafetyShellRoute(pathname) {
  return WESAFETY_ROUTES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'));
}

function proxyRequest(req, res, targetHost, targetPort) {
  const options = {
    hostname: targetHost,
    port: targetPort,
    path: req.url,
    method: req.method,
    headers: {
      ...req.headers,
      host: req.headers.host || `localhost:${port}`,
      'x-forwarded-host': req.headers.host || `localhost:${port}`,
      'x-forwarded-proto': 'http',
      'x-forwarded-for': req.socket.remoteAddress || '127.0.0.1',
    },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err) => {
    // Details stay in the server console; the client is not told internal ports or error text.
    console.error(`Proxy error to ${targetHost}:${targetPort}${req.url}:`, err.message);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Bad Gateway: the service is temporarily unavailable.');
    }
  });

  req.pipe(proxyReq, { end: true });
}

function serveStaticFile(filePath, res, extraHeaders = {}) {
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('File not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    });
    res.end(data);
  });
}

/** Resolves `rel` under `base`; returns null if the result would leave `base`. */
function safeJoin(base, rel) {
  const full = path.resolve(base, '.' + path.sep + rel);
  return full === base || full.startsWith(base + path.sep) ? full : null;
}

// ---------------------------------------------------------------------------
// Phase 1.1 security hardening (docs/security/PHASE_1_1_SECURITY_AUDIT.md).
// ---------------------------------------------------------------------------

/** One line per refused request, so attempts leave evidence in the console log. */
function securityLog(reason, req) {
  const url = JSON.stringify(String(req.url || '')).slice(0, 300);
  console.warn(`[security] ${new Date().toISOString()} ${reason} ${req.method} ${url} from ${req.socket.remoteAddress || '?'}`);
}

// DNS-rebinding guard. This server only listens on 127.0.0.1, so every legitimate request names a
// loopback host. A web page whose hostname was re-pointed at 127.0.0.1 sends its own Host header
// and is refused, so it cannot read anything served here.
const ALLOWED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
function hostAllowed(hostHeader) {
  if (typeof hostHeader !== 'string' || hostHeader === '') return false;
  const m = /^(\[[0-9a-f:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/i.exec(hostHeader.trim());
  return !!m && ALLOWED_HOSTNAMES.has(m[1].toLowerCase());
}

// The Vite dev server's root is apps/platform, which also contains the PHP API (its .env, private
// support uploads, logs, database scripts) and the audit evidence folder. Nothing under those two
// folders, and no secret-like file name, is ever forwarded to Vite: by any spelling (other case,
// percent-encoding up to three levels, backslashes, 8.3 short names) or through Vite's /@fs/
// absolute-path form.
const realOrSelf = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
const PLATFORM_ROOT = realOrSelf(path.resolve(__dirname, '..', 'platform'));
const PRIVATE_DEV_DIRS = ['api', 'audit'].map((d) => realOrSelf(path.join(PLATFORM_ROOT, d)).toLowerCase());
const SENSITIVE_NAME = /(?:^|\/)(?:\.env[^/]*|\.git|\.htaccess|\.htpasswd|\.npmrc)(?:\/|$)|\.(?:log|sql|pem|key|p12|pfx|crt)$/i;

function isPrivateDevPath(rawPathname) {
  let candidate = rawPathname;
  for (let i = 0; i < 4; i++) {
    const p = candidate.replace(/\\/g, '/');
    if (SENSITIVE_NAME.test(p.replace(/[. ]+$/, ''))) return true;
    const abs = realOrSelf(p.toLowerCase().startsWith('/@fs/') ? path.resolve(p.slice(5)) : path.resolve(PLATFORM_ROOT, '.' + p));
    const lower = abs.toLowerCase();
    if (PRIVATE_DEV_DIRS.some((d) => lower === d || lower.startsWith(d + path.sep))) return true;
    let next;
    try { next = decodeURIComponent(candidate); } catch { return true; }
    if (next === candidate) return false;
    candidate = next;
  }
  return true; // still changing after four decodes: refuse
}

/** Forwards to Vite unless the request targets a private file. */
function proxyToVite(req, res, rawPathname) {
  if (isPrivateDevPath(rawPathname)) {
    securityLog('private-path-refused', req);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end('File not found');
  }
  return proxyRequest(req, res, '127.0.0.1', vitePort);
}

// ---------------------------------------------------------------------------
// Authentication gate for the WeSafety Central Platform shell.
//
// The shell (index.html, the integration bridge and the KPI module) is the Super Admin
// dashboard. It is NEVER served on the strength of anything the browser asserts
// (localStorage, a hash route, an e-mail address). Every request is validated against the PHP
// API, which owns sessions: GET /api/auth/me with the visitor's own cookies. Only a live,
// active session that has no pending password change, has the Super Admin role AND was
// created by the Super Admin login passes. Any failure (including the API being down) fails
// closed.
// ---------------------------------------------------------------------------
// Stage 1.3.5: culture-plan-intake-model.js embeds the same third-party customer plan data as the shell (it
// is loaded by nothing, but was served to anyone): Super Admin only, like the shell itself.
const GATED_SCRIPTS = ['wesafety-platform-integrated.js', 'tst-kpi-module.js', 'culture-plan-intake-model.js']; // served to a verified Super Admin only
const SHELL_FILES = ['index.html', ...GATED_SCRIPTS]; // index.html is only ever served through the shell routes
const realOf = (p) => { try { return fs.realpathSync.native(p).toLowerCase(); } catch { return null; } };
const SHELL_REAL = new Map(SHELL_FILES.map((f) => [realOf(path.join(wesafetyRoot, f)) || path.join(wesafetyRoot, f).toLowerCase(), f]));
const canonicalName = (pathname) => pathname.toLowerCase().replace(/[. ]+$/, ''); // Windows ignores trailing dots/spaces

/**
 * Which shell file (if any) does this request resolve to, by ANY spelling: other case, trailing
 * dot/space, 8.3 short name, or an NTFS ":stream" suffix? Returns the file name or null.
 */
function shellFileFor(pathname) {
  const base = pathname.split(':')[0];
  const direct = SHELL_FILES.find((n) => canonicalName(base) === '/' + n);
  if (direct) return direct;
  const candidate = safeJoin(wesafetyRoot, base);
  const real = candidate && realOf(candidate);
  return (real && SHELL_REAL.get(real)) || null;
}

/** The signed-in user according to the PHP API (GET /api/auth/me with the visitor's cookies), or null. Fails closed. */
function fetchMe(req) {
  return new Promise((resolve) => {
    const cookie = req.headers.cookie;
    if (!cookie || !/(?:^|;\s*)tst_session=[a-f0-9]{64}(?:;|$)/.test(cookie)) return resolve(null);
    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: phpPort,
        path: '/api/auth/me',
        method: 'GET',
        timeout: 4000,
        headers: { cookie, accept: 'application/json', 'user-agent': req.headers['user-agent'] || '' },
      },
      (r) => {
        let body = '';
        r.setEncoding('utf8');
        r.on('data', (c) => { if (body.length < 262144) body += c; });
        r.on('end', () => {
          if (r.statusCode !== 200) return resolve(null);
          try {
            resolve(JSON.parse(body).data.user || null);
          } catch {
            resolve(null);
          }
        });
      },
    );
    upstream.on('timeout', () => { upstream.destroy(); resolve(null); });
    upstream.on('error', () => resolve(null));
    upstream.end();
  });
}

/** Whether the API lists this application as open to the user (Stage 1.3.3; server decision, never the browser's). */
const hasApplication = (user, slug) => Array.isArray(user && user.applications) && user.applications.some((a) => a && a.slug === slug);
/** A gated static app: the API's list decides; without one (API before migration 029) only the Super Admin. */
const canOpenApplication = (user, slug) =>
  Array.isArray(user.applications)
    ? hasApplication(user, slug)
    : user.role === 'super_admin' && Boolean(user.session) && user.session.portal === 'super_admin';

async function resolveSuperAdmin(req) {
  const user = await fetchMe(req);
  const ok =
    user &&
    user.role === 'super_admin' &&
    user.session && user.session.portal === 'super_admin' &&
    user.mustChangePassword !== true &&
    // Stage 1.3.3: the WeSafety application must be open too (always true for the Super Admin; an older API
    // without `applications` keeps the previous rule).
    (!Array.isArray(user.applications) || hasApplication(user, 'wesafety'));
  return ok ? user : null;
}

// ---------------------------------------------------------------------------
// Stage 1.3.3: application access for the WeSafety static apps served here. They are applications in the
// API's catalogue: ISO (/iso, /v42) and Customer (/customers) are "not ready" (browser-only demos without
// accounts or server data), and /learner is an older copy of the Super Admin WeSafety shell. Deny by
// default: only a user the API lists the application for may open them (today: the Super Admin, for
// review). PUBLIC_DEMO_APPS=iso,customer re-opens a demo publicly if the owner decides so.
// Matched by name in any letter case and by real path, so no other spelling reaches the files.
// ---------------------------------------------------------------------------
// Stage 1.3.5: /customer-plans holds a named customer's own plan documents (linked from the shell) and is
// gated with the WeSafety application, i.e. the Super Admin only.
const GATED_APP_DIRS = [['iso', 'iso'], ['v42', 'iso'], ['customers', 'customer'], ['learner', 'wesafety'], ['customer-plans', 'wesafety']];
const GATED_APP_REAL = GATED_APP_DIRS.map(([dir, app]) => [realOf(path.join(wesafetyRoot, dir)) || path.join(wesafetyRoot, dir).toLowerCase(), app]);
const PUBLIC_DEMO_APPS = new Set((process.env.PUBLIC_DEMO_APPS || '').split(',').map((s) => s.trim()).filter(Boolean));

function gatedAppFor(pathname) {
  const base = pathname.split(':')[0];
  const first = (base.split('/')[1] || '').toLowerCase().replace(/[. ]+$/, '');
  const byName = GATED_APP_DIRS.find(([dir]) => first === dir);
  if (byName) return byName[1];
  const candidate = safeJoin(wesafetyRoot, base);
  const real = candidate && realOf(candidate);
  if (real) {
    for (const [dir, app] of GATED_APP_REAL) if (real === dir || real.startsWith(dir + path.sep)) return app;
  }
  return null;
}

// Stage 1.3.5: hidden files and folders (.htaccess and the like) under the WeSafety folder are never served,
// by any spelling: the decoded request path and the real path on disk (other case, 8.3 short names) are
// both checked.
const WESAFETY_REAL = realOf(wesafetyRoot) || wesafetyRoot.toLowerCase();
function isHiddenWesafetyPath(pathname, candidate) {
  if (pathname.split(/[\\/]/).some((seg) => seg.startsWith('.') && seg !== '.' && seg !== '..')) return true;
  const real = candidate && realOf(candidate);
  if (!real || !real.startsWith(WESAFETY_REAL + path.sep)) return false;
  return real.slice(WESAFETY_REAL.length + 1).split(path.sep).some((seg) => seg.startsWith('.'));
}

/** Sends a plain 404 for a refused hidden file, with a log line. */
function refuseHidden(req, res) {
  securityLog('hidden-file-refused', req);
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  return res.end('File not found');
}

/** Signed out: same as the shell (sign-in page / 401). Signed in without the application: 403. */
function denyApplication(req, res, pathname, signedIn) {
  securityLog(signedIn ? 'application-denied' : 'application-signin-required', req);
  if (!signedIn) return denyShell(req, res, pathname);
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const wantsHtml = /text\/html/.test(req.headers.accept || '');
  res.writeHead(403, { ...headers, 'Content-Type': wantsHtml ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8' });
  return res.end(wantsHtml
    ? '<!doctype html><meta charset="utf-8"><title>No access</title><main style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1 style="font-size:1.25rem">You don\'t have access to this application</h1><p>Your account isn\'t allowed to open it. Contact your administrator if you need access.</p><p><a href="/login">Back to sign-in</a></p></main>'
    : 'Application access denied');
}

/** Sends a browser navigation to the sign-in page; scripts and fetches get a bare 401. */
function denyShell(req, res, pathname) {
  const wantsHtml = req.method === 'GET' && /text\/html/.test(req.headers.accept || '') && !/\.js$/i.test(pathname);
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (wantsHtml) {
    res.writeHead(302, { ...headers, Location: '/login' });
    return res.end();
  }
  res.writeHead(401, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Authentication required');
}

const server = http.createServer(async (req, res) => {
  if (!hostAllowed(req.headers.host)) {
    securityLog('host-rejected', req);
    res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end('Misdirected request');
  }

  let pathname;
  let rawPathname;
  try {
    rawPathname = new URL(req.url, 'http://localhost').pathname;
    pathname = decodeURIComponent(rawPathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }

  // 1. PHP API requests: /api/* -> port 8000
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return proxyRequest(req, res, '127.0.0.1', phpPort);
  }

  // 2. WeSafety Central Platform shell + its scripts: Super Admin only.
  const shellFile = shellFileFor(pathname);
  const gatedScript = shellFile && shellFile !== 'index.html' ? shellFile : null;
  if (isWeSafetyShellRoute(pathname) || gatedScript) {
    const admin = await resolveSuperAdmin(req);
    if (!admin) return denyShell(req, res, pathname);
    return serveStaticFile(path.join(wesafetyRoot, gatedScript || 'index.html'), res, { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
  }

  // 2b. Stage 1.3.3: application access for the WeSafety static apps (before they or their files are served).
  const gatedApp = gatedAppFor(pathname);
  if (gatedApp && !PUBLIC_DEMO_APPS.has(gatedApp)) {
    const user = await fetchMe(req);
    if (!user || user.mustChangePassword === true || !canOpenApplication(user, gatedApp)) {
      return denyApplication(req, res, pathname, Boolean(user));
    }
  }

  // 3. WeSafety sub-apps: /iso/*, /customers/*, /learner/* (path-traversal safe)
  for (const sub of ['iso', 'customers', 'learner']) {
    if (pathname === '/' + sub || pathname.startsWith('/' + sub + '/')) {
      const rel = pathname.slice(sub.length + 1).replace(/^\/+/, '');
      const base = path.join(wesafetyRoot, sub);
      const candidate = safeJoin(base, rel || 'index.html');
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        if (isHiddenWesafetyPath(pathname, candidate)) return refuseHidden(req, res); // Stage 1.3.5
        return serveStaticFile(candidate, res);
      }
      return serveStaticFile(path.join(base, 'index.html'), res);
    }
  }

  // 4. Other WeSafety static assets requested at the root (/shared-customers.js, /brand/*, ...).
  //    Gated files were handled above and never reach this point.
  const candidateWesafetyFile = safeJoin(wesafetyRoot, pathname);
  if (candidateWesafetyFile && candidateWesafetyFile !== wesafetyRoot && !pathname.includes(':') && !shellFile && fs.existsSync(candidateWesafetyFile) && fs.statSync(candidateWesafetyFile).isFile()) {
    if (isHiddenWesafetyPath(pathname, candidateWesafetyFile)) return refuseHidden(req, res); // Stage 1.3.5
    return serveStaticFile(candidateWesafetyFile, res);
  }

  // 5. Partner & learner portals and Vite dev assets -> port 5173 (never the API tree or secrets)
  if (isVitePortalPath(pathname)) {
    return proxyToVite(req, res, rawPathname);
  }

  // 6. Public website static assets from apps/website/dist/
  let file = path.resolve(root, '.' + pathname);
  if (file !== root && !file.startsWith(root + path.sep)) {
    securityLog('traversal-refused', req);
    res.writeHead(403);
    return res.end();
  }

  fs.stat(file, (err, stat) => {
    if (!err && stat.isDirectory()) {
      file = path.join(file, 'index.html');
    }

    fs.readFile(file, (error, data) => {
      if (!error) {
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
        return res.end(data);
      }

      // Fallback: if not found in the website dist, proxy to Vite (dynamic platform routes / assets)
      return proxyToVite(req, res, rawPathname);
    });
  });
});

// Proxy WebSocket connections (e.g. Vite HMR) to Vite on port 5173
server.on('upgrade', (req, clientSocket, head) => {
  if (!hostAllowed(req.headers.host)) {
    securityLog('host-rejected-upgrade', req);
    return clientSocket.destroy();
  }
  const upstream = net.connect(vitePort, '127.0.0.1', () => {
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const key = req.rawHeaders[i];
      const val = req.rawHeaders[i + 1];
      if (key.toLowerCase() === 'host') {
        raw += `Host: 127.0.0.1:${vitePort}\r\n`;
      } else {
        raw += `${key}: ${val}\r\n`;
      }
    }
    raw += '\r\n';
    upstream.write(raw);
    if (head && head.length > 0) {
      upstream.write(head);
    }
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });

  upstream.on('error', () => {
    clientSocket.destroy();
  });
  clientSocket.on('error', () => {
    upstream.destroy();
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`TST Unified Server listening at http://localhost:${port}/`);
  console.log(`  - Public Website:       http://localhost:${port}/`);
  console.log(`  - Unified Sign-In:      http://localhost:${port}/login`);
  console.log(`  - Super Admin (secured): http://localhost:${port}/dashboard  (WeSafety shell, session required)`);
  console.log(`  - TST KPI Management:   http://localhost:${port}/dashboard#/kpi`);
  console.log(`  - PHP REST API:         http://localhost:${port}/api/`);
});
