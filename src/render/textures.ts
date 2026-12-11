/**
 * The house's surface textures. Everything in public/tex is a real scanned
 * surface (ambientCG, CC0) normalised to a tileable 512px albedo. They are
 * loaded once, before the first floor plate bakes, and the floor canvas
 * tints them per biome so one texture set reads as marble in the Continental,
 * dark wood in Osaka, concrete in Berlin.
 *
 * Load failure is not fatal: the bake falls back to its procedural surfaces.
 */
export type TexName = 'marble' | 'wood' | 'wood2' | 'plaster' | 'carpet' | 'fabric' | 'concrete';

const NAMES: TexName[] = ['marble', 'wood', 'wood2', 'plaster', 'carpet', 'fabric', 'concrete'];

const cache = new Map<TexName, HTMLImageElement>();
let loadPromise: Promise<void> | null = null;

function loadOne(name: TexName): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`texture ${name}`));
    img.src = `tex/${name}.png`;
  });
}

/** Resolves when every texture that could load has loaded. Never rejects. */
export function loadTextures(): Promise<void> {
  if (!loadPromise) {
    loadPromise = Promise.all(
      NAMES.map((n) => loadOne(n).then((img) => void cache.set(n, img)).catch(() => undefined)),
    ).then(() => undefined);
  }
  return loadPromise;
}

export function tex(name: TexName): HTMLImageElement | undefined {
  return cache.get(name);
}

/** True when the texture pipeline delivered at least one surface. */
export function hasTextures(): boolean {
  return cache.size > 0;
}