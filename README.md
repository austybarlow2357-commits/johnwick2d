# BABA YAGA

> *a gun-fu arena, in the shape of a floor plan.*

A top-down twin-stick shooter built from the frame of the **John Wick: Chapter 4**
top-down shootout — marble lobby, brass casings, a floor that remembers every shot.
Everything on screen is drawn by code and every sound is synthesized by the WebAudio
API. **Zero external art or audio assets.**

```
npm install
npm run play      # build if stale, serve, open the browser
```

That is the whole thing. `npm run play` looks for a server already running, builds only
if `src/` is newer than `dist/`, then opens <http://localhost:4173>.

```bash
npm run play -- --dev           # vite dev server, hot reload on save
npm run play -- --seed=BABA     # a run you can replay exactly
npm run play -- --auto          # skip the title card
npm run play -- --port=8080     # somewhere other than 4173
npm run play -- --no-open       # serve without opening a browser
```

The long way round, if you want the pieces:

```
npm run build     # tsc --noEmit && vite build  ->  dist/
npm start         # serve dist/ on http://localhost:4173
npm run dev       # vite dev server with HMR
npm run bot       # headless 300-second playtest, prints what happened
npm run shot      # a screenshot over CDP, for checking the look
```

---

## Controls

| Action | Keyboard / mouse | Gamepad |
| --- | --- | --- |
| Move | `WASD` / arrows | left stick |
| Aim | mouse | right stick |
| Fire | hold left mouse | `RT` |
| Pistol whip | right mouse / `F` | `LT` |
| The Blade, once carried | the whip key: sweep, then slice (`V` in the Job) | `LT` |
| Knee slide (i-frames) | `Shift` / `Space` | `A` |
| Reload | `R` | `X` |
| Swap gun | `Q` | `Y` |
| Pick up gun | `G` | `RB` |
| Focus (bullet time) | hold `E` | hold `B` |
| Pause | `Esc` / `P` | `Start` |
| Mute | `M` | — |
| The Job (3D) | `J` on the title screen | — |
| Difficulty | `1` `2` `3` on the title screen | — |

Touch works too: a virtual stick on the left, aim-and-fire anywhere on the right.

URL params: `?seed=ANYTHING` for a reproducible run, `?auto=1` to skip the title card.

---

## The loop

Rooms are generated from five symmetric layout templates. Clear a room, take what is
lying in it, walk to the door. Six biomes cycle — **The New York Continental
→ Osaka → Berlin → Paris → Venice → The Caravanserai** — each with its own weather
(Venice gets snow, the caravanserai gets blowing sand, and weather is slow going),
and every fifth room is a boss: **THE CLEANER**, who does not miss twice.

Eight enemy archetypes, each a puzzle:

| | |
| --- | --- |
| **rusher** | sprints at you with a knife. Kill him at range or eat him. |
| **flanker** | runs the long way round. Watch your periphery. |
| **gunner** | stands off and shoots. The baseline. |
| **shotgunner** | closes distance, then shouts. |
| **shield** | a frontal plate. Only hurts from the side or behind. |
| **sniper** | telegraphs a line, then commits to it. |
| **brute** | big, slow, hits like a car. |
| **the Cleaner** | boss. Shotgun, discipline, no mercy. |

Systems that matter:

- **Blood is the health bar.** No numeric suit meter — the suit tears and shows it.
- **Gun kata.** Kills inside a window chain a combo multiplier. Chained kills pay more.
- **Knee slide** gives i-frames. It is also how you cross a sniper's line.
- **Focus** is bullet time; it drains a bar and ducks the music.
- **Marker** — one revive per run, spent like a favour called in.
- **Daisy**, the corgi, is a pickup. She is also a distraction.
- **The floor remembers.** Blood, brass and bullet holes are baked into a per-room
  decal layer and stay until the room is left.
- **THE BLADE rides the belt.** A wraith drops it; once it is out, the whip button
  sweeps the crowd and slices the answer. Both runs keep it.
- **The room keeps the clock.** The HUD counts how long the room has been his problem,
  ROOM CLEAR names the room and the time, and a room that waves shows WAVE n/m.
- **The kill feed.** The last names that fell ride the corner of the screen in both
  runs, and age out after three seconds.
- **Damage floats.** Every hit lifts its number off the enemy — gold for the rifle,
  orange for steel — and the wounded elites (shield, brute, shotgunner) carry a bar
  over the head.
- **The gilded room** is rare: gold dust in the air, a richer clock line, and a trophy
  for surviving it.
- **THE TONIC** is heavy hands on a timer. Dash leaves ghosts. Trophies are remembered
  forever and call out once.
- **Parry.** The blade answers lead: a swing during an enemy's shot knocks it aside,
  counts the parry, and the thimble counts it double.
- **Espresso.** Fast hands on a timer — the cup steams, the dash echoes tint, and the
  gunner's sidearm drops ride the katana's runs.
- **Daisy.** The dog is inside: she walks the rooms, bites the hosts, and leaves paw
  prints. One bark turns a room around, and the ledger counts every one.
- **THE SHOP DOG.** On the title screen, a corgi walks the edge — the shop has a dog.

### What you find

There is no upgrade menu. Everything comes off the floor:

- **Guns.** Five of them, from the Pipergun 9mm to the Maximum Uzi. A better one
  appears every other room, and some men drop what they were carrying.
- **Mods.** Ten attachments across six slots — speed loader, extended mag, drum mag,
  compensator, muzzle brake, suppressor, red dot, apierce piercer, hollow points,
  weighted grip. Fitting one onto a full gun swaps whatever was in that slot, so
  nothing is ever wasted. Every stat is recomputed from the fittings each shot.
- **Gear.** A better suit, ballistic lining, flat soles, a double espresso, his watch,
  a shooting glove, a second marker, Daisy.
- A cleared room also opens its door: a lit ring on the floor. Stand in it.

---

## THE JOB (3D, in Unity)

The title screen offers two doors. **THE RUN** is the shooter above. **THE JOB** is the
same night, rebuilt as a real first-person walk through the building — in Unity.

- `unity/` is a Unity 6 (6000.0.85f2) project. One scene, one `JobGame` component:
  three rooms with walls, door gaps, furniture and chandeliers, built in code from the
  same palette the 2D game draws with (`unity/Assets/Scripts/Rooms.cs`).
- You walk it on foot: WASD against the yaw, mouse for the eyes, Shift to dash.
  The rifle is hitscan with a six-round magazine, tracers, muzzle light and blood.
- The hosts come in through the doors in five waves — rushers, gunners, brutes — and
  **Daisy is inside**, working the rooms on her own: chases, bites, kills on her own
  score. The end screen counts your kills and hers separately.
- Six hearts, one magazine of six, `R` to reload, click to take the mouse, `Q` back
  to the lobby. Your best score persists (`jobBest`, through the page's localStorage).
- The same polish rides over: the kill feed under the ledger, multi-kill callouts,
  THE TONIC on a countdown, dash ghosts, blade streaks, damage numbers off the hit,
  and the wounded elites' bars over their heads.
- `Assets/Plugins/Bridge.jslib` is the wire: every frame the build publishes its state
  as JSON to `window.__job`, which is how the tests (and the screenshot harness) watch
  a WebGL page.

To rebuild it (needs the Unity editor installed):

```
"<Unity editor>/Editor/Unity.exe" -batchmode -quit -projectPath unity \
  -executeMethod BuildJob.Run
```

That writes the WebGL build into `public/unity/`, which vite copies into `dist/unity/`.
The title screen's THE JOB button checks for `./unity/` and walks over to it; when the
build is not there, it falls back to the three.js cutaway below.

### THE JOB, the three.js fallback

Without a Unity build, THE JOB is the same night rendered by three.js in the page: the
actual rooms of your current run, generated from the same seed, laid side by side as one
long cutaway on a night street. You are outside, on the pavement, with a rifle and the
whole facade in one glance.

- The hosts come in through the doors in waves; put them down through the open fronts.
- Rounds keep going through whoever stands behind the first man — gun kata, at distance.
- **Daisy is inside.** She works the rooms on her own: chases, bites, kills on her own
  score. The end screen counts your kills and hers separately.
- Five waves, six hearts, one magazine of six. `R` to reload, `Esc` back to the lobby.
- Your best score persists between runs (`continental-job-best`).

It is the whole game in a different lens — same rooms, same enemies, same dog — rendered
by the same `drawHumanoid()` code, flattened into billboards. The 3D layer is a second
canvas under the HUD canvas; the HUD is one transparent 2D layer on top of it.

---

## Layout

```
src/
  core/       math (seeded RNG, damping), input, camera, synthesized audio
  data/       palette + biomes + enemy definitions
  game/       types, weapons, roomgen, physics, fx, the Game class, snipe (THE JOB)
  render/     props (baked floors), characters, decals, lighting
unity/
  Assets/Scripts/   Rooms, PlayerFPS, Host, Daisy, Rifle, Hud, JobGame, Bridge
  Assets/Plugins/   Bridge.jslib — the JSON/localStorage wire to the page
  Assets/Editor/    BuildJob.cs — scene + WebGL build into public/unity
tools/
  serve.mjs   zero-dependency static server for dist/
  shot.mjs    headless Chrome via CDP: screenshot, JS eval, error probe
```

`window.__game` is exposed at runtime, and `window.__errors` collects runtime errors —
which is how the screenshot harness doubles as a smoke test:

```
node tools/shot.mjs "?auto=1&seed=QQ" combat.png 1600 900 2500 "<js to eval>"
```

The last argument is evaluated in the page before the capture, so a frame can be staged
(spawn enemies, hold the trigger, force a room) and the run's fps, state and errors come
back on stdout. No puppeteer, no Playwright — raw CDP over a `WebSocket`, and the child
process is `SIGKILL`ed at the end so it can never hang.

---

## Notes on the implementation

- **2D, deliberately — with one 3D exception.** The reference shot *is* a floor plan.
  2D gives exact hit detection and a fast iterate-and-look loop. THE JOB is the
  exception: a three.js cutaway of the real rooms, with the characters and props
  rebuilt from the same data. The renderer is isolated behind `draw()` so the 3D
  layer never touches the shooter's frame.
- **Fake height.** Props and characters are drawn as a footprint plus an extruded top
  face with a projected shadow — enough to read as volume from above.
- **Lighting** is a darkness layer with lights punched out of it (`destination-out`),
  plus an additive bloom pass. Both are clipped to the visible slice of the room, and
  bloom uses cached radial sprites rather than per-frame gradients. Fill rate is the
  budget; that's what keeps it smooth with 15 enemies and a screen full of tracers.
- **Music** is a score, not a loop: a sparse minor piano ostinato over a slow string
  pad and a heartbeat pulse, at 76bpm, scheduled over the same audio graph as the SFX.
  A combat layer (rim taps, low plucks) swells in only while the room is fighting, and
  bullet time ducks and lowpasses the whole graph for free.
- **Gunshots** are three layers each — the supersonic crack, the body of the note in
  the room, and the boom in the chest — plus a mechanical click. The suppressor kills
  the crack and halves the rest, which is why a suppressed gun feels quiet, not weak.
## The school build

One file, no server:

```
npm run build:single   # writes BABA-YAGA.html (everything inlined)
```

Email it, drop it on a USB stick, or open it straight from
Downloads — it runs from `file://` with zero network. Gamepad works too
(USB or Bluetooth) on top of keyboard+mouse.

## Play it online

**https://austybarlow2357-commits.github.io/johnwick2d/**

Every push to `main` rebuilds and redeploys the site automatically
(see `.github/workflows/deploy.yml`).
