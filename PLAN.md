# JOHN WICK 2D — Game Plan

Working title: **BABA YAGA** (a top-down gun-fu arena game)
Target: browser, desktop first (keyboard + mouse), gamepad + touch later.
Reference: *John Wick: Chapter 4* — the top-down shootout. High camera, the room as a
stage, suits on a light floor, violence that is choreographed rather than sprayed.

---

## 1. What the reference scene actually is

The "top-down shootout" shot is not just a camera angle. It is a set of rules we should
steal wholesale:

| Element | What it gives us | How we build it |
|---|---|---|
| High, near-orthographic camera | The room reads as a floor plan / chess board | Locked arena camera per room, very slight tilt illusion via shadows & offset sprites |
| Characters as pieces | Readable silhouettes, tactical spacing | Small sprites, high contrast vs. floor, rim light |
| Clean floor getting ruined | Progression you can *see* | Persistent blood + shell + glass decal layer |
| Architecture as geometry | Cover, sightlines, symmetry | Rooms made of pillars, counters, tables, chandeliers, mirrors |
| Slow-mo → snap to real time | Punctuation | Focus/bullet-time with hit-stop |
| Shoot the *room* | Style | Destructible props: chandelier, mirror, glass, gas line, neon |
| Guns as melee weapons | Gun-fu | Pistol whip, judo throw, disarm, knee |
| Music drops out, only guns + casings | Audio identity | WebAudio: gunshot = noise burst + click + room reverb |

**The five non-negotiables of "feels like John Wick":**
1. **Suits, not armor.** Damage is shown as blood soaking the suit, not a health bar.
2. **Every shot counts.** Two-taps and headshots, not spray-and-pray.
3. **Shooting and grappling are the same beat.** Whip → throw → shoot, chained.
4. **The room is a stage.** Symmetry, clean floor, then ruin.
5. **Relentless reloads.** The reload is a rhythm, not a pause.

---

## 2. 2D or 3D? — Recommendation: **2D (with 2.5D tricks)**

| | 2D top-down | 3D top-down (orthographic) |
|---|---|---|
| Matches the floor-plan look | Native | Native (camera is just a transform) |
| Hit detection / readability | Trivial, pixel-exact | Needs physics + projection care |
| Animation work | Draw N sprite frames | Rig + 8-directional bake, or stiff top-down rigs |
| Iteration speed (agent-driven) | Very fast, headless-testable sim | Slower, more assets |
| Dynamic light, real depth, camera swings | Faked (additive light pass) | Free |
| Download size / load time | Tiny | Larger |

**Verdict: 2D.** The whole game is a floor plan; 3D buys us camera freedom we don't need and
costs us an animation pipeline. We fake the 3D *feel* with:
- **Projected shadows** (ellipse under every entity, offset by a fake light direction)
- **Additive light pass** (muzzle flash, neon, fires light the floor — this is 80% of the "3D" look)
- **Y-sorted billboard props** with slight vertical offset (fake height)
- **Decal layer** painted into an offscreen canvas (blood/shells/glass, permanent per room)

Escape hatch: the renderer sits behind a `Renderer` interface, so a three.js / WebGL path can
be dropped in later without touching the sim. If we ever want the camera to swing or tilt,
that's the moment to revisit 3D.

**Art plan: procedural, drawn in code.** Noir-vector style — black suits, white shirts, red
ties, beard, brass guns, marble floors, neon. Zero external assets, cohesive by construction,
tiny download, and every sprite is tweakable in one file. Sprites are pre-baked into an
offscreen atlas at load (8 directions × frames), then blitted with `drawImage` → thousands of
entities at 60fps. Upgrade path: swap the bake for hand-made sprite sheets later, same code.

**Audio plan: synthesized in WebAudio.** Gunshots, casings, glass, reloads, and a music bed
built from a small synth graph. No audio files, and the mix can duck under slow-mo cleanly.

---

## 3. Tech stack

- **TypeScript + Vite**, no framework. `npm run dev` → localhost, `npm run build` → static bundle.
- **Canvas2D** renderer with cached sprite atlases and layered offscreen canvases
  (floor → decals → entities → fx → light → ui). Canvas2D is plenty; WebGL only if we measure a need.
- **Fixed timestep sim** (60 Hz) with interpolated rendering. The sim is pure and **runs headless
  in Node** → unit tests, deterministic replays, daily seeds, bot playtesting.
- **Seedable RNG** everywhere (no `Math.random` in the sim) → shareable seeds / daily runs.
- **Data-driven content**: rooms, weapons, enemies, biomes as JSON (Tiled-compatible room format
  so we *could* author maps in Tiled later).
- **Tests**: vitest for sim determinism + room validator; headless Chrome for screenshots and
  a smoke test that boots the game and asserts "no console errors, 60fps, player moved".

### File layout

```
johnwick2d/
  PLAN.md
  package.json  tsconfig.json  vite.config.ts
  src/
    main.ts                 # boot, rAF loop, resize, pause
    core/
      loop.ts               # fixed timestep + interpolation
      rng.ts                # seedable PRNG
      input.ts              # kb/mouse, gamepad, touch (unified actions)
      camera.ts             # follow, deadzone, shake, punch-in, slow-mo
      audio.ts              # synth SFX + music bus + ducking
      math.ts  pool.ts  spatial.ts
    render/
      renderer.ts           # interface (Canvas2D impl, WebGL impl later)
      atlas.ts              # procedural sprite bake (8-dir characters, guns, props)
      layers.ts             # offscreen layer stack
      lighting.ts           # additive light pass
      decals.ts             # blood / shells / glass / scorch
    game/
      state.ts              # menu → run → room → clear → gameover
      run.ts                # run structure, coins, marker (revive), biomes
      room.ts               # instance, waves, spawn director, room-clear logic
      player.ts             # movement, dash, aim, health/suit tiers
      enemy.ts  enemyAI.ts  # archetypes + steering/cover/flank
      bullets.ts
      weapons.ts            # gun data, fire modes, reload timing, ammo economy
      melee.ts              # pistol whip, throw, disarm, knee, finishers
      fx.ts                 # particles, casings, smoke, glass, hit-stop
      score.ts              # gun-kata combo multiplier, medals, tally screen
      pickups.ts  bosses.ts
    data/
      rooms/*.json  weapons.json  enemies.json  biomes.json
  tools/
    bake-sprites.ts   screenshot.ts   validate-rooms.ts
  test/
```

---

## 4. Core mechanics spec

### Controls (twin-stick)
| Action | Key |
|---|---|
| Move | WASD / left stick |
| Aim | Mouse / right stick |
| Fire | LMB / RT |
| Melee (whip / throw / disarm) | RMB or `F` / LB |
| Dash / knee-slide (i-frames) | `Shift` / `Space` |
| Reload | `R` (auto on empty) |
| Swap weapon | `Q` / `E` / d-pad |
| Focus (bullet time) | hold `Tab`? or earned by kills |
| Pause | `Esc` |

### Feel numbers (v1 starting points — tune by playing, not by thinking)
- Player speed **240 px/s**; dash **720 px/s for 0.18s**, **0.25s i-frames**, 1.2s cooldown
- Bullet speed **900 px/s** (pistol), shotgun pellets spread 18°, range falloff
- Fire rate: pistol 180 RPM semi (2-tap), SMG 700 RPM, shotgun 90 RPM pump, rifle 300 RPM
- Reload: pistol 0.9s, shotgun shell-by-shell 0.45s each (cancelable into fire/dash = "tactical reload")
- **Hit-stop 45ms** on kill, 25ms on hit; screen shake 3–8px; muzzle light 90ms
- Finisher / last-kill-in-room: **slow-mo 0.25× for 0.6s**, punch-in 8% zoom
- Combo ("**gun kata**") window **2.5s**, multiplier ×1 → ×8; melee kills extend the window
- Player: **3 suit tiers** (clean → bloodied → torn) ≈ 3 hits, then death. No regen (difficulty knob).
- Enemies: grunt 1 hit, shotgun 2, shield 3 + flank, sniper 1 + elevation, brute 6

### The loop
```
Continental hub (coins: weapons, suit upgrades, ammo, info)
   → Floor (biome) → Room 1..N (waves) → mini-boss → boss → stairs
   → tally + medals → back to hub, or deeper (the Marker grants ONE revive per run)
```

### Enemy AI archetypes (all steering + cover, cheap and readable)
`rusher` · `flanker` (tries to get off-screen behind you) · `shotgun` (closes to 3 tiles, blasts)
· `shield` (frontal cover, must be flanked or shot through glass) · `sniper` (elevated, laser
tell, must be relocated) · `brute` (armor, knockdown, slow) · `dog` (fast, low, interrupts reloads)

### Room / wave director
Each room = authored layout + a spawn script. Waves telegraph with a **0.6s "tell"** (door
opens, shadow appears, sound cue) so the player is never cheaply killed. Room clear → doors
unlock, coins drop, blood stays.

---

## 5. Ideas to add (ranked by value/effort — pick ~6 for v1)

**Cheap + high impact**
1. **Daisy the corgi.** A puppy that barks to pull aggro for 3s, or fetches a dropped mag. Iconic, 1 entity, huge charm.
2. **Suit damage instead of a health bar.** Blood blooms on the suit as you take hits; the tally screen shows your ruined suit.
3. **Persistent crime scene.** Blood, shells, glass and bullet holes stay on the floor for the whole room. The room remembers.
4. **Shoot the room.** Chandeliers fall, mirrors shatter (shards damage enemies), gas lines explode, fish tanks burst, neon signs short out.
5. **Hit-stop + casing physics.** Ejected brass bounces and *piles up* as decals. This is most of the "juice".
6. **The Marker = one free revive per run.** Thematic second chance; the death screen becomes a story beat.
7. **Gold coins as currency.** Berrida's armory (weapons), the Sommelier (upgrades), the Bowery King's man (map reveal).

**Medium + high impact**
8. **Gun kata combo + finishers.** Chain kills within 2.5s; melee kills and room-final kills trigger slow-mo finishers and medal grades.
9. **Gun-fu melee chain.** Whip (stun) → throw (into other enemies / off a balcony) → disarm (take their gun) → knee. Melee kills refund ammo.
10. **Tactical reload cancel.** Reload into a dash or a shot = "gun kata" bonus frames. Makes movement and reloading one skill.
11. **The Mirror Room.** A boss arena of mirrored panels: reflections reveal enemies behind you, and shooting a panel changes the sightline.
12. **Duel rooms.** 1v1 with both sides at 3 hits, music out, no waves. Pure John Wick.
13. **Biomes = the four films.** New York Continental (marble/brass), Osaka (neon + zen garden + rain), Berlin (concrete + the wall), Paris (glass dome + catacombs + Sacré-Cœur steps). Massive variety for the same engine.
14. **Kata challenge rooms.** "Pistol only", "no guns", "12 enemies, 20 seconds" → medals, leaderboards.

**Bigger swings (v2)**
15. **Focus / Baba Yaga meter.** Earned by kills, spent on 3s bullet time. Risk: it can flatten tension — gate it behind medals.
16. **BPM-driven spawns.** Enemy waves land on the beat; the track's drop = the boss room.
17. **Daily run + seed sharing** (hash in URL) and ghost replays of your best run.
18. **Co-op couch/online: John + Winston**, or John + Marcus driving. Big scope, big payoff.
19. **Best-kill GIF/share card** rendered from the replay buffer.
20. **Excommunicated mode:** no coins, no marker, one suit, the whole floor. Pure skill.

---

## 6. Build order (each milestone ends *playable* and *screenshot-verified*)

| # | Milestone | Done when |
|---|---|---|
| **M0** | Skeleton: Vite + TS, fixed-timestep loop, canvas resize, a dot that moves, camera, FPS meter | `npm run dev` runs; `npm test` green; headless screenshot works |
| **M1** | **Gun feel pass** (do this before any content): mouse aim, bullets, muzzle flash, casings, shake, hit-stop, one dummy that dies | 10 seconds of shooting into an empty room feels great on its own |
| **M2** | Room + enemies: 3 archetypes, damage, suit tiers, room-clear → next room, persistent decals | You can clear 3 rooms |
| **M3** | Gun-fu: melee chain, dash i-frames, reload system, ammo economy, weapon pickups | Combat has a rhythm, not just trigger-pulling |
| **M4** | Juice + scoring: light pass, blood, slow-mo, gun-kata combo, medals, tally screen, music | It looks and sounds like the trailer |
| **M5** | Content: 3 biomes × rooms, hub with coins/upgrades, Marker revive, 3 bosses | A full run takes 15–25 min |
| **M6** | Meta: save/persistence, daily seed, difficulties, gamepad, touch, accessibility | Ship candidate |
| **M7** | Ship: build, deploy (GitHub Pages / itch), README, GIF/trailer capture | Link you can send a friend |

**Ritual:** after M1 and every milestone, record/screenshot 15 seconds and judge it out loud.
Feel > features. If it isn't fun with grey boxes, no amount of art fixes it.

---

## 7. Risks

- **Scope creep into an RPG.** Cap v1 at: 1 hub, 3 biomes, ~12 rooms, 6 weapons, 7 enemy types, 3 bosses.
- **Sprite/animation bottleneck.** Mitigated by procedural art + a single 8-direction bake; if it stalls, cut to 4 directions and rotate sprites.
- **Top-down readability.** Mitigated by hard rules: light floor, dark suits, rim light on the player, one accent color per enemy type.
- **Slow-mo overuse** kills tension → make it earned (finishers/medals), not a button.
- **Perf with thousands of decals** → decals live in an offscreen canvas painted once, not as entities.

---

## 8. Decisions I need from you

1. **Which scene is *the* reference?** Paris mirrored Continental (Le Dome), Osaka, Berlin, or a generic Continental? (Changes palette + first biome.)
2. **Structure:** roguelite run-based (recommended — replayable, small content budget) vs. handcrafted campaign vs. endless arcade waves?
3. **Lethality:** Hotline-Miami-ish (3 hits, brutal, fast restarts) or John-Wick-ish (more hits, bloodier, slower)?
4. **Aim:** mouse twin-stick (recommended), 8-direction keyboard-only, or auto-aim assist on by default?
5. **Art:** procedural noir-vector (recommended, zero assets), pixel art, or a CC0 asset pack?
6. **Camera:** locked arena per room (recommended) or one long scrolling floor?
7. **Time budget:** weekend jam, a couple of weeks, or an ongoing project?
8. **Ship target:** GitHub Pages, itch.io, or both?

Answer any subset and I'll start on **M0 + M1** immediately — M1 is the milestone that decides
whether this game is any good.