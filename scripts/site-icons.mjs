import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

// Keep every browser icon tied to the same artwork as the masthead.
export function createSiteIcons(source) {
  const sizes = [16, 32, 48];
  const render = size => new Resvg(source, {
    fitTo: { mode: 'width', value: size },
    font: { loadSystemFonts: false }
  }).render();
  const images = sizes.map(size => ({ size, image: render(size) }));
  const touch = render(180).asPng();
  const favicon = encodeIco(images);
  const version = createHash('sha256').update(source).update(favicon).update(touch).digest('hex').slice(0, 12);
  const prefix = `assets/ae-${version}`;
  const logoAsset = `${prefix}.svg`;
  const icoAsset = `${prefix}.ico`;
  const touchAsset = `${prefix}-apple-touch.png`;
  const maskAsset = `${prefix}-pinned.svg`;
  const mask = source.toString('utf8')
    .replace('viewBox="0 0 32 32"', 'viewBox="0 0 16 16"')
    .replace('<path ', '<path transform="scale(.5)" ')
    .replace(/fill="#[\da-f]{6}"/gi, 'fill="#000000"');
  const assets = new Map([
    [logoAsset, source], [icoAsset, favicon], [touchAsset, touch], [maskAsset, mask],
    ['favicon.ico', favicon], ['favicon.svg', source],
    ['apple-touch-icon.png', touch], ['apple-touch-icon-precomposed.png', touch],
    ['safari-pinned-tab.svg', mask],
    // Keep the conventional fallback URLs consistent with the explicit links.
    ['assets/favicon.svg', source], ['assets/ai-ethics-mark.svg', source]
  ]);
  for (const { size, image } of images) assets.set(`${prefix}-${size}.png`, image.asPng());

  return {
    logoAsset,
    async write(output) {
      await Promise.all([...assets].map(([name, data]) => writeFile(path.join(output, name), data)));
    },
    links(base) {
      return [
        `<link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48" href="${base}${icoAsset}">`,
        ...sizes.map(size => `<link rel="icon" type="image/png" sizes="${size}x${size}" href="${base}${prefix}-${size}.png">`),
        `<link rel="icon" type="image/svg+xml" sizes="any" href="${base}${logoAsset}">`,
        `<link rel="apple-touch-icon" sizes="180x180" href="${base}${touchAsset}">`,
        `<link rel="mask-icon" href="${base}${maskAsset}" color="#bc7955">`
      ].join('\n  ');
    }
  };
}

function encodeIco(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const frames = [];
  let offset = header.length;
  images.forEach(({ size, image }, index) => {
    const maskStride = Math.ceil(size / 32) * 4;
    const pixelBytes = size * size * 4;
    const frame = Buffer.alloc(40 + pixelBytes + maskStride * size);
    frame.writeUInt32LE(40, 0);
    frame.writeInt32LE(size, 4);
    frame.writeInt32LE(size * 2, 8);
    frame.writeUInt16LE(1, 12);
    frame.writeUInt16LE(32, 14);
    frame.writeUInt32LE(pixelBytes + maskStride * size, 20);
    const pixels = image.pixels;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const from = (y * size + x) * 4;
        const to = 40 + ((size - 1 - y) * size + x) * 4;
        const alpha = pixels[from + 3];
        // resvg exposes premultiplied pixels; ICO stores straight BGRA.
        const channel = value => alpha ? Math.min(255, Math.round(value * 255 / alpha)) : 0;
        frame[to] = channel(pixels[from + 2]);
        frame[to + 1] = channel(pixels[from + 1]);
        frame[to + 2] = channel(pixels[from]);
        frame[to + 3] = alpha;
        if (alpha === 0) {
          frame[40 + pixelBytes + (size - 1 - y) * maskStride + (x >> 3)] |= 0x80 >> (x % 8);
        }
      }
    }
    const entry = 6 + index * 16;
    header[entry] = size;
    header[entry + 1] = size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frame.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    frames.push(frame);
    offset += frame.length;
  });
  return Buffer.concat([header, ...frames]);
}
