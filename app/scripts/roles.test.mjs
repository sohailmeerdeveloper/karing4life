import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

test('portal routes admit only active members of the requested role', async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [{
      name: 'role-fixtures',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/lib/auth.jsx')) return `
          export let member;
          export const signIn = (roles, status) => {
            member = { ready: true, user: { id: 'test' }, roles, profile: { roles, status } };
          };
          export const useAuth = () => member;
          export const justSignedOut = () => false;
        `;
        if (id.endsWith('/portal/context.jsx')) return 'export const PortalProvider = ({role}) => "entered:" + role;';
        if (id.endsWith('/portal/PortalLayout.jsx') || id.endsWith('/components/Boot.jsx')) return 'export default () => null;';
        if (id.endsWith('/portal/ui.jsx')) return 'export const Btn = () => null;';
        if (id.endsWith('/lib/supabase.js')) return 'export const supabase = {}, errText = String;';
      },
    }],
  });
  try {
    const { default: Portal } = await server.ssrLoadModule('/src/portal/PortalApp.jsx');
    const { signIn } = await server.ssrLoadModule('/src/lib/auth.jsx');
    const render = path => renderToStaticMarkup(h(MemoryRouter, { initialEntries: ['/portal/' + path] },
      h(Routes, null, h(Route, { path: '/portal/*', element: h(Portal) }))));
    for (const role of ['family', 'caregiver', 'agency', 'socialworker']) {
      signIn([role], 'active');
      assert.equal(render(role), 'entered:' + role);
      for (const page of ['platform', 'users', 'kommunity', 'verification', 'reports', 'logs']) {
        assert.equal(render('admin/' + page), '', role + ' must not enter admin/' + page);
      }
    }
    signIn(['admin'], 'active');
    assert.equal(render('admin/platform'), 'entered:admin');
    signIn(['admin'], 'suspended');
    assert.match(render('admin/platform'), /Account unavailable/);
  } finally {
    await server.close();
  }
});
