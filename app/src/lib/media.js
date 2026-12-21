/* Shrinks photos in the browser before they are uploaded, so Supabase Storage holds small files
   and uploads finish fast on phones.

   - Photos (PNG / JPG / WebP, and HEIC where the browser can open it) are resized so the longest
     side fits `maxSide`, then re-encoded as WebP (JPEG if the browser can't write WebP).
     A 4 MB phone photo of a license typically ends up around 150–400 KB and stays readable.
   - Re-encoding also strips EXIF metadata, including the GPS location phones put in photos.
   - PDFs can't be shrunk safely in the browser; they pass through unchanged (size-capped).
   - Always use the re-encoded image, even when the original is smaller. */

export const PRESETS = {
  avatar: { maxSide: 512, quality: 0.82 },       // profile photo / agency logo
  document: { maxSide: 2000, quality: 0.85 },    // ID, license, degree: must stay legible
};

const IMAGE_IN = /^image\/(png|jpe?g|webp|heic|heif)$/i;
const LIMIT_IN = 25 * 1024 * 1024;               // what we accept from the picker before shrinking

let webpOk;
function canWriteWebp() {
  if (webpOk === undefined) {
    try { webpOk = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'); }
    catch { webpOk = false; }
  }
  return webpOk;
}

async function decode(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

/**
 * Returns { blob, type, ext } ready to upload.
 * Throws an Error with a member-readable message when the file can't be used.
 */
export async function compressImage(file, preset = PRESETS.document) {
  if (!IMAGE_IN.test(file.type)) throw new Error('Please choose a PNG, JPG or WebP image.');
  if (file.size > LIMIT_IN) throw new Error('That image is over 25 MB. Please choose a smaller one.');
  let src;
  try { src = await decode(file); }
  catch { throw new Error('We couldn’t open that image. Try a JPG or PNG instead.'); }
  const w0 = src.width, h0 = src.height;
  const scale = Math.min(1, preset.maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  if (!canWriteWebp()) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }  // JPEG has no transparency
  ctx.drawImage(src, 0, 0, w, h);
  src.close?.();
  const type = canWriteWebp() ? 'image/webp' : 'image/jpeg';
  const blob = await new Promise((res) => canvas.toBlob(res, type, preset.quality));
  if (!blob) throw new Error('We couldn’t process that image. Try another one.');
  return { blob, type, ext: type === 'image/webp' ? 'webp' : 'jpg' };
}

/** Verification upload: images are compressed, PDFs pass through (max 10 MB). */
export async function prepareDocument(file) {
  if (!file.size) throw new Error('That file is empty. Please choose another copy.');
  if (file.type === 'application/pdf') {
    if (file.size > 10 * 1024 * 1024) throw new Error('That PDF is over 10 MB. Please upload a smaller copy or a photo instead.');
    // Catch mislabeled and truncated files without modifying the submitted bytes.
    const header = await file.slice(0, 16).text();
    const trailer = await file.slice(-2048).text();
    if (!/^%PDF-\d\.\d/.test(header) || !/startxref\s+\d+\s+%%EOF\s*$/.test(trailer)) {
      throw new Error('That PDF looks incomplete. Please export a new copy or upload a photo.');
    }
    return { blob: file, type: file.type, ext: 'pdf' };
  }
  if (!IMAGE_IN.test(file.type)) throw new Error('Please upload a PNG, JPG, WebP or PDF.');
  return compressImage(file, PRESETS.document);
}
