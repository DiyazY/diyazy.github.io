// The subscribe form against a Worker answered by the test. Turnstile's
// api.js is replaced by a stand-in that hands out a token, at once or after a
// tap, so nothing leaves the machine. Contract: assets/js/subscribe.js (POST, form-encoded; 200
// {ok:true} is success, {error: validation|turnstile|rate_limit|server}).
import { test, expect, expectNoSidewaysScroll } from './fixtures.mjs';

const FAKE_TURNSTILE = `
  window.turnstile = {
    _w: [],
    render(el, opts) { this._w.push(opts); return this._w.length - 1; },
    execute(id) { const o = this._w[id]; setTimeout(() => o.callback('test-token'), 0); },
    reset() {},
  };
  window.onSubscribeTurnstileLoad();
`;

// Shows a 300 x 65 px check (Turnstile's normal size) and waits for a tap.
const INTERACTIVE_TURNSTILE = `
  window.turnstile = {
    _w: [],
    render(el, opts) { this._w.push({ el, opts }); return this._w.length - 1; },
    execute(id) {
      const { el, opts } = this._w[id];
      opts['before-interactive-callback']?.();
      const box = document.createElement('button');
      box.type = 'button';
      box.textContent = 'I am human';
      box.style.cssText = 'width:300px;height:65px';
      box.onclick = () => { opts['after-interactive-callback']?.(); opts.callback('test-token'); };
      el.replaceChildren(box);
    },
    reset(id) { this._w[id].el.replaceChildren(); },
  };
  window.onSubscribeTurnstileLoad();
`;

async function setUp(page, answer) {
  const requests = [];
  await page.route('https://challenges.cloudflare.com/turnstile/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }));
  await page.goto('/subscribe/');
  const form = page.locator('form[data-subscribe-form]').first();
  const endpoint = await form.getAttribute('data-endpoint');
  await page.route(endpoint, (route) => {
    requests.push(route.request());
    return answer(route);
  });
  return { form, requests };
}

test('subscribe: success is shown and the form is cleared', async ({ page }) => {
  const { form, requests } = await setUp(page, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}', headers: { 'access-control-allow-origin': '*' } }));
  await form.locator('input[name="email"]').fill('reader@example.com');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  await expect(form.locator('.subscribe-status')).toHaveText(/check your inbox/);
  await expect(form.locator('.subscribe-status')).toHaveAttribute('data-kind', 'ok');
  await expect(form.locator('input[name="email"]')).toHaveValue('');
  expect(requests).toHaveLength(1);
  expect(requests[0].method()).toBe('POST');
  const body = new URLSearchParams(requests[0].postData());
  expect(body.get('email')).toBe('reader@example.com');
  expect(body.get('cf-turnstile-response')).toBe('test-token');
});

test('subscribe: a refusal from the Worker is shown and the form can be retried', async ({ page }) => {
  const { form, requests } = await setUp(page, (route) =>
    route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"rate_limit"}', headers: { 'access-control-allow-origin': '*' } }));
  await form.locator('input[name="email"]').fill('reader@example.com');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  await expect(form.locator('.subscribe-status')).toHaveText(/Too many attempts/);
  await expect(form.locator('.subscribe-status')).toHaveAttribute('data-kind', 'error');
  await expect(form.locator('input[name="email"]')).toHaveValue('reader@example.com');
  await expect(form.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
  expect(requests).toHaveLength(1);
});

test('subscribe: an unreachable Worker is reported as a connection problem', async ({ page }) => {
  const { form } = await setUp(page, (route) => route.abort('connectionrefused'));
  await form.locator('input[name="email"]').fill('reader@example.com');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  await expect(form.locator('.subscribe-status')).toHaveText(/Couldn't reach the server/);
});

test('subscribe: a blocked bot check offers the RSS feed and sends nothing', async ({ page }) => {
  // No Turnstile stand-in: the shared setup blocks its host, like an ad blocker.
  const requests = [];
  page.on('request', (req) => { if (req.method() === 'POST') requests.push(req.url()); });
  await page.goto('/subscribe/');
  const form = page.locator('form[data-subscribe-form]').first();
  await form.locator('input[name="email"]').fill('reader@example.com');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  const status = form.locator('.subscribe-status');
  await expect(status).toHaveText(/bot check didn't load/);
  await expect(status.getByRole('link', { name: 'RSS feed' })).toHaveAttribute('href', '/feed.xml');
  await expect(form.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
  expect(requests).toEqual([]);
});

test('subscribe: after the bot check failed to load once, the next press loads it again and sends', async ({ page }) => {
  // First api.js request fails (connection dropped); the next one works.
  let scriptLoads = 0;
  await page.route('https://challenges.cloudflare.com/turnstile/**', (route) => {
    scriptLoads++;
    if (scriptLoads === 1) return route.abort('internetdisconnected');
    return route.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE });
  });
  await page.goto('/subscribe/');
  const form = page.locator('form[data-subscribe-form]').first();
  const requests = [];
  await page.route(await form.getAttribute('data-endpoint'), (route) => {
    requests.push(route.request());
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}', headers: { 'access-control-allow-origin': '*' } });
  });
  const button = form.getByRole('button', { name: 'Subscribe' });
  const status = form.locator('.subscribe-status');

  await form.locator('input[name="email"]').fill('reader@example.com');
  await button.click();
  await expect(status).toHaveText(/bot check didn't load.*Press Subscribe to try again/);
  await expect(button).toBeEnabled();
  expect(scriptLoads).toBe(1);

  await button.click();
  await expect(status).toHaveText(/check your inbox/);
  expect(scriptLoads).toBe(2);
  expect(requests).toHaveLength(1);
  // The failed tag is gone: only the working api.js is left on the page.
  await expect(page.locator('script[src*="challenges.cloudflare.com"]')).toHaveCount(1);
});

test('subscribe: a bad address is refused before anything is sent', async ({ page }) => {
  const { form, requests } = await setUp(page, (route) => route.fulfill({ status: 200, body: '{"ok":true}' }));
  await form.locator('input[name="email"]').fill('not-an-email');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  await expect(form.locator('.subscribe-status')).toHaveText(/doesn't look right/);
  expect(requests).toHaveLength(0);
});

test('subscribe: a reader who takes long over an interactive check still gets subscribed', async ({ page }) => {
  // The stand-in shows a button to tap, as Turnstile does with a check that
  // needs the reader, and calls back in the same way.
  await page.clock.install();
  const { form, requests } = await setUp(page, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}', headers: { 'access-control-allow-origin': '*' } }));
  await page.route('https://challenges.cloudflare.com/turnstile/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: INTERACTIVE_TURNSTILE }));
  const status = form.locator('.subscribe-status');
  await form.locator('input[name="email"]').fill('reader@example.com');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  await expect(status).toHaveText(/complete the check above/);
  const check = form.getByRole('button', { name: 'I am human' });
  const [checkBox, statusBox] = [await check.boundingBox(), await status.boundingBox()];
  expect(checkBox.y, 'the check is above the text that points at it').toBeLessThan(statusBox.y);
  await expectNoSidewaysScroll(page);

  await page.clock.runFor(60_000);
  await expect(status).toHaveText(/complete the check above/);
  await check.click();
  await expect(status).toHaveText(/check your inbox/);
  expect(requests).toHaveLength(1);
});
