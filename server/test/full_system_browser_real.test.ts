import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { switchDatabase, initDatabase, closeDatabase } from '../src/db/database.js';
import { runSeed } from '../src/db/seed.js';
import { startTestServer, TestServerInstance } from './helpers/testServer.js';

function createStaticServer(distDir: string): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = req.url ? req.url.split('?')[0] : '/';
      let filePath = path.join(distDir, reqPath === '/' ? 'index.html' : reqPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      const mimeTypes: Record<string, string> = {
        '.html': 'text/html',
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2'
      };
      try {
        const content = fs.readFileSync(filePath);
        res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
        res.end(content);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function launchSupportedBrowser(): Promise<Browser | null> {
  try {
    return await chromium.launch({ headless: true, channel: 'chrome' });
  } catch {
    try {
      return await chromium.launch({ headless: true, channel: 'msedge' });
    } catch {
      try {
        return await chromium.launch({ headless: true });
      } catch {
        return null;
      }
    }
  }
}

function getColomboWeekdayAndDate(): { todayStr: string; isWeekday: boolean } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')!.value;
  const m = parts.find((p) => p.type === 'month')!.value;
  const d = parts.find((p) => p.type === 'day')!.value;
  const todayStr = `${y}-${m}-${d}`;
  const day = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay();
  return { todayStr, isWeekday: day >= 1 && day <= 5 };
}

describe('Full-System Playwright E2E Suite (Calendar, Staff Profile, Security & Navigation)', { concurrency: 1 }, () => {
  let browser: Browser | null = null;
  let context: BrowserContext;
  let page: Page;
  let testServer: TestServerInstance | null = null;
  let staticServer: http.Server | null = null;
  let appBaseUrl = '';
  let testDbPath = '';
  const pageErrors: string[] = [];

  async function loginViaUi(email: string, password: string) {
    await page.getByPlaceholder('e.g. admin@skoolsys.edu').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByPlaceholder('e.g. admin@skoolsys.edu').fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForSelector('.nav-links', { timeout: 10000 });
  }

  async function logoutViaUi() {
    const logoutBtn = page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first();
    await logoutBtn.click();
    await page.getByPlaceholder('e.g. admin@skoolsys.edu').waitFor({ state: 'visible', timeout: 10000 });
  }

  before(async () => {
    const tempDir = os.tmpdir();
    testDbPath = path.join(tempDir, `skoolsys_full_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.db`);
    process.env.DB_PATH = testDbPath;
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'full_system_e2e_jwt_secret_at_least_32_characters_2026';
    process.env.ALLOW_DISPOSABLE_SEED = '1';
    process.env.CONFIRM_DISPOSABLE_SEED = '1';

    switchDatabase(testDbPath);
    initDatabase();
    runSeed();

    testServer = await startTestServer({ DB_PATH: testDbPath });

    const clientDist = path.resolve(import.meta.dirname, '../../client/dist');
    if (!fs.existsSync(path.join(clientDist, 'index.html'))) {
      throw new Error(`Client build not found at ${clientDist}. Run 'npm run build:client' first.`);
    }
    const srv = await createStaticServer(clientDist);
    staticServer = srv.server;
    appBaseUrl = srv.url;

    browser = await launchSupportedBrowser();
    if (!browser) {
      throw new Error('Playwright browser binary unavailable. Install Chromium via: npx playwright install chromium');
    }

    context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    page = await context.newPage();

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('dialog', async (dialog) => {
      await dialog.accept().catch(() => {});
    });

    await page.route(
      (url) => url.pathname.startsWith('/api/'),
      async (route, request) => {
        const url = new URL(request.url());
        const targetUrl = `${testServer!.baseUrl}${url.pathname}${url.search}`;
        const forwardHeaders: Record<string, string> = { ...request.headers() };
        delete forwardHeaders['host'];
        delete forwardHeaders['origin'];
        delete forwardHeaders['referer'];
        delete forwardHeaders['content-length'];
        delete forwardHeaders['connection'];
        try {
          const resp = await fetch(targetUrl, {
            method: request.method(),
            headers: forwardHeaders,
            body: request.postDataBuffer() || undefined
          });
          const headers: Record<string, string> = {};
          resp.headers.forEach((v, k) => {
            headers[k] = v;
          });
          await route.fulfill({ status: resp.status, headers, body: Buffer.from(await resp.arrayBuffer()) });
        } catch {
          await route.abort();
        }
      }
    );
  });

  after(async () => {
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (testServer) await testServer.close().catch(() => {});
    if (staticServer) {
      staticServer.closeAllConnections?.();
      await new Promise<void>((resolve) => staticServer!.close(() => resolve()));
    }
    closeDatabase();
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      if (fs.existsSync(`${testDbPath}-wal`)) fs.unlinkSync(`${testDbPath}-wal`);
      if (fs.existsSync(`${testDbPath}-shm`)) fs.unlinkSync(`${testDbPath}-shm`);
    } catch {}
  });

  it('1. Principal manages Yearly School Calendar (Yearly, Monthly, Filterable List) and verifies live Holiday banner', async () => {
    await page.goto(`${appBaseUrl}/#/login`);
    await loginViaUi('admin@skoolsys.edu', 'admin123');

    await page.locator('.nav-item').filter({ hasText: 'School Settings' }).click();
    await page.locator('[role="tab"]').filter({ hasText: 'Yearly School Calendar' }).click();
    await page.locator('button:has-text("Add Override")').waitFor({ state: 'visible', timeout: 8000 });

    const { todayStr } = getColomboWeekdayAndDate();

    // Add today's date as a Holiday override
    await page.locator('button:has-text("Add Override")').click();
    const modal = page.locator('[role="dialog"]').last();
    await modal.waitFor({ state: 'visible', timeout: 6000 });

    // Ensure Day Category is Holiday (even if today happens to be a weekend)
    await modal.locator('input[type="date"]').first().fill(todayStr);
    await modal.getByLabel('Day Category').click();
    await page.locator('[role="option"]:has-text("Holiday (School Closed)")').click();
    await modal.getByPlaceholder('e.g., Thai Pongal Holiday, Term 2 Exam, Saturday Makeup Classes').fill('Annual Sports Meet Holiday');
    await modal.getByPlaceholder('Any schedule notes, exam grade scope, or administrative remarks...').fill('All-school sports closure');
    await modal.locator('button:has-text("Save Override")').click();

    await page.waitForSelector('text=Holiday (1)', { timeout: 8000 });

    // Verify Monthly View
    await page.locator('label:has-text("Monthly")').click();
    await page.waitForSelector('.kcc-cal-month-grid', { timeout: 6000 });
    assert.ok((await page.locator('.kcc-day--holiday').count()) >= 1, 'Monthly grid must highlight holiday date with color class');

    // Verify Filterable List View
    await page.locator('label:has-text("List (1)")').click();
    await page.waitForSelector('text=Annual Sports Meet Holiday', { timeout: 6000 });
    await page.getByPlaceholder('Search title, notes, or YYYY-MM-DD...').fill('Sports Meet');
    assert.ok(await page.locator('td:has-text("Annual Sports Meet Holiday")').isVisible());

    // Verify Live Status across Dashboard & Classroom Status Monitoring
    await page.locator('.nav-item').filter({ hasText: 'Dashboard' }).click();
    await page.waitForSelector('.kcc-kpi-card', { timeout: 8000 });
    const dashText = await page.textContent('.app-container');
    assert.ok(dashText?.includes('Annual Sports Meet Holiday') || dashText?.includes('Holiday'), 'Dashboard must show active holiday override');

    await page.locator('.nav-item').filter({ hasText: 'Classroom Status' }).click();
    await page.waitForSelector('text=Holiday: Annual Sports Meet Holiday', { timeout: 8000 });

    // Revert the holiday override via ConfirmModal
    await page.locator('.nav-item').filter({ hasText: 'School Settings' }).click();
    await page.locator('[role="tab"]').filter({ hasText: 'Yearly School Calendar' }).click();
    await page.locator('label:has-text("List (1)")').click();
    await page.locator('button[aria-label="Delete Annual Sports Meet Holiday"]').click();
    await page.locator('button:has-text("Remove Override")').click();
    await page.waitForSelector('text=Holiday (0)', { timeout: 8000 });
  });

  it('2. Teacher updates Staff Metadata, Meta Dates, Login Email, and Password via Sidebar & Profile Page', async () => {
    await logoutViaUi();
    await loginViaUi('nimali.perera@skoolsys.edu', 'teacher123');

    // Non-admin RBAC gate check on #/settings
    await page.evaluate(() => {
      window.location.hash = '#/settings';
    });
    await page.waitForSelector('text=Administrative Access Required', { timeout: 8000 });
    assert.equal(await page.locator('[role="tab"]:has-text("Yearly School Calendar")').count(), 0);

    // Confirm top-right navbar no longer duplicates the profile trigger and open Profile via Sidebar
    assert.equal(await page.locator('.navbar-profile-btn').count(), 0);
    await page.locator('.nav-item').filter({ hasText: 'My Profile' }).click();
    await page.waitForSelector('text=Account & Staff Meta Dates', { timeout: 8000 });

    const pageText = await page.textContent('.app-container');
    assert.ok(pageText?.includes('Account Created'));
    assert.ok(pageText?.includes('Last Sign-In'));
    assert.ok(pageText?.includes('Password Changed'));
    assert.ok(pageText?.includes('Email Updated'));

    // Save extended staff metadata & institutional dates
    await page.getByPlaceholder('e.g. Senior Teacher (SLTS 2-I)').fill('SLTS Class 2-I Senior Teacher');
    await page.getByPlaceholder('e.g. B.Sc. (Hons) Mathematics, PGDE').fill('B.A. English, PGDE');
    await page.getByLabel('School Joining / Appointment Date').fill('2020-01-15');
    await page.getByLabel('Date of Birth').fill('1990-04-12');
    await page.getByPlaceholder('e.g. Spouse / Guardian Name').fill('Mr. K. Perera');
    await page.getByPlaceholder('+94 71 000 0000').fill('+94 77 888 9999');
    await page.getByPlaceholder('Street, town / division, district').fill('18 Beach Road, Kattankudy');

    await page.locator('button:has-text("Save Profile & Metadata")').click();
    await page.waitForSelector('text=Personal profile and staff metadata saved.', { timeout: 8000 });

    // Reload browser page and verify persisted fields
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Account & Staff Meta Dates', { timeout: 8000 });
    assert.equal(await page.getByPlaceholder('e.g. Senior Teacher (SLTS 2-I)').inputValue(), 'SLTS Class 2-I Senior Teacher');
    assert.equal(await page.getByLabel('School Joining / Appointment Date').inputValue(), '2020-01-15');

    // Verify real class & subject assignments on Assignments & History tab
    await page.locator('[role="tab"]').filter({ hasText: 'Assignments & History' }).click();
    const assignmentsPanel = page.getByRole('tabpanel', { name: 'Assignments & History' });
    await assignmentsPanel.getByText('Grade 8-A').first().waitFor({ state: 'visible', timeout: 6000 });
    assert.ok((await assignmentsPanel.innerText()).toUpperCase().includes('ENGLISH'));

    // Switch to Email & Password Security tab inside UserProfile
    await page.locator('[role="tab"]').filter({ hasText: 'Email & Password Security' }).click();
    await page.waitForSelector('button:has-text("Update Login Email")', { timeout: 6000 });

    // Update login email
    await page.getByPlaceholder('new.email@kcc.sch.lk').fill('nimali.updated@skoolsys.edu');
    await page.getByPlaceholder('Re-enter new email').fill('nimali.updated@skoolsys.edu');
    await page.getByPlaceholder('Verify your identity').fill('teacher123');
    await page.locator('button:has-text("Update Login Email")').click();
    await page.waitForSelector('text=nimali.updated@skoolsys.edu', { timeout: 8000 });

    // Update password (with live checklist)
    const passInputs = page.locator('input[placeholder="••••••••"]');
    await passInputs.nth(0).fill('teacher123');
    await passInputs.nth(1).fill('NimaliSecure2026!');
    await passInputs.nth(2).fill('NimaliSecure2026!');
    await page.locator('button:has-text("Update Password")').click();
    await page.waitForSelector('text=Password updated successfully', { timeout: 8000 });

    // Sign out and log back in with the NEW email and NEW password
    await logoutViaUi();
    await loginViaUi('nimali.updated@skoolsys.edu', 'NimaliSecure2026!');

    // Check personal security & account activity log via Sidebar footer profile snippet
    await page.locator('.user-snippet').click();
    await page.locator('[role="tab"]').filter({ hasText: 'Session & Activity Log' }).click();
    await page.waitForSelector('text=Recent Account & Security Activity', { timeout: 6000 });
    const logText = await page.textContent('.app-container');
    assert.ok(logText?.includes('Email Changed'));
    assert.ok(logText?.includes('Password Changed'));
    assert.ok(logText?.includes('Signed In'));
  });

  it('3. Principal Staff Directory displays updated staff meta dates and Mobile layout renders cleanly', async () => {
    await logoutViaUi();
    await loginViaUi('admin@skoolsys.edu', 'admin123');

    await page.locator('.nav-item').filter({ hasText: 'Staff' }).click();
    await page.waitForSelector('table', { timeout: 8000 });

    const searchInput = page.locator('input[placeholder*="Search"]').first();
    await searchInput.fill('Nimali');
    await page.waitForTimeout(400);

    const nimaliRow = page.locator('tr').filter({ hasText: 'Nimali' }).first();
    await nimaliRow.locator('td').last().locator('button').first().click();

    const viewModal = page.locator('[role="dialog"]').last();
    await viewModal.waitFor({ state: 'visible', timeout: 6000 });
    const modalText = await viewModal.innerText();
    assert.ok(modalText.includes('SLTS Class 2-I Senior Teacher'));
    assert.ok(modalText.includes('2020-01-15'));
    assert.ok(modalText.includes('B.A. English, PGDE'));
    assert.ok(modalText.includes('nimali.updated@skoolsys.edu'));
    await viewModal.locator('button:has-text("Close")').click();

    // Verify Mobile Viewport (375x812) drawer & bottom nav to My Profile
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForSelector('.mobile-bottom-nav', { timeout: 6000 });
    await page.locator('.mobile-bottom-nav button:has-text("More")').click();
    await page.waitForSelector('.sidebar.open', { timeout: 6000 });
    await page.locator('.sidebar.open .nav-item').filter({ hasText: 'My Profile' }).click();
    await page.waitForSelector('text=Account & Staff Meta Dates', { timeout: 8000 });

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 4
    );
    assert.equal(hasHorizontalOverflow, false, 'Mobile profile view must not overflow horizontally');
    assert.deepEqual(pageErrors, [], `Expected zero uncaught runtime page errors, got: ${pageErrors.join('; ')}`);
  });
});
