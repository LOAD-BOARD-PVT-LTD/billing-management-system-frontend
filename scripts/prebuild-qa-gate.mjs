#!/usr/bin/env node
/**
 * Build-wired QA Gate (R2).
 *
 * - Local / CI workspace (tests/ present or BILLING_QA_FORCE=1):
 *   1. Fails immediately if BILLING_QA_FORCE=1 and tests/ is missing or has 0 test files.
 *   2. Runs `npm test` (`node --test`, NOT Vitest).
 *   3. Runs `python3 /root/billing/billing-qa-suite/run_tests.py --mode offline`.
 *   Any failure aborts `npm run build`.
 *
 * - Docker build context (`.dockerignore` excludes `tests/`, no Python or
 *   `/root/billing/billing-qa-suite` inside container):
 *   Detects `!fs.existsSync('tests') && process.env.BILLING_QA_FORCE !== '1'`,
 *   executes a pure-JS static sanity check, and exits 0 cleanly.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = path.join(FRONTEND_ROOT, 'tests');
const DEFAULT_QA_RUNNER = '/root/billing/billing-qa-suite/run_tests.py';
const RELATIVE_QA_RUNNER = path.resolve(FRONTEND_ROOT, '../../billing-qa-suite/run_tests.py');

function runCommand(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });
  if (res.error) {
    console.error(`[qa-gate] Failed to execute ${cmd} ${args.join(' ')}: ${res.error.message}`);
    return 1;
  }
  return typeof res.status === 'number' ? res.status : 1;
}

function countTestFiles(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += countTestFiles(full);
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      count += 1;
    }
  }
  return count;
}

function runStaticSanityCheck() {
  const pkgPath = path.join(FRONTEND_ROOT, 'package.json');
  const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(pkgRaw);
  if (!pkg?.scripts?.build || !pkg?.scripts?.test) {
    throw new Error('package.json missing expected build/test scripts');
  }

  const requiredPaths = [
    'app',
    'features',
    'lib',
    'app/receipts/[receiptId]/pdf/route.ts',
    'features/receipts/api/bill-resource.api.ts',
    'lib/validation/phone.ts',
  ];
  for (const rel of requiredPaths) {
    const abs = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Required frontend entry missing: ${rel}`);
    }
  }
}

function main() {
  const hasTestsDir = fs.existsSync(TESTS_DIR);
  const forceStrict = process.env.BILLING_QA_FORCE === '1';

  runStaticSanityCheck();

  if (!hasTestsDir) {
    if (forceStrict) {
      console.error('[qa-gate] BILLING_QA_FORCE=1 requires tests/ directory to exist; aborting build.');
      process.exit(1);
    }
    console.log('[qa-gate] Docker context detected (tests/ excluded); static sanity check passed, skipping external runner.');
    process.exit(0);
  }

  const testFileCount = countTestFiles(TESTS_DIR);
  if (testFileCount === 0) {
    console.error('[qa-gate] tests/ exists but contains 0 *.test.ts files; aborting build.');
    process.exit(1);
  }

  console.log(`[qa-gate] Step 1/2: Running frontend unit & contract tests (npm test, ${testFileCount} test files)...`);
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const testStatus = runCommand(npmCmd, ['test'], FRONTEND_ROOT);
  if (testStatus !== 0) {
    console.error(`[qa-gate] npm test failed with exit code ${testStatus}; aborting build.`);
    process.exit(testStatus);
  }

  const qaRunner = fs.existsSync(RELATIVE_QA_RUNNER) ? RELATIVE_QA_RUNNER : DEFAULT_QA_RUNNER;
  if (!fs.existsSync(qaRunner)) {
    console.error(`[qa-gate] Missing QA suite runner at ${qaRunner}; aborting build.`);
    process.exit(1);
  }

  console.log('[qa-gate] Step 2/2: Running billing-qa-suite --mode offline...');
  const qaStatus = runCommand('python3', [qaRunner, '--mode', 'offline'], path.dirname(qaRunner));
  if (qaStatus !== 0) {
    console.error(`[qa-gate] billing-qa-suite --mode offline failed with exit code ${qaStatus}; aborting build.`);
    process.exit(qaStatus);
  }

  console.log('[qa-gate] All prebuild QA gates passed.');
}

try {
  main();
} catch (err) {
  console.error(`[qa-gate] Fatal error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
