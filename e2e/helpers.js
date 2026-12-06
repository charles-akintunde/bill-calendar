import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';

export const NOW = new Date('2026-12-01T12:00:00-05:00');
export const STORAGE_KEY = 'bill-calendar:v1';

export const SEVEN_BILLS = [
  { name: 'Rent', amountCents: 180000, cadence: 'monthly', nextDue: '2026-12-03' },
  { name: 'Hydro', amountCents: 11245, cadence: 'monthly', nextDue: '2026-12-15' },
  { name: 'Phone', amountCents: 6500, cadence: 'monthly', nextDue: '2026-12-18' },
  { name: 'Netflix', amountCents: 1649, cadence: 'monthly', nextDue: '2026-12-10' },
  { name: 'Spotify', amountCents: 1199, cadence: 'monthly', nextDue: '2026-12-22' },
  { name: 'Car insurance', amountCents: 144000, cadence: 'yearly', nextDue: '2027-03-15' },
  { name: 'Amazon Prime', amountCents: 9900, cadence: 'yearly', nextDue: '2027-02-02' },
  { name: 'Gym', amountCents: 2500, cadence: 'biweekly', nextDue: '2026-12-04' },
].map((bill, index) => ({ id: `seed${index}`, ...bill }));

export function makeBills(...specs) {
  return specs.map((spec, index) => ({ id: `s${index}`, cadence: 'monthly', ...spec }));
}

export async function openApp(page, { now = NOW, seed, rawStorage, runningClock = false } = {}) {
  if (runningClock) await page.clock.install({ time: now });
  else await page.clock.setFixedTime(now);
  if (seed || rawStorage !== undefined) {
    const value = rawStorage ?? JSON.stringify({ version: 1, bills: seed });
    await page.addInitScript(
      ([key, stored]) => {
        if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, stored);
      },
      [STORAGE_KEY, value],
    );
  }
  await page.goto('/');
}

export async function detectDateOrder(page) {
  await page.evaluate(() => {
    const probe = document.createElement('input');
    probe.type = 'date';
    probe.id = 'date-order-probe';
    probe.value = '2026-12-03';
    document.body.append(probe);
    probe.focus();
  });
  const order = [];
  for (let position = 0; position < 2; position += 1) {
    await page.keyboard.press('ArrowUp');
    const value = await page.evaluate(() => document.getElementById('date-order-probe').value);
    await page.keyboard.press('ArrowDown');
    order.push(value.slice(0, 4) !== '2026' ? 'year' : value.slice(5, 7) !== '12' ? 'month' : 'day');
    await page.keyboard.press('ArrowRight');
  }
  await page.evaluate(() => document.getElementById('date-order-probe').remove());
  return [...order, ['year', 'month', 'day'].find((part) => !order.includes(part))];
}

export async function typeDateDigits(page, isoDate, order) {
  const [year, month, day] = isoDate.split('-');
  const digits = { year, month, day };
  for (const [position, part] of order.entries()) {
    await page.keyboard.type(digits[part]);
    if (part === 'year' && position < order.length - 1) await page.keyboard.press('ArrowRight');
  }
}

export async function addBill(page, { name, amount, cadence = 'Monthly', nextDue }) {
  const toggle = page.locator('#add-toggle');
  if (await toggle.isVisible()) await toggle.click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Amount', { exact: true }).fill(amount);
  await page.getByLabel('How often', { exact: true }).selectOption({ label: cadence });
  await page.getByLabel('Next due').fill(nextDue);
  await page.getByRole('button', { name: 'Add bill' }).click();
}

export function toCents(text) {
  return Math.round(Number.parseFloat(text.replace(/[^0-9.]/g, '')) * 100);
}

export function summary(page) {
  return {
    nextDate: page.getByTestId('next-due-date'),
    nextDetail: page.getByTestId('next-due-detail'),
    total: page.getByTestId('total-due'),
    setAside: page.getByTestId('set-aside'),
    setAsideDetail: page.getByTestId('set-aside-detail'),
    setAsideAll: page.getByTestId('set-aside-large'),
  };
}

export async function expectNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

export async function contrastReport(page, selectors) {
  return page.evaluate((list) => {
    const parse = (value) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) throw new Error(`Unsupported colour: ${value}`);
      const [r, g, b, a = 1] = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const over = (top, below) => ({
      r: top.r * top.a + below.r * (1 - top.a),
      g: top.g * top.a + below.g * (1 - top.a),
      b: top.b * top.a + below.b * (1 - top.a),
      a: 1,
    });
    const background = (node) => {
      const layers = [];
      for (let current = node; current; current = current.parentElement) {
        layers.push(parse(getComputedStyle(current).backgroundColor));
      }
      return layers.reduceRight((below, layer) => over(layer, below), { r: 255, g: 255, b: 255, a: 1 });
    };
    const channel = (value) => {
      const unit = value / 255;
      return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const ratio = (a, b) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light + 0.05) / (dark + 0.05);
    };

    return list.map(({ selector, pseudo }) => {
      const node = document.querySelector(selector);
      if (!node) return { selector, missing: true };
      const textColor = parse(getComputedStyle(node, pseudo ?? null).color);
      const bg = background(node);
      return { selector, pseudo, ratio: ratio(over(textColor, bg), bg) };
    });
  }, selectors);
}

export const PREFS_KEY = 'bill-calendar:prefs:v1';

export async function seedPrefs(page, prefs) {
  await page.addInitScript(
    ([key, stored]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, stored);
    },
    [PREFS_KEY, JSON.stringify(prefs)],
  );
}

export async function downloadFrom(page, trigger) {
  const [download] = await Promise.all([page.waitForEvent('download'), trigger.click()]);
  const bytes = await readFile(await download.path());
  return { name: download.suggestedFilename(), bytes, text: bytes.toString('utf8') };
}

export async function openCsvHelp(page) {
  await page.getByText('How to import a spreadsheet').click();
}

export async function chooseFile(page, inputId, name, text) {
  await page.locator(`#${inputId}`).setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text, 'utf8') });
}
