import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const segments = (process.env.SITE_BASE_PATH || '').split('/').filter(Boolean);
const base = segments.length ? `/${segments.join('/')}/` : '/';
const source = await readFile(path.join(root, 'src/images/ai-ethics-mark.svg'), 'utf8');
const pages = [];
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(file);
    else if (entry.name.endsWith('.html')) pages.push(file);
  }
}
await collect(output);
assert(pages.length > 0, 'Doğrulanacak sayfa yok. Önce npm run build çalıştırın.');
let commonIcons;
for (const file of pages) {
  const relative = path.relative(output, file).split(path.sep).join('/');
  const html = await readFile(file, 'utf8');
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map(([tag]) =>
    Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]))
  ).filter(link => ['icon', 'apple-touch-icon', 'mask-icon'].includes(link.rel));
  assert.equal(links.length, 7, `${relative}: eksik veya yinelenen simge tanımı`);
  assert(links.some(link => link.rel === 'apple-touch-icon' && link.sizes === '180x180'));
  assert(links.some(link => link.rel === 'mask-icon'));
  const pageUrl = new URL(`${base}${relative}`, 'https://example.test');
  const urls = links.map(link => new URL(link.href, pageUrl).pathname).sort();
  if (commonIcons) assert.deepEqual(urls, commonIcons, `${relative}: sayfalar farklı simgelere gidiyor`);
  else commonIcons = urls;

  for (const link of links) {
    const url = new URL(link.href, pageUrl);
    assert(url.pathname.startsWith(base), `${relative}: site dışındaki simge yolu`);
    assert.match(url.pathname.slice(base.length), /^assets\/ae-[a-f0-9]{12}(?:-(?:16|32|48|apple-touch|pinned))?\.(?:png|ico|svg)$/, `${relative}: sürümlenmemiş simge`);
    const data = await readFile(path.join(output, url.pathname.slice(base.length)));
    if (link.type === 'image/svg+xml') assert.equal(data.toString(), source, `${relative}: logo ile sekme simgesi uyuşmuyor`);
    if (link.type === 'image/png' || link.rel === 'apple-touch-icon') {
      assert.equal(data.subarray(1, 4).toString(), 'PNG');
      const size = Number(link.sizes.split('x')[0]);
      assert.equal(data.readUInt32BE(16), size);
      assert.equal(data.readUInt32BE(20), size);
    }
    if (link.type === 'image/x-icon') {
      assert.equal(data.readUInt16LE(0), 0);
      assert.equal(data.readUInt16LE(2), 1);
      assert.equal(data.readUInt16LE(4), 3);
      for (const [index, size] of [16, 32, 48].entries()) {
        const entry = 6 + index * 16;
        assert.equal(data[entry], size);
        assert.equal(data[entry + 1], size);
        assert.equal(data.readUInt16LE(entry + 4), 1);
        assert.equal(data.readUInt16LE(entry + 6), 32);
        const offset = data.readUInt32LE(entry + 12);
        assert(offset + data.readUInt32LE(entry + 8) <= data.length);
        assert.equal(data.readUInt32LE(offset), 40);
        assert.equal(data.readInt32LE(offset + 4), size);
        assert.equal(data.readInt32LE(offset + 8), size * 2);
      }
    }
    // GitHub Pages serves 404.html at the requested (possibly deeply nested) URL.
    if (relative === '404.html') {
      assert.equal(new URL(link.href, `https://example.test${base}olmayan/ic/sayfa/`).pathname, url.pathname, '404 sayfasının simgesi iç yolda bozuluyor');
    }
  }
}
const ico = commonIcons.find(url => url.endsWith('.ico'));
assert.deepEqual(await readFile(path.join(output, 'favicon.ico')), await readFile(path.join(output, ico.slice(base.length))));
assert.equal(await readFile(path.join(output, 'favicon.svg'), 'utf8'), source);
console.log(`${pages.length} HTML sayfası: ortak AE simgeleri, dosyalar, boyutlar ve iç sayfa yolları doğrulandı.`);
