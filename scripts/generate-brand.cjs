// Reproducible icon artwork: node scripts/generate-brand.cjs
const { PNG } = require('pngjs');
const fs = require('node:fs');
const path = require('node:path');
const folder = path.resolve(__dirname, '../assets');
fs.mkdirSync(folder, { recursive: true });
function icon(size) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x / size - .5) * 1.1, dy = (y / size - .5) * 1.1;
    const xx = dx * .866 + dy * .5, yy = -dx * .5 + dy * .866;
    const radius = Math.sqrt(xx * xx + yy * yy / 1.55);
    const mark = radius > .19 && radius < .29 && !(xx > .08 && yy < -.08);
    const offset = (y * size + x) * 4;
    png.data[offset] = mark ? 255 : 10; png.data[offset + 1] = mark ? 107 : 10;
    png.data[offset + 2] = mark ? 74 : 15; png.data[offset + 3] = 255;
  }
  return PNG.sync.write(png);
}
fs.writeFileSync(path.join(folder, 'icon.png'), icon(1024));
fs.writeFileSync(path.join(folder, 'favicon.png'), icon(64));
