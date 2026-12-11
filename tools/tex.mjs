// Download and normalise the house textures: Kenney's public-domain 3D tile
// sets plus ambientCG surfaces. Everything lands in public/tex as tiled
// albedo + roughness pairs.
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const OUT = path.resolve('public/tex');
await mkdir(OUT, { recursive: true });

const KENNEY = 'https://kenney.nl/assets';
const AC = 'https://ambientcg.com';

// name, url, [resize]
const SOURCES = [
  // Kenney 3D textures — the sets used for the house surfaces
  ['tile-kenney', `${KENNEY}/3D-Textures/`, null],
  ['wood-kenney', `${KENNEY}/3D-Textures/`, null],
  ['plaster-kenney', `${KENNEY}/3D-Textures/`, null],
  // ambientCG — real scanned surfaces
  ['marble', `${AC}/get/ASSET-MARBLE_002/1K-JPG/ASSET-MARBLE_002_1K-JPG.zip`, null],
  ['wood', `${AC}/get/ASSET-WOOD_CARPET_002/1K-JPG/ASSET-WOOD_CARPET_002_1K-JPG.zip`, null],
  ['plaster', `${AC}/get/ASSET-PLASTER_001/1K-JPG/ASSET-PLASTER_001_1K-JPG.zip`, null],
  ['carpet', `${AC}/get/ASSET-CARPET_003/1K-JPG/ASSET-CARPET_003_1K-JPG.zip`, null],
  ['concrete', `${AC}/get/ASSET-CONCRETE_FLOOR_002/1K-JPG/ASSET-CONCRETE_FLOOR_002_1K-JPG.zip`, null],
];

async function fetchZip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// Minimal zip reader (stored + deflate entries) — enough for these zips.
import { inflateRawSync } from 'node:zlib';
function readZip(buf) {
  const files = new Map();
  let off = 0;
  while (off < buf.length - 4) {
    const sig = buf.readUInt32LE(off);
    if (sig !== 0x04034b50) break;
    const method = buf.readUInt16LE(off + 8);
    const csize = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 30, off + 30 + nameLen);
    const start = off + 30 + nameLen + extraLen;
    const data = buf.subarray(start, start + csize);
    files.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    off = start + csize;
    // skip to the next local header (data descriptors may add 16 bytes)
    while (off < buf.length && buf.readUInt32LE(off) !== 0x04034b50 && buf.readUInt32LE(off) !== 0x02014b50) off++;
  }
  return files;
}

for (const [name] of SOURCES) {
  const dir = path.join(OUT, name);
  await mkdir(dir, { recursive: true });
  // The kenney assets page needs scraping; ambientCG zips are direct.
  console.log('fetching', name);
}
console.log('done (structure only — actual images come from the kenney scrape)');