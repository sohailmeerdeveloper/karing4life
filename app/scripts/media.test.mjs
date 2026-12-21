import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareDocument } from '../src/lib/media.js';

const pdf = (...parts) => new Blob(parts, { type: 'application/pdf' });

test('reject empty, mislabeled, truncated, unsupported and oversized documents', async () => {
  await assert.rejects(prepareDocument(pdf()), /empty/);
  await assert.rejects(prepareDocument(pdf('broken')), /incomplete/);
  await assert.rejects(prepareDocument(pdf('%PDF-1.4\nQA')), /incomplete/);
  await assert.rejects(prepareDocument(new Blob(['QA'], { type: 'text/plain' })), /PNG/);
  await assert.rejects(prepareDocument(pdf(new Uint8Array(10485761))), /10 MB/);
  await assert.rejects(prepareDocument(new Blob([new Uint8Array(26214401)], { type: 'image/png' })), /25 MB/);
});

test('PDF at the size limit passes through unchanged', async () => {
  const start = '%PDF-1.7\n', end = '\nstartxref\n123\n%%EOF\n';
  const file = pdf(start, new Uint8Array(10485760 - start.length - end.length), end);
  assert.equal((await prepareDocument(file)).blob, file);
});

test('even a smaller original cannot bypass metadata stripping', async t => {
  const input = new Blob(['EXIF'], { type: 'image/jpeg' });
  const encoded = new Blob(['canvas output'], { type: 'image/webp' });
  const canvas = {
    getContext: () => ({ drawImage() {} }),
    toDataURL: () => 'data:image/webp',
    toBlob: done => done(encoded),
  };
  globalThis.document = { createElement: () => canvas };
  globalThis.window = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 20, height: 10 });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.createImageBitmap;
  });
  assert.equal((await prepareDocument(input)).blob, encoded);
});
