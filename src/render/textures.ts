/**
 * The baked texture atlas. ambientCG CC0 scans normalised to 512×512 PNGs in
 * public/tex/, plus Blender-baked contact shadows and an AO tile. One module
 * loads them once and every renderer shares the promises.
 */
const NAMES = [
  "marble", "wood", "wood2", "plaster", "carpet", "fabric", "concrete",
  "shadow", "ao",
] as const;
export type TexName = (typeof NAMES)[number];

type Cache = Map<TexName, HTMLImageElement | undefined>;

let cache: Cache | null = null;
let loading: Promise<void> | null = null;

/** Kick off loading every texture. Safe to call repeatedly. */
export function loadTextures(): Promise<void> {
  if (loading) return loading;
  cache = new Map();
  loading = Promise.all(
    NAMES.map(
      (name) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            cache!.set(name, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = `tex/${name}.png`;
        }),
    ),
  ).then(() => undefined);
  return loading;
}

/** Resolves after every texture has settled (loaded or failed). */
export function texturesReady(): Promise<void> {
  return loading ?? loadTextures();
}

/** The loaded image, or undefined when it failed or is still in flight. */
export function tex(name: TexName): HTMLImageElement | undefined {
  return cache?.get(name);
}

/** True once the named texture has actually loaded. */
export function hasTex(name: TexName): boolean {
  return !!cache?.get(name);
}