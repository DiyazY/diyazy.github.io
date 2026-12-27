import { test, expect, expectNoSidewaysScroll, readJson, newestPost } from './fixtures.mjs';

// The most used tag that is not on every post, from the built search.json.
function narrowingTag() {
  const posts = readJson('search.json'); // the same site.posts that blog.html lists
  const counts = new Map();
  for (const p of posts) {
    for (const tag of String(p.tags || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  const found = [...counts].filter(([, n]) => n < posts.length).sort((a, b) => b[1] - a[1])[0];
  if (!found) throw new Error('search.json has no tag that is on some posts but not all');
  const [tag, count] = found;
  return { tag, count, total: posts.length };
}

test('homepage opens and a menu link leads to its page', async ({ page }) => {
  const res = await page.goto('/');
  expect(res.status()).toBe(200);
  await expect(page.locator('h1.site-heading')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  // Every menu link is on screen (the phone menu wraps instead of hiding).
  const links = nav.getByRole('link');
  const n = await links.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) await expect(links.nth(i)).toBeInViewport();
  await expectNoSidewaysScroll(page);

  await nav.getByRole('link', { name: 'blog', exact: true }).click();
  await expect(page).toHaveURL(/\/blog\.html$/);
  await expect(nav.getByRole('link', { name: 'blog', exact: true })).toHaveClass(/active/);
  await expect(page.locator('.post-item').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('blog: the tag filter narrows the list, and a post opens', async ({ page }) => {
  const { tag, count, total } = narrowingTag();
  await page.goto('/blog.html');
  const visible = page.locator('.post-item:visible');
  await expect(visible).toHaveCount(Math.min(5, total));
  await expectNoSidewaysScroll(page);

  const button = page.locator(`.tag-btn[data-tag="${tag}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(new RegExp(`[?&]tag=${encodeURIComponent(tag)}`));
  await expect(visible).toHaveCount(Math.min(5, count));
  for (const tags of await visible.evaluateAll((els) => els.map((el) => JSON.parse(el.dataset.tags)))) {
    expect(tags.map((t) => t.toLowerCase())).toContain(tag);
  }
  await expectNoSidewaysScroll(page);

  const link = visible.first().locator('.post-title-link');
  const title = (await link.textContent()).trim();
  await link.click();
  await expect(page.locator('h1.post-title')).toHaveText(title);
  await expectNoSidewaysScroll(page);
});

test('search finds a known post and its result opens', async ({ page }) => {
  const post = newestPost();
  await page.goto('/');
  await page.locator('#search-input').fill(post.title);
  const result = page.locator('#search-results a.search-result-item', { hasText: post.title }).first();
  await expect(result).toBeVisible();
  await expectNoSidewaysScroll(page);
  await result.click();
  await expect(page).toHaveURL(new RegExp(`${post.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
  await expect(page.locator('h1.post-title')).toHaveText(post.title);
  await expectNoSidewaysScroll(page);
});

test('search says when search.json fails, and Try again works', async ({ page }) => {
  const post = newestPost();
  let fail = true;
  let fetches = 0;
  // fill() focuses the box (which starts a fetch) and then types. If that fetch failed in
  // between, typing would rightly start another, so the failure waits until the text is in.
  let typed;
  const isTyped = new Promise((resolve) => { typed = resolve; });
  await page.route('**/search.json', async (route) => {
    fetches++;
    if (!fail) return route.fallback();
    await isTyped;
    return route.fulfill({ status: 503, body: 'down' });
  });
  // search.js logs the failure on purpose; that is not an uncaught error.
  await page.goto('/');
  await page.locator('#search-input').fill(post.title);
  typed();
  const alert = page.locator('#search-results [role="alert"]');
  await expect(alert).toContainText("Search couldn't load");
  await expectNoSidewaysScroll(page);

  fail = false;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#search-results a.search-result-item', { hasText: post.title }).first()).toBeVisible();
  await expect(alert).toHaveCount(0);
  expect(fetches).toBe(2); // exact on purpose: a refetch loop would show here
});

test('the theme toggle changes the theme and it survives a reload', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  const toggle = page.locator('#theme-toggle');
  await toggle.click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(toggle).toHaveAttribute('aria-label', /light/i);
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await toggle.click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('an unknown address gets the 404 page', async ({ page }) => {
  const res = await page.goto('/no-such-page-e2e/');
  expect(res.status()).toBe(404);
  await expect(page).toHaveTitle(/Page Not Found/);
  await expect(page.locator('h1')).toHaveText('404');
  await expectNoSidewaysScroll(page);
});

test('a folder address without its slash is redirected, like on GitHub Pages', async ({ request }) => {
  const res = await request.get('/subscribe?from=x', { maxRedirects: 0 });
  expect(res.status()).toBe(301);
  expect(res.headers().location).toBe('/subscribe/?from=x');
});

test('outside hosts are blocked in the browser', async ({ page }) => {
  await page.goto('/');
  const outcome = await page.evaluate(() =>
    fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'reached', () => 'blocked'));
  expect(outcome).toBe('blocked');
});
