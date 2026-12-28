// Outside hosts are blocked (fixtures.mjs), so Three.js never loads here:
// these tests cover the page as a visitor without the 3D view gets it.
import { test, expect, expectNoSidewaysScroll } from './fixtures.mjs';

test('home lab: without the 3D library, every device is still listed with its details', async ({ page }) => {
  const res = await page.goto('/homelab.html');
  expect(res.status()).toBe(200);
  await expect(page.locator('#homelab-scene')).toHaveAttribute('data-ready', 'fallback');
  await expect(page.locator('.homelab-fallback').filter({ visible: true })).toContainText('The 3D view needs WebGL');

  // The same data the 3D scene draws. A device whose tier has no heading in
  // homelab.html would be in the scene but missing from the list.
  const devices = await page.locator('#homelab-data').evaluate((node) => JSON.parse(node.textContent).devices);
  await expect(page.locator('.homelab-device')).toHaveCount(devices.length);
  for (const d of devices) {
    const item = page.locator('.homelab-devices > li').filter({ has: page.locator(`[data-device="${d.id}"]`) });
    await expect(item.locator('.homelab-device-name')).toHaveText(d.name);
    await expect(item.locator('.homelab-device-role')).toHaveText(d.role);
    // "Runs" only for a device that runs something.
    const expected = [d.model, d.specs, ...(d.services.length ? [d.services.join(', ')] : [])];
    await expect(item.locator('dd')).toHaveText(expected);
  }
  await expectNoSidewaysScroll(page);
});
