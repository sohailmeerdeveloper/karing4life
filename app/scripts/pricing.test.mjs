import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

test('role pages use configured rates for one, three and all regions', async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [{
      name: 'fixture-settings',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/lib/auth.jsx')) return 'export const useAuth = () => ({ roles: [] })';
        if (id.endsWith('/lib/settings.jsx')) {
          return 'export const useSettings = () => ({ caregiver_region_price: 12.34, agency_region_price: 56.78, caregiver_trial_days: 21, contact_pack_price: 3.45, contact_pack_size: 6, family_post_cooldown_days: 9, free_contacts_per_post: 17 })';
        }
      },
    }],
  });
  try {
    for (const [page, expected] of [
      ['Caregivers', ['$12.34', '$37.02', '$197.44']],
      ['Agencies', ['$56.78', '$170.34', '$908.48']],
    ]) {
      const { default: Page } = await server.ssrLoadModule('/src/pages/' + page + 'Page.jsx');
      const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Page)));
      const prices = Array.from(html.matchAll(/class="rule-val">([^<]+) \/ mo</g), m => m[1]);
      assert.deepEqual(prices, expected, page);
    }
    const { default: Membership } = await server.ssrLoadModule('/src/pages/MembershipPage.jsx');
    const { REGIONS } = await server.ssrLoadModule('/src/data/data.js');
    for (const key of [...REGIONS.map(r => r.key), '', 'constructor', 'invalid']) {
      const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/membership?region=' + key] }, createElement(Membership)));
      const selected = REGIONS.find(r => r.key === key);
      assert.ok(html.includes(selected ? '1 selected' : '0 selected'), key);
      assert.ok(html.includes('Monthly total</span><strong>' + (selected ? '$12.34' : '$0.00')), key);
      if (selected) assert.ok(html.includes('aria-label="Remove ' + selected.name + '"'));
    }
    const { default: Pricing } = await server.ssrLoadModule('/src/pages/PricingPage.jsx');
    const pricing = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Pricing)));
    for (const phrase of ['every 9 days', '17 free contacts', '6 extra contacts for $3.45', '21 days free', '$12.34', '$56.78']) {
      assert.ok(pricing.includes(phrase), phrase);
    }
  } finally {
    await server.close();
  }
});
