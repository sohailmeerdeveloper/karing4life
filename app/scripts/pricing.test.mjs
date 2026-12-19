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
        if (id.endsWith('/lib/settings.jsx')) {
          return 'export const useSettings = () => ({ caregiver_region_price: 12.34, agency_region_price: 56.78, caregiver_trial_days: 14 })';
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
  } finally {
    await server.close();
  }
});
