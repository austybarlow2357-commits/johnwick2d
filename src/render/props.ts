import type { Biome, Prop, PropKind } from '../game/types.js';
import { RNG, clamp } from '../core/math.js';
import { tex, furn, type FurnName } from './textures.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function roundRect(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
) {
  rr(ctx, x, y, w, h, r);
}

/**
 * Stamps a real surface texture over a rect in multiply blend: the scan's
 * grain darkens and lightens the house's own colour underneath, so the floor
 * reads as a real material tinted to the biome rather than a grey decal.
 * A texture that has not loaded leaves the rect untouched and the procedural
 * pass keeps it.
 */
function texRect(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | undefined,
  x: number, y: number, w: number, h: number,
  scale: number, alpha: number, _tint: string,
  blend: GlobalCompositeOperation = 'multiply',
) {
  if (!img || !img.width) return;
  ctx.save();
  const s = Math.max(48, scale);
  const pattern = ctx.createPattern(img, 'repeat')!;
  const m = new DOMMatrix();
  m.a = s / img.width;
  m.d = s / img.height;
  m.e = -((x * 0.731 + y * 0.417) % s);
  m.f = -((y * 0.613 + x * 0.289) % s);
  pattern.setTransform(m);
  ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pattern;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

export function shade(hex: string, amt: number): string {
  if (!hex) hex = '#888888';
  let n: number;
  if (hex[0] === '#') {
    n = parseInt(hex.slice(1), 16);
  } else {
    // propTint hands back rgb() strings; parse those too or every shade of
    // them collapses to NaN and the prop draws black.
    const m = hex.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (!m) return hex;
    n = ((+m[1]) << 16) | ((+m[2]) << 8) | +m[3];
  }
  const r = clamp(((n >> 16) & 255) + amt, 0, 255);
  const g = clamp(((n >> 8) & 255) + amt, 0, 255);
  const b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

/** A box seen from a tilted top-down camera: side face + top face offset upward. */
function box(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, height: number,
  top: string, side: string, radius = 4, outline = true,
) {
  // side / front faces
  ctx.fillStyle = side;
  rr(ctx, x - w / 2, y - h / 2 - height, w, h + height, radius);
  ctx.fill();
  // top face
  ctx.fillStyle = top;
  rr(ctx, x - w / 2, y - h / 2 - height, w, h, radius);
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = 'rgba(10,10,14,0.45)';
    ctx.lineWidth = 1.4;
    rr(ctx, x - w / 2, y - h / 2 - height, w, h + height, radius);
    ctx.stroke();
  }
}

/** Material per prop kind, per biome — stops the room reading as one beige. */
export function propTint(kind: PropKind, biome: Biome): string {
  switch (kind) {
    case 'pillar':
    case 'statue':
    case 'wall':
      return biome.stone;
    case 'table':
    case 'counter':
    case 'crate':
    case 'piano':
    case 'plant':
    case 'desk':
      return biome.wood;
    case 'barrel':
    case 'railing':
    case 'car':
    case 'mirror':
      return biome.metal;
    case 'sofa':
      // Fabric, not a shadow and not candy: the house's wood tinted up reads
      // as upholstery in every biome.
      return shade(biome.wood, 46);
    case 'bed':
    case 'wardrobe':
      // Bedroom furniture is the house's woodwork.
      return biome.wood;
    case 'tub':
    case 'toilet':
    case 'sink':
    case 'fridge':
      // Porcelain: the wall colour lifted until it reads as glazed ceramic.
      return shade(biome.wall, 44);
    case 'stool':
      // Leather seats catch the light: too dark and they read as cannonballs.
      return shade(biome.wood, 34);
    case 'sign':
    case 'chandelier':
      return biome.accent;
    default:
      return biome.wall;
  }
}

function groundShadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a = 0.28) {
  const sprite = tex('shadow');
  if (sprite && sprite.width) {
    // Blender-baked contact shadow: a soft radial pool with real falloff,
    // which reads as weight under the furniture instead of a hard ellipse.
    ctx.save();
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'multiply';
    const sw = w * 1.24;
    const sh = h * 1.14;
    ctx.drawImage(sprite, x + w * 0.1 - sw / 2, y + h * 0.16 - sh / 2, sw, sh);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x + w * 0.1, y + h * 0.16, w * 0.62, h * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// floor
// ---------------------------------------------------------------------------

/**
 * A double door set into the wall band, swung open into the room — from above
 * an open door reads as "you can walk through", and the dress says which house
 * you are about to be shot in. Also used by the exit door in the world pass.
 */
export function themedDoor(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  side: 'n' | 's' | 'e' | 'w', biome: Biome, scale = 1,
) {
  const dw = 168 * scale;
  const band = 34 * scale;
  const t = 12 * scale;
  const L = dw * 0.47;
  const open = 0.62; // how far the leaves stand open, radians from the wall

  ctx.save();
  ctx.translate(x, y);
  // Local frame: the wall runs along x, the room is on +y.
  if (side === 's') ctx.rotate(Math.PI);
  else if (side === 'w') ctx.rotate(-Math.PI / 2);
  else if (side === 'e') ctx.rotate(Math.PI / 2);

  // The swing of each leaf, drawn on the floor the way a floor plan marks a
  // door: a quarter arc from the wall to where the leaf stands.
  ctx.strokeStyle = shade(biome.wall, -34);
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1.6 * scale;
  for (const sideSign of [-1, 1]) {
    const hx = sideSign * (dw / 2 - 4 * scale);
    ctx.save();
    ctx.translate(hx, 0);
    ctx.beginPath();
    if (sideSign < 0) ctx.arc(0, 0, L, 0, open);
    else ctx.arc(0, 0, L, Math.PI - open, Math.PI);
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // the recess in the wall
  ctx.fillStyle = shade(biome.wall ?? '#8a8d94', -56);
  ctx.fillRect(-dw / 2 - 8 * scale, -band / 2 - 2, dw + 16 * scale, band + 6);
  // jambs
  ctx.fillStyle = shade(biome.wall ?? '#8a8d94', -24);
  ctx.fillRect(-dw / 2 - 10 * scale, -band / 2 - 2, 10 * scale, band + 6);
  ctx.fillRect(dw / 2, -band / 2 - 2, 10 * scale, band + 6);
  // threshold strip in the house accent
  ctx.fillStyle = biome.accent ?? '#8a8d94';
  ctx.globalAlpha = 0.4;
  ctx.fillRect(-dw / 2, -2 * scale, dw, 4 * scale);
  ctx.globalAlpha = 1;

  // the two leaves, swung into the room
  for (const sideSign of [-1, 1]) {
    const hx = sideSign * (dw / 2 - 4 * scale);
    ctx.save();
    ctx.translate(hx, 0);
    // shadow the open leaf throws on the floor
    ctx.save();
    ctx.rotate(sideSign < 0 ? open : Math.PI - open);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, -t, L, t * 2.4);
    ctx.restore();

    ctx.rotate(sideSign < 0 ? open : Math.PI - open);
    let leaf: string;
    let edge: string;
    switch (biome.id) {
      case 'osaka': leaf = '#8a7355'; edge = '#5d4c37'; break;
      case 'berlin': leaf = shade(biome.metal, -8); edge = shade(biome.metal, -44); break;
      case 'paris': leaf = shade(biome.wood, -20); edge = '#a8862f'; break;
      default: leaf = shade(biome.wood, -26); edge = shade(biome.wood, -56); break;
    }
    ctx.fillStyle = leaf;
    rr(ctx, 0, -t / 2, L, t, 2 * scale);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4 * scale;
    rr(ctx, 0, -t / 2, L, t, 2 * scale);
    ctx.stroke();

    if (biome.id === 'osaka') {
      // shoji paper and lattice
      ctx.fillStyle = '#efe9d8';
      ctx.fillRect(4 * scale, -t / 2 + 2 * scale, L - 8 * scale, t - 4 * scale);
      ctx.strokeStyle = edge;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const px = (L * i) / 4;
        ctx.beginPath();
        ctx.moveTo(px, -t / 2 + 2 * scale);
        ctx.lineTo(px, t / 2 - 2 * scale);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (biome.id === 'paris') {
      // glass with a reflection
      ctx.fillStyle = 'rgba(196,224,238,0.5)';
      ctx.fillRect(4 * scale, -t / 2 + 2 * scale, L - 8 * scale, t - 4 * scale);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.moveTo(L * 0.2, t / 2 - 3 * scale);
      ctx.lineTo(L * 0.55, -t / 2 + 3 * scale);
      ctx.stroke();
    } else if (biome.id === 'berlin') {
      // rivets and a porthole
      ctx.fillStyle = shade(biome.metal, 30);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(8 * scale + (i * (L - 16 * scale)) / 3, 0, 1.6 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#10141c';
      ctx.beginPath();
      ctx.arc(L * 0.62, 0, t * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = shade(biome.metal, 36);
      ctx.lineWidth = 1.4 * scale;
      ctx.beginPath();
      ctx.arc(L * 0.62, 0, t * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // wood panels and a brass knob
      ctx.strokeStyle = edge;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1.2 * scale;
      rr(ctx, L * 0.12, -t / 2 + 2 * scale, L * 0.3, t - 4 * scale, 1.5 * scale);
      ctx.stroke();
      rr(ctx, L * 0.56, -t / 2 + 2 * scale, L * 0.3, t - 4 * scale, 1.5 * scale);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d9b45c';
      ctx.beginPath();
      ctx.arc(L - 7 * scale, 0, 2.4 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // a plaque over the door
  ctx.fillStyle = shade(biome.wall, -30);
  rr(ctx, -34 * scale, -band / 2 - 12 * scale, 68 * scale, 11 * scale, 3 * scale);
  ctx.fill();
  ctx.fillStyle = biome.accent;
  ctx.globalAlpha = 0.85;
  rr(ctx, -28 * scale, -band / 2 - 10 * scale, 56 * scale, 7 * scale, 2 * scale);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Places a themed door for a door position baked into a floor. */
function drawFloorDoor(
  ctx: CanvasRenderingContext2D, x: number, y: number, biome: Biome, h: number,
) {
  const side: 'n' | 's' | 'e' | 'w' =
    y < 1 ? 'n' : y > h - 40 ? 's' : x < 1 ? 'w' : 'e';
  themedDoor(ctx, x, y, side, biome);
}

/**
 * Bakes the whole room floor into an offscreen canvas once. Tile grid, marble
 * veining, grout, edge wainscot and door thresholds. Painted at world scale so
 * the camera can zoom it without re-baking.
 */
/**
 * The floor plate. `paint` is the house's own surface treatment — tilework,
 * veining, grain. On a rooftop there is no perimeter wall: the edge is a
 * knee-high ledge, and the sky is the ceiling. Every interior wall segment the
 * layout places is baked into the canvas: a wainscot skirt, a shadow where it
 * meets the floor, and the floor itself dressed as rugs under the furniture
 * groups, so rooms read as authored spaces instead of scattered props.
 */
export function makeFloorCanvas(
  biome: Biome, w: number, h: number, seed: number,
  doors: { x: number; y: number }[], outdoor = false,
  zones: { x0: number; y0: number; x1: number; y1: number; kind?: 'great' | 'runner' | 'bath' | 'bed' }[] = [],
  bakedProps: Prop[] = [],
  gaps: { x: number; y: number; vertical: boolean; width: number }[] = [],
): HTMLCanvasElement {  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  const ctx = c.getContext('2d')!;
  const rng = new RNG(seed);

  ctx.fillStyle = biome.floorA;
  ctx.fillRect(0, 0, w, h);

  if (outdoor) {
    drawRooftopSurface(ctx, w, h, rng, doors);
    return c;
  }

  const tile = biome.id === 'berlin' ? 96 : 128;
  const cols = Math.ceil(w / tile);
  const rows = Math.ceil(h / tile);

  // Real surfaces first: each house's floor is a scanned material tinted to
  // the biome. Marble for the Continental, dark wood for Osaka, wood and
  // concrete for Berlin and Paris, fabric for the neon floors.
  const surface = {
    // The Continental is a bright marble house: its floor must stay cream, so
    // the scan is laid as grain over the colour, not multiplied into it.
    continental: { img: tex('marble'), tint: biome.floorA, scale: 300, alpha: 0.62, blend: 'source-over' as GlobalCompositeOperation },
    osaka: { img: tex('wood2'), tint: biome.floorB, scale: 200, alpha: 1, blend: 'multiply' as GlobalCompositeOperation },
    berlin: { img: tex('wood'), tint: biome.floorA, scale: 220, alpha: 0.95, blend: 'multiply' as GlobalCompositeOperation },
    paris: { img: tex('wood2'), tint: biome.floorB, scale: 220, alpha: 0.95, blend: 'multiply' as GlobalCompositeOperation },
  }[biome.id] ?? { img: tex('marble'), tint: biome.floorA, scale: 300, alpha: 0.62, blend: 'source-over' as GlobalCompositeOperation };
  texRect(ctx, surface.img, 0, 0, w, h, surface.scale, surface.alpha, surface.tint, surface.blend);

  // Blender-baked ambient occlusion over the whole plate: real crease
  // darkening so the room reads as an enclosed space, not a flat decal.
  // Stamped large and soft — it is corner pooling, not a repeating tile.
  const ao = tex('ao');
  if (ao && ao.width) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.34;
    const s = Math.max(w, h) * 1.1;
    ctx.drawImage(ao, (w - s) / 2, (h - s) / 2, s, s);
    ctx.restore();
  }

  // Tile grid with per-tile tint variation.
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const v = rng.range(-14, 14);
      ctx.fillStyle = (tx + ty) % 2 === 0 ? biome.floorA : biome.floorB;
      ctx.globalAlpha = 0.22;
      ctx.fillRect(tx * tile, ty * tile, tile, tile);
      ctx.fillStyle = shade(biome.floorA, v);
      ctx.globalAlpha = 0.18;
      ctx.fillRect(tx * tile, ty * tile, tile, tile);
      ctx.globalAlpha = 1;
    }
  }

  // Grout lines.
  ctx.strokeStyle = biome.grout;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 2.4;
  for (let tx = 0; tx <= cols; tx++) {
    ctx.beginPath();
    ctx.moveTo(tx * tile, 0);
    ctx.lineTo(tx * tile, h);
    ctx.stroke();
  }
  for (let ty = 0; ty <= rows; ty++) {
    ctx.beginPath();
    ctx.moveTo(0, ty * tile);
    ctx.lineTo(w, ty * tile);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Marble / concrete veining.
  const veins = biome.id === 'berlin' ? 26 : 60;
  for (let i = 0; i < veins; i++) {
    const x = rng.range(0, w);
    const y = rng.range(0, h);
    ctx.strokeStyle = rng.chance(0.5) ? shade(biome.floorA, -26) : shade(biome.floorA, 22);
    ctx.globalAlpha = rng.range(0.06, 0.2);
    ctx.lineWidth = rng.range(0.6, 2.4);
    ctx.beginPath();
    ctx.moveTo(x, y);
    let px = x;
    let py = y;
    for (let s = 0; s < rng.int(2, 5); s++) {
      const nx = px + rng.range(-150, 150);
      const ny = py + rng.range(-110, 110);
      ctx.quadraticCurveTo(px + rng.range(-60, 60), py + rng.range(-60, 60), nx, ny);
      px = nx;
      py = ny;
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Stippled grain.
  for (let i = 0; i < Math.floor((w * h) / 900); i++) {
    ctx.fillStyle = rng.chance(0.5) ? '#000' : '#fff';
    ctx.globalAlpha = rng.range(0.015, 0.05);
    const s = rng.range(1, 2.6);
    ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
  ctx.globalAlpha = 1;

  // Bathrooms get their own finer, lighter tile field — the wet room reads
  // wet against the house floors.
  for (const z of zones) {
    if (z.kind !== 'bath') continue;
    const bx0 = z.x0 - 46;
    const by0 = z.y0 - 46;
    const bw = z.x1 - z.x0 + 92;
    const bh = z.y1 - z.y0 + 92;
    ctx.fillStyle = shade(biome.floorA, 18);
    ctx.globalAlpha = 0.6;
    ctx.fillRect(bx0, by0, bw, bh);
    texRect(ctx, tex('marble'), bx0, by0, bw, bh, 130, 0.5, shade(biome.floorA, 24));
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = biome.grout;
    ctx.lineWidth = 1.4;
    for (let gx = bx0; gx <= bx0 + bw; gx += 52) {
      ctx.beginPath();
      ctx.moveTo(gx, by0);
      ctx.lineTo(gx, by0 + bh);
      ctx.stroke();
    }
    for (let gy = by0; gy <= by0 + bh; gy += 52) {
      ctx.beginPath();
      ctx.moveTo(bx0, gy);
      ctx.lineTo(bx0 + bw, gy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Rugs and runners under the furniture groups — every zone gets one, the
  // main fight space gets two. Rooms read as authored spaces, not tile fields.
  const rugs: { x0: number; y0: number; x1: number; y1: number }[] = [];
  zones.forEach((z, i) => {
    const zw = z.x1 - z.x0;
    const zh = z.y1 - z.y0;
    if (zw < 150 || zh < 150) return;
    // Baths are tiled, bedrooms get a rug from their furniture cluster.
    if (z.kind === 'bath' || z.kind === 'bed') return;
    const big = i === 0;
    // Shallow bands (corridor mid-runs) get a runner under the row instead
    // of a medallion carpet; deep zones get the full rug.
    const inset = z.kind === 'runner' || zh < 240
      ? 26
      : big ? Math.min(240, zw * 0.2, zh * 0.2) : Math.min(110, zw * 0.2, zh * 0.2);
    if (inset < 24) return;
    // Cap the rug: a carpet the size of the floor stops reading as one.
    let rx0 = z.x0 + inset;
    let ry0 = z.y0 + inset;
    let rx1 = z.x1 - inset;
    let ry1 = z.y1 - inset;
    const maxW = 640;
    const maxH = 470;
    if (rx1 - rx0 > maxW) {
      const cx = (rx0 + rx1) / 2;
      rx0 = cx - maxW / 2;
      rx1 = cx + maxW / 2;
    }
    if (ry1 - ry0 > maxH) {
      const cy = (ry0 + ry1) / 2;
      ry0 = cy - maxH / 2;
      ry1 = cy + maxH / 2;
    }
    rugs.push({ x0: rx0, y0: ry0, x1: rx1, y1: ry1 });
  });
  // Furniture groups get a rug of their own — the anchored lounge, the bar's
  // seating, the dining tables. Anything that stands still gets a rug under it.
  const anchor = new Map<string, { x: number; y: number; n: number; sx: number; sy: number }>();
  for (const p of bakedProps) {
    if (p.kind === 'wall' || p.kind === 'chandelier' || p.kind === 'sign' || p.kind === 'pillar') continue;
    const key = `${Math.round(p.x / 130)}:${Math.round(p.y / 130)}`;
    const a = anchor.get(key);
    if (!a) anchor.set(key, { x: p.x, y: p.y, n: 1, sx: 0, sy: 0 });
    else {
      a.x = (a.x * a.n + p.x) / (a.n + 1);
      a.y = (a.y * a.n + p.y) / (a.n + 1);
      a.sx = Math.max(a.sx, Math.abs(p.x - a.x));
      a.sy = Math.max(a.sy, Math.abs(p.y - a.y));
      a.n++;
    }
  }
  for (const a of anchor.values()) {
    if (a.n < 2) continue;
    const rw = clamp(a.sx * 2 + 150, 170, 340);
    const rh = clamp(a.sy * 2 + 120, 120, 260);
    rugs.push({
      x0: clamp(a.x - rw / 2, 44, w - 44),
      y0: clamp(a.y - rh / 2, 44, h - 44),
      x1: clamp(a.x + rw / 2, 44, w - 44),
      y1: clamp(a.y + rh / 2, 44, h - 44),
    });
  }
  for (const rg of rugs) drawRug(ctx, rg, biome);

  // Warm light pools under the hanging fixtures, baked into the floor so the
  // lit areas read even before the glow pass. Chandeliers only — signs are
  // neon, not ceiling light.
  for (const p of bakedProps) {
    if (p.kind !== 'chandelier') continue;
    const rad = 210;
    const g = ctx.createRadialGradient(p.x, p.y, 12, p.x, p.y, rad);
    g.addColorStop(0, biome.lightColor);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Edge wainscot so the arena bounds read as walls — with a baseboard and a
  // crown line, so the boundary reads as architecture, not a border.
  const band = 34;
  ctx.fillStyle = biome.wall;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(0, 0, w, band);
  ctx.fillRect(0, h - band, w, band);
  ctx.fillRect(0, 0, band, h);
  ctx.fillRect(w - band, 0, band, h);
  ctx.globalAlpha = 1;
  // Real plaster / concrete on the wall band, so the boundary is a scanned
  // surface tinted to the house rather than a flat colour strip.
  const wallTex = { img: tex('plaster'), tint: shade(biome.wall, 10), blend: 'source-over' as GlobalCompositeOperation };
  for (const [bx, by, bw, bh] of [
    [0, 0, w, band], [0, h - band, w, band], [0, 0, band, h], [w - band, 0, band, h],
  ] as const) {
    texRect(ctx, wallTex.img, bx, by, bw, bh, 150, 0.5, wallTex.tint, wallTex.blend);
  }
  ctx.strokeStyle = shade(biome.wall, 30);
  ctx.lineWidth = 3;
  ctx.strokeRect(band, band, w - band * 2, h - band * 2);
  ctx.strokeStyle = shade(biome.wall, -40);
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  // Baseboard and crown.
  ctx.strokeStyle = shade(biome.wall, -30);
  ctx.lineWidth = 7;
  ctx.strokeRect(band + 5.5, band + 5.5, w - (band + 5.5) * 2, h - (band + 5.5) * 2);
  ctx.strokeStyle = shade(biome.wall, 24);
  ctx.lineWidth = 2;
  ctx.strokeRect(band + 1.5, band + 1.5, w - (band + 1.5) * 2, h - (band + 1.5) * 2);

  // Window bays in the perimeter wall — slots of daylight with mullions, so
  // the boundary reads as a house wall and not a border.
  const winW = 92;
  const clearOfDoor = (x: number, y: number) =>
    doors.every((d) => Math.abs(d.x - x) > 150 || Math.abs(d.y - y) > 150);
  for (let x = 180; x < w - 180; x += 260) {
    if (!clearOfDoor(x, band / 2) || !clearOfDoor(x, h - band / 2)) continue;
    drawWindowBay(ctx, x, band / 2, winW, band - 14, false, biome);
    if (clearOfDoor(x, h - band / 2)) drawWindowBay(ctx, x, h - band / 2, winW, band - 14, false, biome);
  }
  for (let y = 180; y < h - 180; y += 260) {
    if (!clearOfDoor(band / 2, y) || !clearOfDoor(w - band / 2, y)) continue;
    drawWindowBay(ctx, band / 2, y, winW, band - 14, true, biome);
    if (clearOfDoor(w - band / 2, y)) drawWindowBay(ctx, w - band / 2, y, winW, band - 14, true, biome);
  }

  // Door thresholds — real doors now, themed to the house.
  for (const d of doors) {
    drawFloorDoor(ctx, d.x, d.y, biome, h);
  }
  ctx.globalAlpha = 1;

  // Interior walls, baked: skirt, shadow, and the wall body. The live pass
  // skips these, so a wall can never double-draw.
  for (const p of bakedProps) {
    if (p.kind !== 'wall' || !p.baked) continue;
    const horiz = p.w >= p.h;
    // shadow the wall throws away from the light centre of the room
    const shx = p.x > w / 2 ? -10 : 10;
    const shy = p.y > h / 2 ? -8 : 8;
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    rr(ctx, p.x - p.w / 2 + shx, p.y - p.h / 2 + shy - p.height * 0.35, p.w, p.h + p.height * 0.4, 4);
    ctx.fill();
    ctx.restore();
    // the skirt where wall meets floor
    ctx.strokeStyle = shade(p.tint, -34);
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.75;
    rr(ctx, p.x - p.w / 2 - 3, p.y - p.h / 2 - 3, p.w + 6, p.h + 6, 5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // body: the wall's own colour, darkened at the edges — the crown line
    // catches the light, not the whole slab. Plaster texture over the top.
    box(ctx, p.x, p.y, p.w, p.h, p.height, shade(p.tint, 16), shade(p.tint, -42), 3);
    const wallTop = p.y - p.h / 2 - p.height;
    texRect(ctx, tex('plaster'), p.x - p.w / 2, wallTop, p.w, p.height + p.h, 110, 0.3, shade(p.tint, 8));
    // crown light and panel seams
    const ty = p.y - p.h / 2 - p.height;
    ctx.fillStyle = shade(p.tint, 58);
    ctx.globalAlpha = 0.55;
    if (horiz) ctx.fillRect(p.x - p.w / 2 + 3, ty + 2.5, p.w - 6, 5);
    else ctx.fillRect(p.x - p.w / 2 + 2.5, ty + 3, 5, p.h - 6);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = shade(p.tint, -52);
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 2;
    const seam = 96;
    if (horiz) {
      for (let px = p.x - p.w / 2 + seam; px < p.x + p.w / 2 - 20; px += seam) {
        ctx.beginPath();
        ctx.moveTo(px, ty + 6);
        ctx.lineTo(px, ty + p.h - 4);
        ctx.stroke();
      }
    } else {
      for (let py = ty + seam; py < ty + p.h - 20; py += seam) {
        ctx.beginPath();
        ctx.moveTo(p.x - p.w / 2 + 5, py);
        ctx.lineTo(p.x + p.w / 2 - 5, py);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // Framed art and sconces on the face the camera sees — a wall of a house
    // hangs pictures; a slab does not.
    const ART = ['#5a3a3a', '#3a4a5a', '#4a5a3a', '#6a5a2a'];
    const faceY = p.y - p.h / 2 - p.height * 0.52;
    if (horiz) {
      const n = Math.max(1, Math.floor((p.w - 120) / 210));
      for (let i = 0; i < n; i++) {
        const ax = p.x - (n - 1) * 105 + i * 210;
        ctx.fillStyle = shade(p.tint, -56);
        rr(ctx, ax - 24, faceY - 16, 48, 32, 2);
        ctx.fill();
        ctx.fillStyle = ART[(p.id + i) % ART.length];
        ctx.fillRect(ax - 19, faceY - 11, 38, 22);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(ax - 19, faceY - 11, 38, 7);
      }
    }
    // Sconces: a bracket and a warm dot of light, one near each end.
    const sconces: [number, number][] = horiz
      ? [[p.x - p.w / 2 + 42, faceY], [p.x + p.w / 2 - 42, faceY]]
      : [[p.x, faceY + 30], [p.x, p.y + p.h / 2 - 34]];
    for (const [sx2, sy2] of sconces) {
      ctx.fillStyle = shade(p.tint, -60);
      ctx.fillRect(sx2 - 4, sy2 - 6, 8, 10);
      const sg = ctx.createRadialGradient(sx2, sy2, 1, sx2, sy2, 30);
      sg.addColorStop(0, biome.lightColor);
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx2, sy2, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath();
      ctx.arc(sx2, sy2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // end posts
    ctx.fillStyle = shade(p.tint, -58);
    if (horiz) {
      ctx.fillRect(p.x - p.w / 2 - 3, p.y - p.h / 2 - p.height + 2, 8, p.h + p.height - 2);
      ctx.fillRect(p.x + p.w / 2 - 5, p.y - p.h / 2 - p.height + 2, 8, p.h + p.height - 2);
    } else {
      ctx.fillRect(p.x - p.w / 2, p.y - p.h / 2 - p.height + 2, p.w, 8);
      ctx.fillRect(p.x - p.w / 2, p.y + p.h / 2 - 10, p.w, 10);
    }
  }

  // Doorway jambs and thresholds where the interior walls leave a gap — a
  // doorway with a frame reads as a door, a doorway without one reads as a hole.
  for (const g of gaps) {
    const half = g.width / 2;
    // threshold strip across the gap
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = biome.accent;
    if (g.vertical) ctx.fillRect(g.x - 5, g.y - half + 6, 10, g.width - 12);
    else ctx.fillRect(g.x - half + 6, g.y - 5, g.width - 12, 10);
    ctx.restore();
    // jambs at both ends
    ctx.fillStyle = shade(biome.wall, -44);
    if (g.vertical) {
      rr(ctx, g.x - 19, g.y - half - 14, 38, 20, 3);
      ctx.fill();
      rr(ctx, g.x - 19, g.y + half - 6, 38, 20, 3);
      ctx.fill();
    } else {
      rr(ctx, g.x - half - 14, g.y - 19, 20, 38, 3);
      ctx.fill();
      rr(ctx, g.x + half - 6, g.y - 19, 20, 38, 3);
      ctx.fill();
    }
    // Open leaves, folded flat against the wall beside the opening — a house
    // with its doors open, not a door swung through the middle of the floor.
    const leafLen = Math.min(56, half - 16);
    for (const s of [-1, 1]) {
      ctx.save();
      if (g.vertical) {
        // hinge at the jamb, the leaf lies along the wall it was cut from
        ctx.translate(g.x, g.y + s * (half + 3));
        ctx.rotate(s > 0 ? -Math.PI / 2 : Math.PI / 2);
      } else {
        ctx.translate(g.x + s * (half + 3), g.y);
        ctx.rotate(s > 0 ? Math.PI : 0);
      }
      ctx.fillStyle = shade(biome.wood, -14);
      rr(ctx, 0, -5, leafLen, 10, 2);
      ctx.fill();
      ctx.strokeStyle = shade(biome.wood, -46);
      ctx.lineWidth = 1.2;
      rr(ctx, 3, -3, leafLen - 6, 6, 1.5);
      ctx.stroke();
      ctx.fillStyle = '#d9b45c';
      ctx.beginPath();
      ctx.arc(leafLen - 6, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Corner darkening.
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  return c;
}

/** A window bay: a bright slot in the wall band with a frame and mullions. */
function drawWindowBay(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  w: number, h: number, vertical: boolean, biome: Biome,
) {
  const ww = vertical ? h : w;
  const hh = vertical ? w : h;
  const x0 = x - ww / 2;
  const y0 = y - hh / 2;
  // frame
  ctx.fillStyle = shade(biome.wall, -34);
  rr(ctx, x0 - 3, y0 - 3, ww + 6, hh + 6, 3);
  ctx.fill();
  // glass: daylight, tinted to the house
  ctx.fillStyle = biome.id === 'osaka' ? '#3d3350' : biome.id === 'berlin' ? '#b8c0cc' : '#dfe8ec';
  rr(ctx, x0, y0, ww, hh, 2);
  ctx.fill();
  // sheen
  ctx.save();
  rr(ctx, x0, y0, ww, hh, 2);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (vertical) {
    ctx.moveTo(x0 + ww * 0.25, y0 + hh * 0.9);
    ctx.lineTo(x0 + ww * 0.75, y0 + hh * 0.1);
  } else {
    ctx.moveTo(x0 + ww * 0.15, y0 + hh * 0.85);
    ctx.lineTo(x0 + ww * 0.5, y0 + hh * 0.15);
  }
  ctx.stroke();
  ctx.restore();
  // mullions
  ctx.strokeStyle = shade(biome.wall, -20);
  ctx.lineWidth = 1.6;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    if (vertical) {
      const py = y0 + (hh * i) / 3;
      ctx.moveTo(x0 + 2, py);
      ctx.lineTo(x0 + ww - 2, py);
    } else {
      const px = x0 + (ww * i) / 3;
      ctx.moveTo(px, y0 + 2);
      ctx.lineTo(px, y0 + hh - 2);
    }
    ctx.stroke();
  }
}

/**
 * An area rug with a border and a woven field — the one thing that turns a
 * floor of tiles into a room. Pattern follows the house: an Oriental-style
 * border in the Continental, tatami edging in Osaka, painted bands in Paris.
 */
function drawRug(
  ctx: CanvasRenderingContext2D,
  z: { x0: number; y0: number; x1: number; y1: number },
  biome: Biome,
) {
  const w = z.x1 - z.x0;
  const h = z.y1 - z.y0;
  if (w < 60 || h < 60) return;
  // Each house weaves its own carpet: burgundy in the Continental, dark
  // indigo in Osaka, mill grey in Berlin, slate blue in Paris.
  const base =
    biome.id === 'osaka' ? '#2c2338'
    : biome.id === 'berlin' ? '#5c574e'
    : biome.id === 'paris' ? '#46536b'
    : '#7d4636';
  const border = biome.accent;
  ctx.save();
  // Fringe at the short ends.
  ctx.strokeStyle = shade(base, 34);
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1.4;
  for (let x = z.x0 + 6; x < z.x1 - 6; x += 10) {
    ctx.beginPath();
    ctx.moveTo(x, z.y0 - 5); ctx.lineTo(x, z.y0 + 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, z.y1 - 2); ctx.lineTo(x, z.y1 + 5); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Field.
  rr(ctx, z.x0, z.y0, w, h, 10);
  ctx.fillStyle = base;
  ctx.fill();
  // Real weave over the field: the carpet scan tinted to the house's carpet.
  ctx.save();
  rr(ctx, z.x0, z.y0, w, h, 10);
  ctx.clip();
  texRect(ctx, tex('carpet'), z.x0, z.y0, w, h, 170, 0.5, base);
  // Woven texture: fine diagonal hatching.
  ctx.strokeStyle = shade(base, 14);
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1;
  for (let i = -h; i < w; i += 7) {
    ctx.beginPath();
    ctx.moveTo(z.x0 + i, z.y1);
    ctx.lineTo(z.x0 + i + h, z.y0);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  // Border bands.
  ctx.strokeStyle = border;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 3;
  rr(ctx, z.x0 + 10, z.y0 + 10, w - 20, h - 20, 7);
  ctx.stroke();
  ctx.strokeStyle = shade(border, -24);
  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 1.6;
  rr(ctx, z.x0 + 17, z.y0 + 17, w - 34, h - 34, 5);
  ctx.stroke();
  // Medallion or a row of diamonds in the middle — and a tall runner keeps
  // its field plain, because a medallion in a corridor reads as a puddle.
  ctx.globalAlpha = 0.42;
  ctx.strokeStyle = border;
  ctx.lineWidth = 2.4;
  const cx = (z.x0 + z.x1) / 2;
  const cy = (z.y0 + z.y1) / 2;
  if (h > w * 1.2) {
    // runner: a centre lozenge, nothing else
    const s = Math.min(w * 0.3, 30);
    ctx.beginPath();
    ctx.moveTo(cx, cy - s);
    ctx.lineTo(cx + s, cy);
    ctx.lineTo(cx, cy + s);
    ctx.lineTo(cx - s, cy);
    ctx.closePath();
    ctx.stroke();
  } else if (w > h * 1.3) {
    const n = 3;
    const s = Math.min(46, w / (n * 3.2));
    for (let i = 0; i < n; i++) {
      const x = cx + (i - (n - 1) / 2) * s * 2.6;
      ctx.beginPath();
      ctx.moveTo(x, cy - s);
      ctx.lineTo(x + s, cy);
      ctx.lineTo(x, cy + s);
      ctx.lineTo(x - s, cy);
      ctx.closePath();
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.22, h * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.13, h * 0.18, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ---------------------------------------------------------------------------
// props
// ---------------------------------------------------------------------------

/** A rooftop: poured concrete slabs, vents of the building below, and a ledge. */
function drawRooftopSurface(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  rng: RNG, doors: { x: number; y: number }[],
) {
  // Concrete slabs.
  const slab = 168;
  const cols = Math.ceil(w / slab);
  const rows = Math.ceil(h / slab);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      ctx.fillStyle = (tx + ty) % 2 === 0 ? '#63656c' : '#5d5f66';
      ctx.fillRect(tx * slab, ty * slab, slab, slab);
      ctx.fillStyle = rng.chance(0.5) ? '#000' : '#fff';
      ctx.globalAlpha = 0.04;
      ctx.fillRect(tx * slab, ty * slab, slab, slab);
      ctx.globalAlpha = 1;
    }
  }
  // Expansion joints.
  ctx.strokeStyle = '#4c4e54';
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.8;
  for (let tx = 0; tx <= cols; tx++) {
    ctx.beginPath();
    ctx.moveTo(tx * slab, 0);
    ctx.lineTo(tx * slab, h);
    ctx.stroke();
  }
  for (let ty = 0; ty <= rows; ty++) {
    ctx.beginPath();
    ctx.moveTo(0, ty * slab);
    ctx.lineTo(w, ty * slab);
    ctx.stroke();
  }
  // Weathering: stains and patches, the way rain leaves them.
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = rng.chance(0.6) ? '#000' : '#fff';
    ctx.globalAlpha = rng.range(0.03, 0.09);
    ctx.beginPath();
    ctx.ellipse(rng.range(0, w), rng.range(0, h), rng.range(24, 120), rng.range(18, 80), rng.range(0, 3.1), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The ledge: a knee-high parapet all the way around, with a capstone line.
  const ledge = 30;
  ctx.fillStyle = '#75777e';
  ctx.fillRect(0, 0, w, ledge);
  ctx.fillRect(0, h - ledge, w, ledge);
  ctx.fillRect(0, 0, ledge, h);
  ctx.fillRect(w - ledge, 0, ledge, h);
  ctx.strokeStyle = '#8b8d95';
  ctx.lineWidth = 4;
  ctx.strokeRect(ledge - 2, ledge - 2, w - ledge * 2 + 4, h - ledge * 2 + 4);
  ctx.strokeStyle = '#43454b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  // Door thresholds, same as everywhere else.
  for (const d of doors) {
    drawFloorDoor(ctx, d.x, d.y, { wall: '#75777e' } as Biome, h);
  }

  // A little haze at the edges — the drop.
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(10,12,22,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function propShadow(ctx: CanvasRenderingContext2D, p: Prop, biome?: Biome) {
  if (p.dead && (p.kind === 'chandelier' || p.kind === 'plant' || p.kind === 'sign')) return;
  if (p.kind === 'wall' && biome) {
    // Interior walls bake their shadow into the floor; drawing one here would
    // stack a second, darker copy on top.
    return;
  }
  const w = p.kind === 'chandelier' ? p.w * 1.4 : p.w;
  const h = p.kind === 'chandelier' ? p.h * 1.4 : p.h;
  const a = p.kind === 'railing' ? 0.16 : p.kind === 'chandelier' ? 0.15 : 0.3;
  groundShadow(ctx, p.x + p.height * 0.16, p.y + p.height * 0.1, w, h, a);
}

const FURN_SPRITE: Partial<Record<Prop['kind'], FurnName>> = {
  sofa: 'sofa',
  bed: 'bed',
  table: 'table',
  stool: 'stool',
  wardrobe: 'wardrobe',
};

/**
 * Draws a Blender-rendered furniture sprite for a prop, tinted to the biome.
 * Props are axis-aligned with no rotation field, so orientation comes from the
 * aspect ratio: a prop wider than it is tall is rotated a quarter turn. The
 * sprite is drawn at the prop's footprint and the contact shadow is laid by
 * propShadow() separately.
 */
function drawFurnSprite(ctx: CanvasRenderingContext2D, p: Prop): boolean {
  const name = FURN_SPRITE[p.kind];
  if (!name) return false;
  const img = furn(name);
  if (!img || !img.width) return false;
  const { x, y, w, h } = p;
  const rot = w > h * 1.15 ? Math.PI / 2 : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  // Sprite is square; stretch to the prop footprint along the rotated axes.
  const sw = rot ? h : w;
  const sh = rot ? w : h;
  ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
  ctx.restore();
  return true;
}

export function drawProp(ctx: CanvasRenderingContext2D, p: Prop, biome: Biome, time: number) {
  const { x, y, w, h } = p;
  const dmg = 1 - p.hp / p.maxHp;

  if (p.dead) {
    // Rubble stays as a low, dark silhouette.
    // Chandeliers, plants and signs leave no rubble at all — and no shadow:
    // a hanging light with a slab of grey on the floor reads as a glitch.
    if (p.kind === 'chandelier' || p.kind === 'plant' || p.kind === 'sign') return;
    ctx.save();
    ctx.globalAlpha = 0.85;
    box(ctx, x, y, w * 0.96, h * 0.9, 8, shade(p.tint, -34), shade(p.tint, -58), 5);
    ctx.restore();
    return;
  }

  // Real 3D furniture sprite when one has loaded and this kind has a model.
  if (drawFurnSprite(ctx, p)) return;

  switch (p.kind) {
    case 'pillar': {
      const H = p.height;
      // plinth
      ctx.fillStyle = shade(p.tint, -52);
      rr(ctx, x - w * 0.66, y - h * 0.66 - 10, w * 1.32, h * 1.32, 5);
      ctx.fill();
      box(ctx, x, y, w, h, H, shade(p.tint, 26), shade(p.tint, -30), 6);
      // fluting
      ctx.strokeStyle = shade(p.tint, -46);
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * (w * 0.24), y - h / 2 - H + 6);
        ctx.lineTo(x + i * (w * 0.24), y + h / 2 - 6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // capital
      ctx.fillStyle = shade(p.tint, 46);
      rr(ctx, x - w * 0.62, y - h / 2 - H - 10, w * 1.24, 14, 4);
      ctx.fill();
      break;
    }
    case 'table': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 18), shade(p.tint, -40), 6);
      const ty = y - h / 2 - p.height;
      ctx.strokeStyle = biome.accent;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2;
      rr(ctx, x - w / 2 + 8, ty + 8, w - 16, h - 16, 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // a glass and a bottle, because the room is a stage
      ctx.fillStyle = 'rgba(220,240,250,0.75)';
      ctx.beginPath();
      ctx.ellipse(x - w * 0.22, ty + h * 0.4, 5, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f4a34';
      ctx.fillRect(x + w * 0.2, ty + h * 0.24, 5, 12);
      break;
    }
    case 'counter': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 22), shade(p.tint, -44), 5);
      const ty = y - h / 2 - p.height;
      ctx.fillStyle = shade(p.tint, 60);
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x - w / 2 + 6, ty + 5, w - 12, 4);
      ctx.globalAlpha = 1;
      // bottle row on the back bar
      const n = Math.max(3, Math.floor(Math.min(w, h) / 26));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const bx = w > h ? x - w / 2 + 14 + t * (w - 28) : x;
        const by = w > h ? ty + 14 : ty + 14 + t * (h - 28);
        ctx.fillStyle = i % 3 === 0 ? '#7a5a2a' : i % 3 === 1 ? '#2f4a34' : '#4a2f3a';
        ctx.fillRect(bx - 3, by - 9, 6, 13);
        ctx.fillStyle = 'rgba(255,240,200,0.5)';
        ctx.fillRect(bx - 1, by - 7, 2, 5);
      }
      break;
    }
    case 'crate': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 14), shade(p.tint, -38), 3);
      ctx.strokeStyle = shade(p.tint, -56);
      ctx.lineWidth = 3;
      const ty = y - h / 2 - p.height;
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + 4, ty + 4);
      ctx.lineTo(x + w / 2 - 4, ty + h - 4);
      ctx.moveTo(x + w / 2 - 4, ty + 4);
      ctx.lineTo(x - w / 2 + 4, ty + h - 4);
      ctx.stroke();
      break;
    }
    case 'barrel': {
      const H = p.height;
      ctx.fillStyle = shade(p.tint, -34);
      rr(ctx, x - w / 2, y - h / 2 - H, w, h + H, w / 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, 16);
      ctx.beginPath();
      ctx.ellipse(x, y - h / 2 - H + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = biome.accent;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(x, y - h / 2 - H + h / 2, w * 0.3, h * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'mirror': {
      const H = p.height;
      box(ctx, x, y, w, h + 10, H, shade(p.tint, -10), shade(p.tint, -50), 3);
      const gy = y - h / 2 - H;
      const g = ctx.createLinearGradient(x - w / 2, gy, x + w / 2, gy + h);
      g.addColorStop(0, 'rgba(190,225,245,0.85)');
      g.addColorStop(0.45, 'rgba(120,160,190,0.55)');
      g.addColorStop(0.5, 'rgba(235,250,255,0.9)');
      g.addColorStop(1, 'rgba(140,180,210,0.6)');
      ctx.fillStyle = g;
      rr(ctx, x - w / 2 + 5, gy + 5, w - 10, h - 2, 2);
      ctx.fill();
      ctx.strokeStyle = biome.accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 3;
      rr(ctx, x - w / 2 + 2, gy + 2, w - 4, h + 4, 3);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'chandelier': {
      // Hangs from above: glow + rings, with a ground shadow already drawn.
      const sway = Math.sin(time * 1.1 + p.phase) * 3;
      const cy = y - p.height;
      ctx.save();
      ctx.translate(x + sway, cy);
      ctx.strokeStyle = 'rgba(40,36,30,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -140);
      ctx.lineTo(0, -10);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const rr2 = p.w * (0.5 - i * 0.13);
        ctx.strokeStyle = i === 0 ? '#e8c778' : '#c9a34a';
        ctx.lineWidth = 4 - i;
        ctx.beginPath();
        ctx.ellipse(0, i * 12, rr2, rr2 * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + time * 0.2;
        const px = Math.cos(a) * p.w * 0.44;
        const py = Math.sin(a) * p.w * 0.44 * 0.42 + 12;
        ctx.fillStyle = 'rgba(255,236,190,0.95)';
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'plant': {
      const H = p.height;
      // Terracotta pot: body, rim, soil.
      const pw = w * 0.72;
      const ph = h * 0.62;
      box(ctx, x, y, pw, ph, H * 0.55, shade(p.tint, 16), shade(p.tint, -38), 4);
      ctx.fillStyle = shade(p.tint, 34);
      rr(ctx, x - pw * 0.62, y - ph / 2 - H * 0.55 - 6, pw * 1.24, 8, 3);
      ctx.fill();
      ctx.fillStyle = '#3a2c20';
      ctx.beginPath();
      ctx.ellipse(x, y - ph / 2 - H * 0.55 - 2, pw * 0.5, h * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      // Foliage: a fan of leaves swaying over the pot.
      const sway = Math.sin(time * 0.9 + p.phase) * 4;
      const topY = y - H - 10;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const rad = w * 0.42;
        ctx.fillStyle = i % 2 ? '#2f6b3d' : '#357a46';
        ctx.beginPath();
        ctx.ellipse(
          x + Math.cos(a) * rad * 0.6 + sway, topY + Math.sin(a) * rad * 0.4,
          rad * 0.5, rad * 0.36, a, 0, Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#48a05c';
      ctx.beginPath();
      ctx.ellipse(x + sway, topY - 8, w * 0.28, h * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.ellipse(x + sway - w * 0.1, topY - 14, w * 0.14, h * 0.1, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'piano': {
      const H = p.height;
      box(ctx, x, y, w, h, H, '#191a20', '#0d0e12', 8);
      ctx.fillStyle = '#f4f2ea';
      ctx.fillRect(x - w / 2 + 10, y + h / 2 - 16, w - 20, 12);
      ctx.fillStyle = '#111';
      for (let i = 0; i < 14; i++) {
        ctx.fillRect(x - w / 2 + 14 + i * ((w - 28) / 14), y + h / 2 - 16, 4, 7);
      }
      break;
    }
    case 'car': {
      const H = p.height;
      box(ctx, x, y, w, h, H, shade(p.tint, 12), shade(p.tint, -34), 16);
      ctx.fillStyle = 'rgba(180,215,235,0.75)';
      rr(ctx, x - w / 2 + 22, y - h / 2 - H + 12, w - 44, h - 26, 8);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -60);
      ctx.fillRect(x - w / 2 + 8, y + h / 2 - 8, w - 16, 6);
      break;
    }
    case 'statue': {
      const H = p.height;
      // two-step plinth
      box(ctx, x, y, w * 1.25, h * 1.25, 10, shade(p.tint, 18), shade(p.tint, -40), 3);
      const py = y - h * 0.62 - 10;
      box(ctx, x, py, w * 0.9, h * 0.9, 8, shade(p.tint, 26), shade(p.tint, -46), 3);
      const base = py - h * 0.45 - 8;
      // robed body: a tapering drape, not an egg
      ctx.fillStyle = shade(p.tint, 34);
      ctx.beginPath();
      ctx.moveTo(x - w * 0.3, base);
      ctx.quadraticCurveTo(x - w * 0.26, base - H * 0.5, x - w * 0.12, base - H * 0.62);
      ctx.lineTo(x + w * 0.12, base - H * 0.62);
      ctx.quadraticCurveTo(x + w * 0.26, base - H * 0.5, x + w * 0.3, base);
      ctx.closePath();
      ctx.fill();
      // drape folds
      ctx.strokeStyle = shade(p.tint, -8);
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.2;
      for (const fx of [-0.12, 0.02, 0.16]) {
        ctx.beginPath();
        ctx.moveTo(x + w * fx, base - 2);
        ctx.quadraticCurveTo(x + w * fx * 0.6, base - H * 0.3, x + w * fx * 0.4, base - H * 0.55);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // shoulders and head
      ctx.fillStyle = shade(p.tint, 44);
      ctx.beginPath();
      ctx.ellipse(x, base - H * 0.62, w * 0.17, h * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, base - H * 0.62 - h * 0.16, w * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(x - w * 0.05, base - H * 0.62 - h * 0.19, w * 0.05, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'railing': {
      const H = p.height;
      ctx.fillStyle = shade(p.tint, -20);
      ctx.fillRect(x - w / 2, y - H - 2, w, 6);
      ctx.strokeStyle = shade(p.tint, 10);
      ctx.lineWidth = 3;
      const n = Math.max(2, Math.floor(w / 22));
      for (let i = 0; i <= n; i++) {
        const px = x - w / 2 + (i * w) / n;
        ctx.beginPath();
        ctx.moveTo(px, y - H);
        ctx.lineTo(px, y + 2);
        ctx.stroke();
      }
      break;
    }
    case 'sign': {
      const H = p.height;
      const flick = 0.6 + Math.sin(time * 11 + p.phase) * 0.16 + (Math.sin(time * 47 + p.phase) > 0.94 ? -0.4 : 0);
      ctx.save();
      ctx.globalAlpha = clamp(flick, 0.25, 1);
      ctx.fillStyle = 'rgba(10,8,14,0.85)';
      rr(ctx, x - w / 2, y - h / 2 - H, w, h, 6);
      ctx.fill();
      ctx.strokeStyle = biome.accent;
      ctx.lineWidth = 4;
      rr(ctx, x - w / 2 + 6, y - h / 2 - H + 6, w - 12, h - 12, 4);
      ctx.stroke();
      ctx.fillStyle = biome.accent;
      for (let i = 0; i < 4; i++) {
        ctx.globalAlpha = clamp(flick, 0.2, 1) * (0.5 + ((i * 37) % 5) / 10);
        ctx.fillRect(x - w / 2 + 14 + i * (w - 28) / 4, y - h / 2 - H + h / 2 - 4, (w - 28) / 4 - 8, 8);
      }
      ctx.restore();
      break;
    }
    case 'wall': {
      // Interior walls are baked into the floor canvas with their skirt and
      // shadow. Only the fallen ones (destructible interior partitions) are
      // drawn live — otherwise a dead wall would leave its slab as rubble.
      if (!p.dead) break;
      box(ctx, x, y, w, h, p.height, shade(p.tint, 34), shade(p.tint, -38), 3);
      break;
    }
    case 'desk': {
      box(ctx, x, y, w, h, p.height, shade(p.tint, 26), shade(p.tint, -44), 4);
      const ty = y - h / 2 - p.height;
      // papers, a ledger, and a bell — a desk someone works at
      ctx.fillStyle = '#efe9d8';
      rr(ctx, x - w * 0.3, ty + h * 0.24, 26, 17, 2);
      ctx.fill();
      ctx.fillStyle = '#e2dcc8';
      rr(ctx, x - w * 0.3 + 7, ty + h * 0.24 - 4, 26, 17, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,40,0.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x - w * 0.3 + 4, ty + h * 0.24 + 2 + i * 4);
        ctx.lineTo(x - w * 0.3 + 22, ty + h * 0.24 + 2 + i * 4);
        ctx.stroke();
      }
      ctx.fillStyle = '#6e3a2e';
      rr(ctx, x + w * 0.06, ty + h * 0.26, 36, 22, 3);
      ctx.fill();
      ctx.strokeStyle = '#d9b45c';
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.4;
      rr(ctx, x + w * 0.06 + 3, ty + h * 0.26 + 3, 30, 16, 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d9b45c';
      ctx.beginPath();
      ctx.arc(x + w * 0.32, ty + h * 0.4, 5, Math.PI, 0);
      ctx.fill();
      break;
    }
    case 'sofa': {
      const horiz = w >= h;
      box(ctx, x, y, w, h, p.height, shade(p.tint, 30), shade(p.tint, -26), 9);
      const ty = y - h / 2 - p.height;
      // backrest along the far edge, arms at the ends, cushions between
      ctx.fillStyle = shade(p.tint, -4);
      if (horiz) {
        rr(ctx, x - w / 2 + 2, ty + 1, w - 4, 13, 6);
        ctx.fill();
        ctx.fillStyle = shade(p.tint, 12);
        rr(ctx, x - w / 2 + 1, ty + 4, 13, h - 6, 6);
        ctx.fill();
        rr(ctx, x + w / 2 - 14, ty + 4, 13, h - 6, 6);
        ctx.fill();
        // seat cushions: three padded rects, lighter than the frame
        ctx.fillStyle = shade(p.tint, 10);
        const cw = (w - 32) / 3;
        for (let i = 0; i < 3; i++) {
          rr(ctx, x - w / 2 + 16 + i * cw + 2, ty + 15, cw - 4, h - 22, 4);
          ctx.fill();
        }
        ctx.strokeStyle = shade(p.tint, -46);
        ctx.globalAlpha = 0.4;
        ctx.lineWidth = 1.6;
        for (let i = 1; i < 3; i++) {
          const px = x - w / 2 + 16 + cw * i;
          ctx.beginPath();
          ctx.moveTo(px, ty + 16);
          ctx.lineTo(px, ty + h - 8);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else {
        rr(ctx, x - w / 2 + 1, ty + 2, 13, h - 4, 6);
        ctx.fill();
        ctx.fillStyle = shade(p.tint, 12);
        rr(ctx, x - w / 2 + 4, ty + 1, w - 8, 13, 6);
        ctx.fill();
        rr(ctx, x - w / 2 + 4, ty + h - 14, w - 8, 13, 6);
        ctx.fill();
        ctx.fillStyle = shade(p.tint, 10);
        const ch = (h - 32) / 2;
        for (let i = 0; i < 2; i++) {
          rr(ctx, x - w / 2 + 15, ty + 16 + i * ch + 2, w - 22, ch - 4, 4);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'stool': {
      const H = p.height;
      const ty = y - h / 2 - H;
      // base on the floor, a slim stem, and a padded leather seat
      ctx.fillStyle = shade(p.tint, -52);
      ctx.beginPath();
      ctx.ellipse(x, y + 2, w * 0.34, h * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -34);
      ctx.fillRect(x - 2, ty + h * 0.4, 4, H + h * 0.34);
      // seat: rim first, then the pad on top of it
      ctx.fillStyle = shade(p.tint, -44);
      ctx.beginPath();
      ctx.ellipse(x, ty + h / 2 + 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, 18);
      ctx.beginPath();
      ctx.ellipse(x, ty + h / 2, w / 2 - 1.5, h / 2 - 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // button tuft + a broad sheen, so it reads as upholstery not a ball
      ctx.strokeStyle = shade(p.tint, -30);
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(x, ty + h / 2, (w / 2) * 0.55, (h / 2) * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = shade(p.tint, -26);
      ctx.beginPath();
      ctx.arc(x, ty + h / 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,246,224,0.28)';
      ctx.beginPath();
      ctx.ellipse(x - w * 0.13, ty + h * 0.34, w * 0.22, h * 0.15, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'bed': {
      const H = p.height;
      const headN = h >= w;
      // frame, mattress, headboard at the head end, pillows, folded blanket
      box(ctx, x, y, w, h, H, shade(p.tint, 14), shade(p.tint, -36), 5);
      const ty = y - h / 2 - H;
      ctx.fillStyle = shade(p.tint, 30);
      rr(ctx, x - w / 2 + 5, ty + 5, w - 10, h - 10, 6);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -44);
      if (headN) rr(ctx, x - w / 2 + 1, ty - 2, w - 2, 16, 4);
      else rr(ctx, x - w / 2 - 2, ty + 1, 16, h - 2, 4);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, 56);
      if (headN) {
        rr(ctx, x - w / 2 + 14, ty + 16, w / 2 - 18, 26, 6);
        ctx.fill();
        rr(ctx, x + 4, ty + 16, w / 2 - 18, 26, 6);
        ctx.fill();
      } else {
        rr(ctx, x - w / 2 + 14, ty + 12, 26, h / 2 - 16, 6);
        ctx.fill();
        rr(ctx, x - w / 2 + 14, ty + h / 2 + 4, 26, h / 2 - 16, 6);
        ctx.fill();
      }
      ctx.fillStyle = shade(p.tint, -12);
      if (headN) rr(ctx, x - w / 2 + 5, ty + h * 0.45, w - 10, h * 0.55 - 5, 6);
      else rr(ctx, x + w * 0.05, ty + 5, w * 0.45, h - 10, 6);
      ctx.fill();
      ctx.strokeStyle = shade(p.tint, -40);
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (headN) {
        ctx.moveTo(x - w / 2 + 8, ty + h * 0.45 + 4);
        ctx.lineTo(x + w / 2 - 8, ty + h * 0.45 + 4);
      } else {
        ctx.moveTo(x + w * 0.05 + 4, ty + 8);
        ctx.lineTo(x + w * 0.05 + 4, ty + h - 8);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'tub': {
      const H = p.height;
      box(ctx, x, y, w, h, H, shade(p.tint, 14), shade(p.tint, -30), 10);
      const ty = y - h / 2 - H;
      ctx.fillStyle = shade(p.tint, -10);
      rr(ctx, x - w / 2 + 12, ty + 10, w - 24, h - 20, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(206,228,233,0.55)';
      rr(ctx, x - w / 2 + 16, ty + 14, w - 32, h - 28, 7);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -52);
      ctx.beginPath();
      ctx.arc(x - w / 2 + 9, ty + h / 2, 3.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wardrobe': {
      const H = p.height;
      box(ctx, x, y, w, h, H, shade(p.tint, 10), shade(p.tint, -36), 4);
      const ty = y - h / 2 - H;
      ctx.strokeStyle = shade(p.tint, -50);
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, ty + 4);
      ctx.lineTo(x, ty + h - 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = shade(p.tint, -56);
      ctx.beginPath();
      ctx.arc(x - 7, ty + h / 2, 2.6, 0, Math.PI * 2);
      ctx.arc(x + 7, ty + h / 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, 42);
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x - w / 2 + 3, ty + 2, w - 6, 4);
      ctx.globalAlpha = 1;
      break;
    }
    case 'toilet': {
      const H = p.height;
      // cistern at the back, bowl in front, seat rim on top
      box(ctx, x, y - h * 0.26, w * 0.94, h * 0.42, H + 8, shade(p.tint, 12), shade(p.tint, -32), 4);
      box(ctx, x, y + h * 0.18, w * 0.78, h * 0.62, H, shade(p.tint, 16), shade(p.tint, -30), 8);
      ctx.strokeStyle = shade(p.tint, -46);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y + h * 0.2, w * 0.28, h * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'fridge': {
      const H = p.height;
      box(ctx, x, y, w, h, H, shade(p.tint, 16), shade(p.tint, -28), 5);
      const ty = y - h / 2 - H;
      ctx.strokeStyle = shade(p.tint, -44);
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + 3, ty + h * 0.42);
      ctx.lineTo(x + w / 2 - 3, ty + h * 0.42);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = shade(p.tint, -52);
      ctx.fillRect(x + w / 2 - 11, ty + h * 0.18, 4, h * 0.18);
      ctx.fillRect(x + w / 2 - 11, ty + h * 0.52, 4, h * 0.22);
      break;
    }
    case 'sink': {
      const H = p.height;
      box(ctx, x, y, w, h, H, shade(p.tint, 16), shade(p.tint, -30), 6);
      const ty = y - h / 2 - H;
      ctx.fillStyle = shade(p.tint, -8);
      rr(ctx, x - w / 2 + 8, ty + 7, w - 16, h - 14, 6);
      ctx.fill();
      ctx.fillStyle = 'rgba(216,234,239,0.55)';
      rr(ctx, x - w / 2 + 11, ty + 10, w - 22, h - 20, 5);
      ctx.fill();
      ctx.fillStyle = shade(p.tint, -52);
      ctx.beginPath();
      ctx.arc(x, ty + 5, 2.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Damage cracks + hit flash.
  if (p.destructible && dmg > 0.25) {
    ctx.save();
    ctx.globalAlpha = clamp(dmg, 0, 1) * 0.7;
    ctx.strokeStyle = 'rgba(20,16,14,0.9)';
    ctx.lineWidth = 2;
    const rng = new RNG(p.id * 7919);
    for (let i = 0; i < 4; i++) {
      const sx = x + rng.range(-w / 2, w / 2);
      const sy = y - p.height + rng.range(-h / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + rng.range(-14, 14), sy + rng.range(6, 22));
      ctx.stroke();
    }
    ctx.restore();
  }
  if (p.flash > 0) {
    ctx.save();
    ctx.globalAlpha = p.flash * 0.7;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#fff';
    rr(ctx, x - w / 2, y - h / 2 - p.height, w, h + p.height, 5);
    ctx.fill();
    ctx.restore();
  }
}