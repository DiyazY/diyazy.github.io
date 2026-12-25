// The subscribe form against a Worker answered by the test. Turnstile's
// api.js is replaced by a stand-in that hands out a token, so nothing leaves
// the machine. Contract: assets/js/subscribe.js (POST, form-encoded; 200
// {ok:true} is success, {error: validation|turnstile|rate_limit|server}).
import { test, expect } from './fixtures.mjs';

const FAKE_TURNSTILE = `
  window.turnstile = {
    _w: [],
    render(el, opts) { this._w.push(opts); return this._w.length - 1; },
    execute(id) { const o = this._w[id]; setTimeout(() => o.callback('test-token'), 0); },
    reset() {},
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

test('subscribe: a bad address is refused before anything is sent', async ({ page }) => {
  const { form, requests } = await setUp(page, (route) => route.fulfill({ status: 200, body: '{"ok":true}' }));
  await form.locator('input[name="email"]').fill('not-an-email');
  await form.getByRole('button', { name: 'Subscribe' }).click();
  await expect(form.locator('.subscribe-status')).toHaveText(/doesn't look right/);
  expect(requests).toHaveLength(0);
});
