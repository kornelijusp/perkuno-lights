// Gzips the single-file build for the WLED filesystem and reports the size budget.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const html = readFileSync('dist/index.html');
if (!html.includes('name="led-valdymas"')) throw new Error('marker meta missing in dist/index.html');
const gz = gzipSync(html, { level: 9 });
writeFileSync('dist/index.htm.gz', gz);
copyFileSync('dist/index.html', 'dist/index.htm');
const sha = createHash('sha256').update(gz).digest('hex');
const BUDGET = 80 * 1024; // WLED ESP32 4 MB build has a 1 MB filesystem shared with presets/config
console.log(`index.html ${html.length} B → index.htm.gz ${gz.length} B (budget ${BUDGET} B) sha256 ${sha}`);
if (gz.length > BUDGET) {
  console.error('gzip size over budget');
  process.exit(1);
}
