const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

const root = path.resolve(__dirname, '..');
const webRoot = path.join(root, 'apps', 'web');
const expoRoot = path.join(root, 'rork-2026-main', 'expo');
const port = Number(process.env.ADMIN_AUTH_SCAN_PORT || 3102);
const url = `http://127.0.0.1:${port}/admin`;
const distDir = process.env.ADMIN_AUTH_SCAN_DIST_DIR || '.next';
const accessibilityEnabled = process.argv.includes('--accessibility');
const screenshotsEnabled = process.argv.includes('--screenshots');
const sectionLabels = [
  'Action Center',
  'Launch Center',
  'Release Settings',
  'Case Center',
  'Users',
  'Roles & Access',
  'Real Tester Round',
  'Photo Verification',
  'Report Queue',
  'Safety Enforcement',
  'Posts',
  'Stories',
  'Events',
  'Questions',
  'Service Review',
  'Payments',
  'Paid Users',
  'Membership Plans',
  'Payment Health',
  'Push Health',
  'Master Data',
  'Ops Status',
  'Audit Log',
];

loadLocalTargetContext({ root });
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');
if (process.env.SUPABASE_TARGET_CONFIRM !== projectRef) {
  throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref before the authenticated admin scan can create a disposable account.');
}
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('Invalid target database host');
const disposableDbOptions = { ...connectionOptions(process.env), options: '-c default_transaction_read_only=off' };
const serviceRoleKey = new Entry('kurdlove-supabase-service-role', projectRef).getPassword();
const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!serviceRoleKey || !databasePassword) throw new Error('Disposable admin scan credentials are missing');
const baseUrl = `https://${projectRef}.supabase.co`;
let scanCredentials = null;

async function serviceRequest(url, { body, method = 'POST', expected = 200 } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status !== expected) throw new Error(`Disposable admin request returned ${response.status}: ${payload.message || payload.msg || 'unknown error'}`);
  return payload;
}

async function provisionDisposableAdmin() {
  const suffix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const credentials = {
    email: `admin-browser-${suffix}@example.com`,
    password: `${crypto.randomBytes(24).toString('base64url')}Aa1!`,
    userId: null,
    totpSecret: null,
  };
  const created = await serviceRequest(`${baseUrl}/auth/v1/admin/users`, {
    body: {
      email: credentials.email,
      password: credentials.password,
      email_confirm: true,
      user_metadata: { account_purpose: 'disposable_authenticated_admin_browser_scan' },
    },
  });
  credentials.userId = created.id;
  if (!credentials.userId) throw new Error('Disposable admin user was not created');

  const client = new Client({
    ...disposableDbOptions,
    password: databasePassword,
  });
  try {
    await client.connect();
    const operator = await client.query(`
      select user_id
      from public.profiles
      where role = 'super_admin'
        and status = 'active'
        and deleted_at is null
        and coalesce(is_synthetic_user, false) = false
      order by created_at
      limit 1
    `);
    const operatorId = operator.rows[0]?.user_id;
    if (!operatorId) throw new Error('No active real super admin is available for the disposable browser scan');
    await client.query("select set_config('request.jwt.claim.sub', $1, false)", [operatorId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', false)");
    const updated = await client.query(`
      update public.profiles
      set role = 'admin',
          status = 'active',
          deleted_at = null,
          is_synthetic_user = false,
          is_internal_test_account = true,
          profile_visibility = 'none'
      where user_id = $1
      returning user_id
    `, [credentials.userId]);
    if (!updated.rowCount) throw new Error('Disposable admin profile was not created');
  } catch (error) {
    await removeDisposableAdmin(credentials.userId);
    throw error;
  } finally {
    await client.end().catch(() => undefined);
  }
  return credentials;
}

async function removeDisposableAdmin(userId) {
  if (!userId) return;
  await serviceRequest(`${baseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

function base32Bytes(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = secret.toUpperCase().replace(/=+$/u, '').split('').map((character) => {
    const value = alphabet.indexOf(character);
    if (value < 0) throw new Error('Invalid TOTP secret');
    return value.toString(2).padStart(5, '0');
  }).join('');
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}

function totpCode(secret) {
  const counter = Math.floor(Date.now() / 30_000);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', base32Bytes(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(value % 1_000_000).padStart(6, '0');
}

const { chromium } = require(require.resolve('playwright', { paths: [expoRoot] }));
let server = null;

function requestReady() {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { timeout: 10_000 }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.on('timeout', () => request.destroy(new Error('Admin request timed out')));
    request.on('error', reject);
  });
}

async function waitForServer() {
  let lastError = null;
  for (let attempt = 0; attempt < 180; attempt += 1) {
    if (server?.exitCode !== null) {
      throw new Error(`Admin server exited before it became ready (exit ${server.exitCode}).`);
    }
    try {
      const status = await requestReady();
      if (status >= 200 && status < 400) return;
      lastError = new Error(`Admin readiness endpoint returned ${status}.`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw lastError || new Error('Admin server did not become ready');
}

function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { shell: true, stdio: 'ignore' });
    return;
  }
  child.kill('SIGTERM');
}

async function signIn(page) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').fill(scanCredentials.email);
  await page.locator('input[autocomplete="current-password"]').fill(scanCredentials.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  const navigation = page.getByRole('navigation', { name: 'Admin sections' });
  const mfaGate = page.locator('.admin-mfa-gate');
  const loginStatus = page.locator('.admin-login-status');
  const outcome = await Promise.race([
    navigation.waitFor({ state: 'visible', timeout: 45_000 }).then(() => 'dashboard'),
    mfaGate.waitFor({ state: 'visible', timeout: 45_000 }).then(() => 'mfa'),
  ]).catch(() => 'timeout');

  if (outcome === 'dashboard') return;
  if (outcome === 'mfa') {
    const codeField = mfaGate.getByLabel('Six-digit authenticator code');
    await codeField.waitFor({ state: 'visible', timeout: 20_000 });
    const secretLocator = mfaGate.locator('.admin-mfa-enrollment code');
    if (!scanCredentials.totpSecret) await secretLocator.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
    if (await secretLocator.isVisible().catch(() => false)) {
      scanCredentials.totpSecret = (await secretLocator.textContent())?.trim() || null;
    }
    if (!scanCredentials.totpSecret) throw new Error('Disposable admin MFA secret was not available');
    const code = totpCode(scanCredentials.totpSecret);
    await codeField.fill(code);
    await mfaGate.getByRole('button', { name: /Activate MFA|Verify and continue/u }).click();
    await navigation.waitFor({ state: 'visible', timeout: 45_000 });
    return;
  }

  const status = await loginStatus.textContent().catch(() => null);
  const signInLabel = await page.getByRole('button', { name: /Sign In|Signing in/u }).textContent().catch(() => null);
  const bodyText = (await page.locator('body').innerText().catch(() => '')).slice(0, 1200);
  throw new Error([
    `Admin sign-in did not reach the dashboard (${outcome}).`,
    status ? `Status: ${status.trim()}` : 'No login status was rendered.',
    signInLabel ? `Button: ${signInLabel.trim()}` : 'Sign-in button was not found.',
    `Page: ${page.url()}`,
    `Body: ${bodyText}`,
  ].join('\n'));
}

function adminSectionButton(page, label) {
  return page
    .getByRole('navigation', { name: 'Admin sections' })
    .getByRole('button', { name: label, exact: true });
}

async function navigateMobileSection(page, label) {
  await page.getByRole('button', { name: 'Open admin navigation', exact: true }).click();
  const button = adminSectionButton(page, label);
  await button.waitFor({ state: 'visible', timeout: 20_000 });
  await button.click();
}

async function scanDesktop(browser, axeSource) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedResponses = [];
  const failedResponseReads = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      const failedResponse = { status: response.status(), url: response.url(), body: '' };
      failedResponses.push(failedResponse);
      failedResponseReads.push(
        response.text().then((body) => { failedResponse.body = body.slice(0, 1000); }).catch(() => undefined),
      );
    }
  });

  await signIn(page);
  await page.locator('.admin-v2-live-loading').waitFor({ state: 'hidden', timeout: 60_000 });
  const sections = [];
  for (const label of sectionLabels) {
    const button = adminSectionButton(page, label);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await page.waitForTimeout(250);
    if (label === 'Release Settings') {
      await page.locator('.admin-release-settings').waitFor({ state: 'visible', timeout: 45_000 });
    }
    if (label === 'Roles & Access') {
      await page.locator('.admin-role-management').waitFor({ state: 'visible', timeout: 45_000 });
    }
    if (label === 'Real Tester Round') {
      await page.locator('.admin-real-tester-requirements article').first().waitFor({ state: 'visible', timeout: 45_000 });
    }
    if (label === 'Photo Verification') {
      await page.locator('.admin-media-pipeline-panel').waitFor({ state: 'visible', timeout: 45_000 });
      await page.locator('.admin-media-pipeline-panel').getByText('Live storage budget', { exact: true }).waitFor({ state: 'visible', timeout: 45_000 });
      await page.locator('.admin-media-pipeline-panel').getByRole('button', { name: 'Refresh', exact: true }).waitFor({ state: 'visible', timeout: 45_000 });
    }
    const active = await button.getAttribute('aria-current') === 'page';
    const mainText = (await page.locator('#admin-workspace-content').innerText()).slice(0, 4000);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    const launchChecks = label === 'Launch Center' ? {
      releaseDecisionVisible: await page.getByText('One stable English v1 before expansion', { exact: true }).isVisible(),
      timingTabs: await page.locator('.admin-launch-timing-filter button').allTextContents(),
      guidanceCount: await page.locator('.admin-launch-guide').count(),
      actionCount: await page.locator('.admin-launch-task-actions').count(),
      evidenceRequirementVisible: await page.getByText(/Completion evidence required/u).first().isVisible(),
    } : null;
    const releaseChecks = label === 'Release Settings' ? {
      headingVisible: await page.locator('.admin-release-settings').getByRole('heading', { name: 'Release Settings', exact: true }).isVisible(),
      languageBoundaryVisible: await page.getByText('English (United States)', { exact: true }).isVisible(),
      saveVisible: await page.getByRole('button', { name: 'Save audited settings', exact: true }).isVisible(),
      requiredValues: await page.locator('.admin-release-checklist').first().locator(':scope > div:not(.admin-release-panel-head)').count(),
      providerLinks: await page.locator('.admin-release-providers a').count(),
    } : null;
    const roleChecks = label === 'Roles & Access' ? {
      panelVisible: await page.locator('.admin-role-management').isVisible(),
      protectionNoticeVisible: await page.getByText('Protected role distribution', { exact: true }).isVisible(),
      permissionTemplates: await page.locator('.admin-role-permissions > section').count(),
      directoryVisible: await page.locator('.admin-role-directory').isVisible(),
      searchVisible: await page.getByRole('searchbox', { name: 'Search profiles for role assignment' }).isVisible(),
      loadErrorVisible: await page.locator('.admin-role-management .admin-role-message.error').isVisible().catch(() => false),
    } : null;
    const betaChecks = label === 'Real Tester Round' ? {
      requirementCards: await page.locator('.admin-real-tester-requirements article').count(),
      publicLinkVisible: await page.getByText('https://kurdlove-beta.pages.dev/auth', { exact: true }).isVisible(),
      copyInstructionsVisible: await page.getByRole('button', { name: 'Copy instructions', exact: true }).isVisible(),
      enrollmentVisible: await page.getByText('Add a registered person to the test round', { exact: true }).isVisible(),
      missionSelectorVisible: await page.locator('.admin-real-tester-enroll select').nth(1).isVisible(),
      fallbackText: await page.locator('.admin-real-tester-requirements .admin-v2-empty').textContent().catch(() => null),
    } : null;
    const mediaSafeBannerVisible = label === 'Photo Verification'
      ? await page.getByText(/Safe (rollout state|QA preview)/, { exact: true }).isVisible().catch(() => false)
      : false;
    const mediaQaRowVisible = label === 'Photo Verification'
      ? await page.getByText(/QA preview · [1-9][0-9]* QA · 0%/).isVisible().catch(() => false)
      : false;
    const mediaChecks = label === 'Photo Verification' ? {
      panelVisible: await page.locator('.admin-media-pipeline-panel').isVisible(),
      snapshotActionVisible: await page.getByRole('button', { name: 'Capture snapshot', exact: true }).isVisible(),
      storageBudgetVisible: await page.getByText('Configured budget', { exact: true }).isVisible(),
      migratedCountVisible: await page.getByText('Legacy photos migrated', { exact: true }).isVisible(),
      retainedCountVisible: await page.getByText('Originals retained', { exact: true }).isVisible(),
      safeRolloutVisible: mediaSafeBannerVisible || mediaQaRowVisible,
      statusUnavailableVisible: await page.getByText('Media status unavailable', { exact: true }).isVisible().catch(() => false),
    } : null;
    if (label === 'Launch Center' && screenshotsEnabled) {
      await page.screenshot({ path: path.join(root, 'tmp', 'admin-launch-center-desktop.png'), fullPage: true });
    }
    if (label === 'Release Settings' && screenshotsEnabled) {
      await page.screenshot({ path: path.join(root, 'tmp', 'admin-release-settings-desktop.png'), fullPage: true });
    }
    if (label === 'Real Tester Round' && screenshotsEnabled) {
      await page.screenshot({ path: path.join(root, 'tmp', 'admin-beta-invites-desktop.png'), fullPage: true });
    }
    if (label === 'Photo Verification' && screenshotsEnabled) {
      await page.screenshot({ path: path.join(root, 'tmp', 'admin-media-pipeline-desktop.png'), fullPage: true });
    }
    let accessibilityViolations = [];
    if (axeSource) {
      await page.addScriptTag({ content: axeSource });
      accessibilityViolations = await page.evaluate(async () => {
        const scan = await window.axe.run(document.querySelector('#admin-workspace-content'), {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        });
        return scan.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          nodes: violation.nodes.length,
          help: violation.help,
          samples: violation.nodes.slice(0, 8).map((node) => ({
            target: node.target,
            html: node.html.slice(0, 400),
            failureSummary: node.failureSummary,
          })),
        }));
      });
    }
    sections.push({ label, active, overflow, textLength: mainText.trim().length, launchChecks, releaseChecks, roleChecks, betaChecks, mediaChecks, accessibilityViolations });
  }

  await Promise.all(failedResponseReads);

  return { sections, pageErrors, consoleErrors, failedResponses, context, page };
}

async function scanMobile(page) {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#admin-workspace-content').waitFor({ state: 'visible', timeout: 45_000 });
  await page.waitForTimeout(500);
  if (screenshotsEnabled) {
    await navigateMobileSection(page, 'Launch Center');
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(root, 'tmp', 'admin-launch-center-mobile.png'), fullPage: true });
    await navigateMobileSection(page, 'Release Settings');
    await page.locator('.admin-release-settings').waitFor({ state: 'visible', timeout: 20_000 });
    await page.screenshot({ path: path.join(root, 'tmp', 'admin-release-settings-mobile.png'), fullPage: true });
  }
  await navigateMobileSection(page, 'Roles & Access');
  await page.locator('.admin-role-management').waitFor({ state: 'visible', timeout: 45_000 });
  const roleDimensions = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    panelVisible: Boolean(document.querySelector('.admin-role-management')),
  }));
  await navigateMobileSection(page, 'Real Tester Round');
  await page.locator('.admin-real-tester-requirements').waitFor({ state: 'visible', timeout: 20_000 });
  await page.locator('.admin-real-tester-requirements article').first().waitFor({ state: 'visible', timeout: 45_000 });
  const betaRequirementCards = await page.locator('.admin-real-tester-requirements article').count();
  if (screenshotsEnabled) {
    await page.screenshot({ path: path.join(root, 'tmp', 'admin-beta-invites-mobile.png'), fullPage: true });
  }
  await navigateMobileSection(page, 'Photo Verification');
  await page.locator('.admin-media-pipeline-panel').waitFor({ state: 'visible', timeout: 45_000 });
  await page.locator('.admin-media-pipeline-panel').getByText('Live storage budget', { exact: true }).waitFor({ state: 'visible', timeout: 45_000 });
  await page.locator('.admin-media-pipeline-panel').getByRole('button', { name: 'Refresh', exact: true }).waitFor({ state: 'visible', timeout: 45_000 });
  if (screenshotsEnabled) {
    await page.screenshot({ path: path.join(root, 'tmp', 'admin-media-pipeline-mobile.png'), fullPage: true });
  }
  const dimensions = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    viewportHeight: window.innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
    mediaPanelVisible: Boolean(document.querySelector('.admin-media-pipeline-panel')),
  }));
  dimensions.betaRequirementCards = betaRequirementCards;
  return { dimensions, roleDimensions, pageErrors };
}

async function main() {
  let serverOutput = '';
  try {
    scanCredentials = await provisionDisposableAdmin();
    server = spawn('pnpm', ['exec', 'next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: webRoot,
      shell: true,
      env: { ...process.env, ADMIN_NEXT_DIST_DIR: distDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
    server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });
    await waitForServer();
    let axeSource = null;
    if (accessibilityEnabled) {
      const response = await fetch('https://cdn.jsdelivr.net/npm/axe-core@4.10.3/axe.min.js');
      if (!response.ok) throw new Error(`Could not load axe-core (${response.status})`);
      axeSource = await response.text();
    }
    const browser = await chromium.launch({ headless: true });
    try {
      const desktopSession = await scanDesktop(browser, axeSource);
      const mobile = await scanMobile(desktopSession.page);
      await desktopSession.context.close();
      const { context: _context, page: _page, ...desktop } = desktopSession;
      const failures = [];
      for (const section of desktop.sections) {
        if (!section.active) failures.push(`${section.label} did not become active`);
        if (section.overflow) failures.push(`${section.label} has document-level horizontal overflow`);
        if (section.textLength < 20) failures.push(`${section.label} rendered too little content`);
        if (section.label === 'Launch Center') {
          if (!section.launchChecks?.releaseDecisionVisible) failures.push('Launch Center release decision is not visible');
          if (!['Do now', 'Do next', 'Later', 'All timing'].every((label) => section.launchChecks?.timingTabs.includes(label))) failures.push('Launch Center timing controls are incomplete');
          if (!section.launchChecks?.guidanceCount) failures.push('Launch Center has no task guidance');
          if (!section.launchChecks?.actionCount) failures.push('Launch Center has no direct actions');
          if (!section.launchChecks?.evidenceRequirementVisible) failures.push('Launch Center completion evidence rule is not visible');
        }
        if (section.label === 'Release Settings') {
          if (!section.releaseChecks?.headingVisible) failures.push('Release Settings heading is not visible');
          if (!section.releaseChecks?.languageBoundaryVisible) failures.push('Release Settings en-US boundary is not visible');
          if (!section.releaseChecks?.saveVisible) failures.push('Release Settings audited save action is not visible');
          if ((section.releaseChecks?.requiredValues ?? 0) < 12) failures.push('Release Settings required-value checklist is incomplete');
          if ((section.releaseChecks?.providerLinks ?? 0) < 4) failures.push('Release Settings provider console links are incomplete');
        }
        if (section.label === 'Roles & Access') {
          if (!section.roleChecks?.panelVisible) failures.push('Roles & Access management panel is not visible');
          if (!section.roleChecks?.protectionNoticeVisible) failures.push('Roles & Access protection notice is not visible');
          if ((section.roleChecks?.permissionTemplates ?? 0) !== 2) failures.push('Roles & Access permission templates are incomplete');
          if (!section.roleChecks?.directoryVisible) failures.push('Roles & Access profile directory is not visible');
          if (!section.roleChecks?.searchVisible) failures.push('Roles & Access profile search is not visible');
          if (section.roleChecks?.loadErrorVisible) failures.push('Roles & Access data failed to load');
        }
        if (section.label === 'Real Tester Round') {
          if (section.betaChecks?.requirementCards !== 11) failures.push(`Real Tester Round shows ${section.betaChecks?.requirementCards ?? 0} of 11 real-tester requirements`);
          if (!section.betaChecks?.publicLinkVisible) failures.push('Real Tester Round public test link is not visible');
          if (!section.betaChecks?.copyInstructionsVisible) failures.push('Real Tester Round tester instruction action is not visible');
          if (!section.betaChecks?.enrollmentVisible) failures.push('Real Tester Round registered-member enrollment is not visible');
          if (!section.betaChecks?.missionSelectorVisible) failures.push('Real Tester Round mission selector is not visible');
        }
        if (section.label === 'Photo Verification') {
          if (!section.mediaChecks?.panelVisible) failures.push('Profile media operations panel is not visible');
          if (!section.mediaChecks?.snapshotActionVisible) failures.push('Profile media storage snapshot action is not visible');
          if (!section.mediaChecks?.storageBudgetVisible) failures.push('Profile media storage budget is not visible');
          if (!section.mediaChecks?.migratedCountVisible) failures.push('Profile media legacy migration count is not visible');
          if (!section.mediaChecks?.retainedCountVisible) failures.push('Profile media retained-original count is not visible');
          if (!section.mediaChecks?.safeRolloutVisible) failures.push('Profile media safe rollout state is not visible');
          if (section.mediaChecks?.statusUnavailableVisible) failures.push('Profile media live status failed to load');
        }
        const severeAccessibility = section.accessibilityViolations.filter((violation) => ['serious', 'critical'].includes(violation.impact));
        if (severeAccessibility.length) failures.push(`${section.label} has ${severeAccessibility.length} serious/critical accessibility rule violation(s)`);
      }
      if (desktop.pageErrors.length) failures.push(`${desktop.pageErrors.length} desktop page error(s)`);
      if (desktop.consoleErrors.length) failures.push(`${desktop.consoleErrors.length} desktop console error(s)`);
      if (desktop.failedResponses.length) failures.push(`${desktop.failedResponses.length} failed network response(s)`);
      if (mobile.pageErrors.length) failures.push(`${mobile.pageErrors.length} mobile page error(s)`);
      if (!mobile.roleDimensions.panelVisible) failures.push('Mobile Roles & Access management panel is not visible');
      if (mobile.roleDimensions.scrollWidth > mobile.roleDimensions.viewportWidth + 1) failures.push('Mobile Roles & Access has document-level horizontal overflow');
      if (mobile.dimensions.betaRequirementCards !== 11) failures.push(`Mobile Real Tester Round shows ${mobile.dimensions.betaRequirementCards} of 11 requirements`);
      if (!mobile.dimensions.mediaPanelVisible) failures.push('Mobile profile media operations panel is not visible');
      if (mobile.dimensions.scrollWidth > mobile.dimensions.viewportWidth + 1) failures.push('Mobile admin has document-level horizontal overflow');

      const result = {
        ok: failures.length === 0,
        projectRef,
        accessibilityEnabled,
        screenshotsEnabled,
        screenshotPaths: screenshotsEnabled ? [
          'tmp/admin-launch-center-desktop.png',
          'tmp/admin-launch-center-mobile.png',
          'tmp/admin-release-settings-desktop.png',
          'tmp/admin-release-settings-mobile.png',
          'tmp/admin-beta-invites-desktop.png',
          'tmp/admin-beta-invites-mobile.png',
          'tmp/admin-media-pipeline-desktop.png',
          'tmp/admin-media-pipeline-mobile.png',
        ] : [],
        desktop,
        mobile,
        failures,
      };
      console.log(JSON.stringify(result));
      if (failures.length) process.exitCode = 1;
    } finally {
      await browser.close();
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    if (serverOutput) console.error(serverOutput.slice(-4000));
    process.exitCode = 1;
  } finally {
    killTree(server);
    try {
      await removeDisposableAdmin(scanCredentials?.userId);
    } catch (cleanupError) {
      console.error(`Disposable admin cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
      process.exitCode = 1;
    }
  }
}

main();
