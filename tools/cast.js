/**
 * Character review shot: freezes the sim, arranges one of every archetype in a
 * ring around John, and zooms in so the art can actually be judged.
 *
 *   node tools/serve.mjs &
 *   node tools/shot.mjs "?auto=1" cast.png 1200 750 1500 "$(cat tools/cast.js)"
 */
(() => {
  const g = window.__game;
  g.newRun(20240401, true);
  g.state = 'playing';
  const kinds = ['rusher', 'flanker', 'gunner', 'shotgunner', 'shield', 'sniper', 'brute', 'boss'];
  g.enemies.length = 0;
  const p = g.player;
  const cx = g.room.w / 2;
  const cy = g.room.h / 2;
  p.x = cx;
  p.y = cy;
  p.hp = p.maxHp;
  kinds.forEach((k, i) => {
    const a = (i / kinds.length) * Math.PI * 2 - Math.PI / 2;
    const rad = 108;
    g.spawnEnemyFor(k, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, a + Math.PI);
  });
  g.camera.baseZoom = 2.5;
  g.camera.setZoomBias(0);
  g.camera.update(0.016, { x: cx, y: cy });
  g.hitStop = 999;
  return JSON.stringify({ enemies: g.enemies.length, zoom: g.camera.zoom });
})()