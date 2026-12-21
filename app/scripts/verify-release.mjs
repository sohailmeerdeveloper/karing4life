// Verify public deployment integrity without logging in, fetching customer data or submitting forms.
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { NAV, FOOT } from '../src/portal/nav.js';

const host = 'https://www.karing4life.com';
const home = readFileSync('dist/index.html','utf8');
const entry = home.match(/\/assets\/index-[\w-]+\.js/)[0];
for (let attempt = 0; attempt < 20; attempt++) {
  const res = await fetch(host, {cache:'no-store'});
  if (res.ok && (await res.text()).includes(entry)) break;
  if (attempt === 19) throw Error('Production entry has not rolled out yet');
  await wait(5000);
}
console.log('Live entry matches the local build', entry);
const pages = new Set(['/','/signin','/join','/privacy','/terms','/membership','/faq','/reset-password','/kommunity']);
for (const [role, items] of Object.entries(NAV)) {
  for (const {to} of [...items,...FOOT]) pages.add('/portal/' + role + (to ? '/'+to : ''));
}
const assets = readdirSync('dist/assets').filter(name => /\.(js|css)$/.test(name));
async function check(path, asset=false) {
  const response = await fetch(host+path);
  assert.equal(response.status,200,path);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (asset) assert.ok(bytes.equals(readFileSync('dist'+path)), 'Asset mismatch '+path);
  else assert.ok(bytes.toString().includes(entry), 'Missing release on '+path);
}
const queue = [...pages].map(p=>()=>check(p)).concat(assets.map(a=>()=>check('/assets/'+a,true)));
await Promise.all(Array.from({length:3},async()=>{
  while(queue.length) await queue.shift()();
}));
console.log('PASS', pages.size, 'public and portal URLs and', assets.length, 'JavaScript and CSS bundles');
