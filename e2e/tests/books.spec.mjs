import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect, expectNoSidewaysScroll } from './fixtures.mjs';

// Expectations come from _data/books.yml and _config.yml (parsed with the Ruby
// that builds the site), so an edited price, title or edition doesn't break
// these tests. The page renders the first edition as the default and never
// picks one by the browser's locale: the visitor picks it with the chips.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
function readYaml(rel) {
  const json = execFileSync('ruby', ['-ryaml', '-rjson', '-rdate', '-e',
    'puts JSON.generate(YAML.safe_load(File.read(ARGV[0]), permitted_classes: [Date, Time], aliases: true))',
    `${ROOT}${rel}`], { encoding: 'utf8' });
  return JSON.parse(json);
}
const SHELVES = readYaml('_data/books.yml');
const CONFIG = readYaml('_config.yml');
const AUTHOR_STORE = CONFIG.author.amazon_store;
const STORES = new Set(['com', 'de', 'co.uk', 'se', 'fr', 'it', 'es', 'nl', 'pl', 'ca', 'com.au', 'co.jp', 'com.br', 'com.mx', 'in']);

const hasAsin = (e) => Boolean(e.asin && e.asin !== '');
const hasPrice = (e) => Boolean(e.price && e.price !== '');

// The address a visitor should land on for one edition (product page, author
// store or a title search), as _includes/book-url.html promises.
function expectedUrl(e) {
  if (hasAsin(e)) return `https://www.amazon.${e.store}/dp/${e.asin}`;
  if (e.store === 'com') return AUTHOR_STORE;
  return `https://www.amazon.${e.store}/s?k=`; // prefix: the query is checked separately
}

// The shown price, as _includes/book-price.html formats it; '' when none.
function expectedPrice(e) {
  if (!hasPrice(e)) return '';
  return { USD: `$${e.price}`, EUR: `€${e.price}`, GBP: `£${e.price}` }[e.currency] ?? `${e.price} ${e.currency}`;
}

function expectHref(href, e) {
  const want = expectedUrl(e);
  if (want.endsWith('?k=')) {
    expect(href.startsWith(want), `${href} should search amazon.${e.store}`).toBe(true);
    const q = new URL(href).searchParams.get('k');
    expect(q).toContain(e.title);
  } else {
    expect(href).toBe(want);
  }
}

const featured = SHELVES.filter((s) => s.layout === 'featured').flatMap((s) => s.items);
const multi = featured.find((b) => b.editions.length > 1);

// The edition a visitor from that locale would pick: one sold on their
// marketplace (when they have one), else one in their language.
function editionFor(book, { store, lang }) {
  return book.editions.find((e) => e.store === store) ?? book.editions.find((e) => e.lang === lang);
}

async function expectChosen(card, book, e) {
  const btn = card.locator('a.book-buy-btn');
  expectHref(await btn.getAttribute('href'), e);
  await expect(btn).toHaveAttribute('target', '_blank');
  // analytics.js reads these for book_clicked
  await expect(btn).toHaveAttribute('data-edition', e.label);
  await expect(btn).toHaveAttribute('data-store', e.store);
  await expect(btn).toHaveAttribute('data-asin', String(hasAsin(e)));
  await expect(card.locator('[data-book-store]')).toHaveText(e.store);
  await expect(card.locator('[data-book-price]')).toHaveText(expectedPrice(e));
  const title = card.locator('[data-book-title]');
  await expect(title).toHaveText(e.title);
  await expect(title).toHaveAttribute('lang', e.lang);
  const cover = card.locator('[data-book-cover]');
  await expect(cover).toHaveAttribute('src', new RegExp(`/assets/images/books/${(e.cover || book.cover).replace(/\./g, '\\.')}$`));
  await expect(cover).toHaveAttribute('alt', `Cover of ${e.title}`);
  // the cover really loads (no broken image after a swap)
  await expect.poll(() => cover.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(card.getByRole('button', { name: e.label, exact: true })).toHaveAttribute('aria-pressed', 'true');
}

for (const visitor of [
  { locale: 'en-GB', store: 'co.uk', lang: 'en' },
  { locale: 'en-CA', store: 'ca', lang: 'en' },
  { locale: 'fi-FI', store: null, lang: 'fi' }, // no Amazon marketplace of their own
]) {
  test.describe(`a visitor with locale ${visitor.locale}`, () => {
    test.use({ locale: visitor.locale });

    test('gets the first edition whatever the locale, and can pick another with a chip', async ({ page }) => {
      if (!multi) throw new Error('_data/books.yml has no featured book with more than one edition');
      const mine = editionFor(multi, visitor);
      if (!mine) throw new Error(`no ${multi.slug} edition for ${visitor.locale}`);
      // A country with its own edition must not fall back to another country's.
      if (visitor.store) expect(mine.store).toBe(visitor.store);
      await page.goto('/books.html');
      expect(await page.evaluate(() => navigator.language)).toBe(visitor.locale);

      const card = page.locator(`#${multi.slug}`);
      await expect(card.locator('.edition-chooser')).toBeVisible();
      await expect(card.locator('.edition-list')).toBeHidden();
      await expectChosen(card, multi, multi.editions[0]);

      await card.getByRole('button', { name: mine.label, exact: true }).click();
      await expectChosen(card, multi, mine);
      await expect(card.locator('.edition-chip[aria-pressed="true"]')).toHaveCount(1);
      await expectNoSidewaysScroll(page);
    });
  });
}

test('every edition chip, in turn, shows its own link and price (none when it has none)', async ({ page }) => {
  await page.goto('/books.html');
  for (const book of featured.filter((b) => b.editions.length > 1)) {
    const card = page.locator(`#${book.slug}`);
    // Each step starts from the previous edition, so a price left over from a
    // priced edition next to an unpriced one would show here.
    for (const e of [...book.editions, book.editions[0]]) {
      await card.getByRole('button', { name: e.label, exact: true }).click();
      await expectChosen(card, book, e);
    }
  }
  await expectNoSidewaysScroll(page);
});

test('every buy link on the books page has a real store address', async ({ page }) => {
  await page.goto('/books.html');
  const links = page.locator('a[data-book-buy], a[data-author-store], .edition-chip');
  const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? el.dataset.url));
  const all = SHELVES.flatMap((s) => s.items).flatMap((b) => b.editions);
  expect(hrefs.length).toBeGreaterThanOrEqual(all.length);
  for (const href of hrefs) {
    const url = new URL(href); // throws on an empty or relative address
    expect(url.protocol).toBe('https:');
    const store = url.hostname.replace(/^www\.amazon\./, '');
    expect(STORES.has(store), `${href} is not an Amazon store`).toBe(true);
    expect(url.pathname === '/s' ? url.searchParams.get('k') : url.pathname).not.toMatch(/^\/?$/);
  }
  await expect(page.locator('a[data-author-store]')).toHaveAttribute('href', AUTHOR_STORE);

  // Compact tiles: each links to its first edition, with its price or none.
  for (const book of SHELVES.filter((s) => s.layout !== 'featured').flatMap((s) => s.items)) {
    const tile = page.locator(`a.book-tile#${book.slug}`);
    const e = book.editions[0];
    expectHref(await tile.getAttribute('href'), e);
    const meta = tile.locator('.book-tile-meta');
    await expect(meta).toContainText(`amazon.${e.store}`);
    if (hasPrice(e)) await expect(meta).toContainText(expectedPrice(e));
    else await expect(meta).not.toContainText('·');
  }
  await expectNoSidewaysScroll(page);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('every edition is still listed as a link, with its price or none', async ({ page }) => {
    await page.goto('/books.html');
    for (const book of featured) {
      const card = page.locator(`#${book.slug}`);
      await expect(card.locator('.book-buy')).toBeHidden();
      const items = card.locator('.edition-list > li');
      await expect(items).toHaveCount(book.editions.length);
      for (const [i, e] of book.editions.entries()) {
        const item = items.nth(i);
        expectHref(await item.locator('a').getAttribute('href'), e);
        await expect(item.locator('a')).toContainText(e.title);
        await expect(item.locator('.edition-meta')).toHaveText(
          hasPrice(e) ? `amazon.${e.store} · ${expectedPrice(e)}` : `amazon.${e.store}`);
      }
    }
    await expectNoSidewaysScroll(page);
  });
});
