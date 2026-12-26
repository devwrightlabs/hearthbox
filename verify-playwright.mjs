import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/pw/node_modules/playwright-core');

const PORT = 45182;
const BASE_URL = 'http://127.0.0.1:' + PORT;

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: process.cwd(),
  stdio: ['ignore', 'pipe', 'pipe'],
});

await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('Preview server timeout')), 15000);
  const onData = (chunk) => {
    const s = chunk.toString();
    if (s.includes(String(PORT)) || s.includes('Local:')) {
      clearTimeout(timeout);
      resolve();
    }
  };
  server.stdout.on('data', onData);
  server.stderr.on('data', onData);
  server.on('exit', (code) => {
    clearTimeout(timeout);
    reject(new Error('Preview server exited early with code ' + code));
  });
});

fs.mkdirSync(path.join(process.cwd(), 'qa-screenshots'), { recursive: true });

const report = { viewports: {}, interactiveFlow: {} };
const browser = await chromium.launch({
  headless: true,
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
});

try {
  for (const vp of [
    { name: '390x844', width: 390, height: 844 },
    { name: '375x812', width: 375, height: 812 },
  ]) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    const routes = ['/', '/box', '/cookbook', '/passes', '/support'];
    const routeResults = {};

    for (const r of routes) {
      await page.goto(BASE_URL + r, { waitUntil: 'networkidle' });
      const metrics = await page.evaluate(() => {
        const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const buttons = Array.from(document.querySelectorAll('button, a')).filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });
        const smallTargets = buttons
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.height < 43.5 || rect.width < 43.5;
          })
          .map((el) => ({
            tag: el.tagName,
            text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40),
            w: Math.round(el.getBoundingClientRect().width),
            h: Math.round(el.getBoundingClientRect().height),
          }));
        const signInButtons = Array.from(document.querySelectorAll('button, a')).filter((el) =>
          /sign in with pi/i.test(el.textContent || '')
        ).length;
        const emailOrPwdInputs = document.querySelectorAll(
          'input[type="email"], input[type="password"]'
        ).length;
        return { overflowPx, totalInteractive: buttons.length, smallTargets, signInButtons, emailOrPwdInputs };
      });
      routeResults[r] = metrics;
      if (vp.name === '390x844' && (r === '/' || r === '/box' || r === '/passes')) {
        const slug = r === '/' ? 'home' : r.slice(1);
        await page.screenshot({ path: path.join(process.cwd(), 'qa-screenshots', '390x844-' + slug + '.png'), fullPage: false });
      }
    }

    if (vp.name === '390x844') {
      await page.goto(BASE_URL + '/box', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Open Recipe' }).first().click();
      await page.getByRole('button', { name: '2×' }).click();
      const scaledOk = await page.getByText('3 cups yellow cornmeal').isVisible();

      await page.getByRole('button', { name: 'Start Hands-Free Cook Mode' }).click();
      const cookModeOk = await page.getByText('Hands-Free Cook Mode', { exact: true }).isVisible();
      await page.getByRole('button', { name: 'Exit cook mode' }).click();
      await page.getByRole('button', { name: 'Close recipe' }).click();

      await page.getByRole('button', { name: 'Rescue', exact: true }).click();
      await page.locator('#rescue-paste').fill("Nana's Peach Cobbler\nFrom: Auntie Kay\nServes: 8\n2 cups peaches\n1 cup flour\nBake at 350 for 40 min");
      await page.getByRole('button', { name: 'Auto-Parse Text Message' }).click();
      await page.getByRole('button', { name: /Save to Grandma Ruth/i }).click();
      const rescuedVisible = await page.getByRole("heading", { name: "Nana's Peach Cobbler" }).isVisible();

      await page.goto(BASE_URL + '/passes', { waitUntil: 'networkidle' });
      const piPriceVisible = await page.getByText('53.18 PI').first().isVisible();
      const pegPayVisible = await page.getByText(/Powered by PegPay/i).first().isVisible();
      await page.getByRole('button', { name: 'Gift' }).first().click();
      await page.locator('#gift-recipient').fill("Mom's Kitchen");
      await page.getByRole('button', { name: /Send Gift Pass/i }).click();
      await page.waitForTimeout(450);
      const giftVoucherVisible = await page.getByText(/HB-ARCHIVE-/i).first().isVisible();

      report.interactiveFlow = {
        scaledOk,
        cookModeOk,
        rescuedVisible,
        piPriceVisible,
        pegPayVisible,
        giftVoucherVisible,
      };
    }

    report.viewports[vp.name] = {
      consoleErrors,
      pageErrors,
      routes: routeResults,
    };
    await context.close();
  }
} finally {
  await browser.close();
  server.kill('SIGTERM');
}

console.log(JSON.stringify(report, null, 2));
