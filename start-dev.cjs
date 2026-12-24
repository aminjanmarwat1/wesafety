const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');

const rootDir = __dirname;
const phpBin = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(800);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      resolve(false);
    });
    socket.connect(port, host);
  });
}

async function waitForPort(port, host = '127.0.0.1', maxRetries = 30) {
  for (let i = 0; i < maxRetries; i++) {
    if (await isPortOpen(port, host)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

const processes = [];

function cleanup() {
  console.log('\nStopping local development services...');
  for (const proc of processes) {
    try {
      proc.kill('SIGTERM');
    } catch { }
  }
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

async function main() {
  console.log('====================================================');
  console.log('       TST Platform — Local Development Server       ');
  console.log('====================================================\n');

  // 1. Check MySQL
  const mysqlRunning = await isPortOpen(3306);
  if (!mysqlRunning) {
    console.warn('⚠️  Warning: MySQL does not appear to be listening on port 3306.');
    console.warn('   Please ensure MySQL is running in XAMPP Control Panel.\n');
  } else {
    console.log('✔ MySQL detected on port 3306.');
  }

  // 2. PHP API on internal port 8000
  const phpRunning = await isPortOpen(8000);
  if (phpRunning) {
    console.log('✔ PHP API already active on internal port 8000.');
  } else {
    console.log('▶ Starting PHP API on internal port 8000...');
    const apiDir = path.join(rootDir, 'apps', 'platform', 'api');
    const phpProc = spawn(phpBin, ['-S', '127.0.0.1:8000', '-t', 'public', 'public/index.php'], {
      cwd: apiDir,
      stdio: 'inherit',
    });
    processes.push(phpProc);
    const ready = await waitForPort(8000);
    if (ready) {
      console.log('✔ PHP API ready on internal port 8000.');
    } else {
      console.error('❌ Failed to start PHP API on port 8000.');
    }
  }

  // 3. Platform Vite dev server on internal port 5173
  const viteRunning = await isPortOpen(5173);
  if (viteRunning) {
    console.log('✔ Platform Vite server already active on internal port 5173.');
  } else {
    console.log('▶ Starting Platform Vite dev server on internal port 5173...');
    const platformDir = path.join(rootDir, 'apps', 'platform');
    const viteBin = path.join(platformDir, 'node_modules', 'vite', 'bin', 'vite.js');
    // --host 127.0.0.1: never listen on the network (the shared Vite config defaults to every interface).
    const viteProc = spawn(process.execPath, [viteBin, 'dev', '--port', '5173', '--host', '127.0.0.1'], {
      cwd: platformDir,
      stdio: 'inherit',
    });
    processes.push(viteProc);
    const ready = await waitForPort(5173);
    if (ready) {
      console.log('✔ Platform Vite server ready on internal port 5173.');
    } else {
      console.error('❌ Failed to start Platform Vite server on port 5173.');
    }
  }

  // 4. Website and Unified Reverse Proxy on public port 3000
  const websiteRunning = await isPortOpen(3000);
  if (websiteRunning) {
    console.log('✔ Unified Server already active on port 3000.');
  } else {
    console.log('▶ Starting Unified Server on port 3000...');
    const websiteDir = path.join(rootDir, 'apps', 'website');
    const serverScript = path.join(websiteDir, 'local-server.cjs');
    const webProc = spawn(process.execPath, [serverScript], {
      cwd: websiteDir,
      stdio: 'inherit',
    });
    processes.push(webProc);
    const ready = await waitForPort(3000);
    if (ready) {
      console.log('✔ Unified Server ready on port 3000.');
    } else {
      console.error('❌ Failed to start Unified Server on port 3000.');
    }
  }

  console.log('\n====================================================');
  console.log('  All services ready! Access the platform at:       ');
  console.log('  --------------------------------------------------');
  console.log('  🌐 Public Website:      http://localhost:3000/');
  console.log('  🔑 User Login:          http://localhost:3000/login');
  console.log('  🛡️ Admin Login:         http://localhost:3000/admin');
  console.log('  📊 Super Admin:         http://localhost:3000/dashboard');
  console.log('  🎓 Customer Portal:     http://localhost:3000/customer');
  console.log('  💼 Employee Workspace:  http://localhost:3000/workspace');
  console.log('  🔌 PHP API:             http://localhost:3000/api/');
  console.log('====================================================\n');
  console.log('Press Ctrl+C to stop all services.\n');
}

main().catch(console.error);
