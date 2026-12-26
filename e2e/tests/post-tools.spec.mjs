import { test, expect, expectNoSidewaysScroll, readJson, newestPost } from './fixtures.mjs';

// The copy-link button and the keyboard shortcuts on a post page. Texts and
// keys as promised in assets/js/share-copy.js, assets/js/shortcuts.js and
// _layouts/post.html.
const COPIED = 'Link copied';
const FAILED = "Couldn't copy. The link is in the address bar.";

// A post with both a previous and a next post: the second newest.
function middlePost() {
  const posts = readJson('posts.json');
  if (posts.length < 3) throw new Error('posts.json needs at least 3 posts');
  return posts[1];
}

test.describe('copy link', () => {
  test('copies the post address and says so', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const post = newestPost();
    await page.goto(`${post.path}?utm_source=e2e#comments`);
    const button = page.getByRole('button', { name: 'Copy link' });
    await button.click();
    await expect(page.locator('.share-status')).toHaveText(COPIED);
    // The post's own address: no query string or #fragment from the address bar.
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(post.url);
    await expectNoSidewaysScroll(page);
  });

  test('when the clipboard API refuses, the fallback still copies the address', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    });
    const post = newestPost();
    await page.goto(post.path);
    const button = page.getByRole('button', { name: 'Copy link' });
    await button.click();
    await expect(page.locator('.share-status')).toHaveText(COPIED);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(post.url);
    await expect(button).toBeFocused(); // the hidden textarea gave the focus back
  });

  test('when every way to copy is refused, the reader is told where the link is', async ({ page }) => {
    await page.addInitScript(() => {
      if (navigator.clipboard) navigator.clipboard.writeText = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
      document.execCommand = () => false;
    });
    const post = newestPost();
    await page.goto(post.path);
    const status = page.locator('.share-status');
    await expect(status).toHaveAttribute('role', 'status');
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(status).toHaveText(FAILED);
    await expect(status).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${post.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    await expectNoSidewaysScroll(page);
  });
});

test.describe('keyboard shortcuts', () => {
  test('"/" focuses search, and Escape clears it', async ({ page }) => {
    await page.goto(middlePost().path);
    const search = page.locator('#search-input');
    await page.locator('h1.post-title').click();
    await page.keyboard.press('/');
    await expect(search).toBeFocused();
    await expect(search).toHaveValue(''); // the "/" opened search, it wasn't typed
    await page.keyboard.type('edge');
    await expect(search).toHaveValue('edge');
    await page.keyboard.press('Escape');
    await expect(search).toHaveValue('');
    await expect(search).not.toBeFocused();
  });

  for (const [key, cls] of [['ArrowLeft', '.nav-prev'], ['ArrowRight', '.nav-next']]) {
    test(`${key} opens the ${cls === '.nav-prev' ? 'previous' : 'next'} post`, async ({ page }) => {
      await page.goto(middlePost().path);
      const link = page.locator(`.post-navigation a${cls}`);
      const href = await link.getAttribute('href');
      expect(href).toBeTruthy();
      await page.locator('h1.post-title').click();
      await page.keyboard.press(key);
      await expect(page).toHaveURL(new RegExp(`${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
      await expect(page.locator('h1.post-title')).toBeVisible();
    });
  }

  test('the same keys typed in the search or subscribe field are just typing', async ({ page }) => {
    const post = middlePost();
    await page.goto(post.path);
    const here = new RegExp(`${post.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

    const search = page.locator('#search-input');
    await search.click();
    await page.keyboard.type('a/b');
    await expect(search).toHaveValue('a/b');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('x');
    await expect(search).toHaveValue('a/xb'); // the arrows moved the caret
    await expect(page).toHaveURL(here);

    const email = page.locator('#subscribe-email-post');
    await email.click();
    await page.keyboard.type('me/you@example.com');
    await expect(email).toHaveValue('me/you@example.com');
    await expect(email).toBeFocused(); // "/" did not jump to search
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await expect(email).toBeFocused();
    await expect(page).toHaveURL(here);
  });
});
