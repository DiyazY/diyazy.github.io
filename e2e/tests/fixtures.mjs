// Shared test setup: every test fails on an uncaught page error, and the
// browser can reach only the local server (other hosts are aborted; a test
// may answer a specific outside URL itself with page.route, which runs first).
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SITE = process.env.E2E_SITE || fileURLToPath(new URL('../../_site', import.meta.url));

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const local = new URL(baseURL).host;
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.host !== local) return route.abort('blockedbyclient');
      return route.fallback();
    });
    await use(context);
  },
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err));
    await use(page);
    expect(errors.map(String), 'uncaught page errors').toEqual([]);
  },
});

export { expect };

// The page must not scroll sideways (checked at the phone width).
export async function expectNoSidewaysScroll(page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, 'page scrolls sideways').toBeLessThanOrEqual(clientWidth);
}

// A pattern for toHaveURL: the address ends with exactly this path.
export function urlEndsWith(path) {
  return new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
}

export function readJson(name) {
  return JSON.parse(readFileSync(`${SITE}/${name}`, 'utf8'));
}

// The newest published post, from the built posts.json, so new or edited
// posts don't break the tests.
export function newestPost() {
  const posts = readJson('posts.json');
  if (!posts.length) throw new Error('posts.json lists no posts');
  return posts[0];
}
