using System.Collections.Generic;
using System.Text;
using UnityEngine;

/// <summary>
/// THE JOB, in Unity: five waves of hosts through the doors of three rooms
/// you can walk, Daisy doing her rounds inside, the rifle with one in the
/// chamber — and the ledger on the end screen that counts your kills and
/// her kills separately. One MonoBehaviour; the build script puts it in a
/// scene and everything else assembles itself.
/// </summary>
public class JobGame : MonoBehaviour
{
  public static string phase = "intro";
  public static bool locked;

  public Rooms rooms;
  public PlayerFPS player;
  public Rifle rifle;
  public Blade blade;
  public Daisy daisy;
  public Hud hud;
  public readonly List<Host> hosts = new List<Host>();

  /** Owns THE BLADE: a wraith carried it here, and now it rides the belt. */
  public bool hasBlade;
  /** The probe flag: the blade's arc explains itself on the console. */
  public bool traceOn;

  public int wave, kills, daisyKills, score, combo, maxCombo;
  public float comboT, introT, gapT, spawnT, flickT;
  public int streakN;
  public float streakT;
  public string best = "0";

  /// <summary>Multi-kill callouts, zero-based from the double.</summary>
  static readonly string[] STREAK_TITLES =
    { "DOUBLE KILL", "TRIPLE KILL", "QUAD KILL", "RAMPAGE", "OVERKILL", "GODLIKE", "LEGENDARY" };

  readonly List<Host.Kind> spawnQueue = new List<Host.Kind>();
  bool lobbyFirst;
  class Dec { public GameObject go; public float t; }
  readonly List<Dec> decals = new List<Dec>();
  readonly List<Ghost> ghosts = new List<Ghost>();
  class Ghost { public GameObject go; public float t; }
  readonly List<Floater> floaters = new List<Floater>();
  class Floater { public GameObject go; public TextMesh tm; public float t; }
  readonly List<Bar> bars = new List<Bar>();
  class Bar { public GameObject go; public Host h; }
  /** The blade's light, for the specs' eyes. */
  public int bladeArcs;
  readonly StringBuilder sb = new StringBuilder(256);

  public int playerRoom { get { return Rooms.RoomOf(player.pos.x); } }

  void Awake()
  {
    rooms = new Rooms().Build(1337);

    var camGo = new GameObject("cam");
    camGo.tag = "MainCamera";
    var cam = camGo.AddComponent<Camera>();
    cam.nearClipPlane = 0.1f;
    cam.farClipPlane = 600;
    cam.fieldOfView = 74;
    cam.backgroundColor = Rooms.Hex("#0a0c14");
    cam.clearFlags = CameraClearFlags.SolidColor;

    player = camGo.AddComponent<PlayerFPS>();
    player.cam = cam;
    player.rooms = rooms;
    player.game = this;
    player.pos = new Vector3(Rooms.RoomCenterX(0), PlayerFPS.Eye, Rooms.D * 0.5f);
    player.yaw = 90;
    player.pitch = 0;
    player.hp = player.maxHp = 6;
    // The camera starts on the head — the intro banner plays over the lobby.
    player.cam.transform.SetPositionAndRotation(
      new Vector3(player.pos.x, PlayerFPS.Eye, player.pos.z),
      Quaternion.Euler(0, 90, 0));

    rifle = new GameObject("rifle").AddComponent<Rifle>();
    rifle.player = player;
    rifle.game = this;
    rifle.rooms = rooms;

    blade = new GameObject("blade").AddComponent<Blade>();
    blade.player = player;
    blade.game = this;

    daisy = new GameObject("daisy").AddComponent<Daisy>();
    daisy.rooms = rooms;
    daisy.game = this;
    daisy.Setup();

    hud = new GameObject("hudroot").AddComponent<Hud>();
    hud.Build();

    best = Bridge.Load("jobBest");
    if (string.IsNullOrEmpty(best)) best = "0";
    LoadAch();

    phase = "intro";
    introT = 2.4f;
    wave = 0;
    hud.Banner("THE JOB", "five waves — walk the rooms — daisy is inside");
  }

  readonly HashSet<string> warned = new HashSet<string>();

  // The trophy shelf, shared with the 2D run through one localStorage key.
  readonly HashSet<string> ach = new HashSet<string>();

  void LoadAch()
  {
    string raw = Bridge.Load("baba-yaga-ach");
    foreach (var part in raw.Split('"'))
      if (part.Length > 0 && part != "[" && part != "]" && part != ",") ach.Add(part);
  }

  void Unlock(string id)
  {
    if (ach.Contains(id)) return;
    ach.Add(id);
    var sb = new System.Text.StringBuilder("[");
    bool first = true;
    foreach (var a in ach)
    {
      if (!first) sb.Append(",");
      sb.Append("\"").Append(a).Append("\"");
      first = false;
    }
    sb.Append("]");
    Bridge.Store("baba-yaga-ach", sb.ToString());
  }

  /// <summary>Run one subsystem's update; a throw logs once and the loop lives.</summary>
  void Tick(string who, System.Action act)
  {
    try { act(); }
    catch (System.Exception e)
    {
      if (warned.Add(who)) Debug.Log("JOB WARN " + who + ": " + e);
    }
  }

  void Update()
  {
    float dt = Mathf.Min(Time.deltaTime, 0.05f);
    locked = Screen.lockCursor;
    // On a touch device the stick IS the mouse: pointer lock would eat the
    // touch stream, so the game runs unlocked and the FIRE button shoots.
    if (!locked && !TouchInput.IsTouch && Input.GetMouseButtonDown(0)) Screen.lockCursor = true;

    hud.Flash(player != null ? player.hurtT / 0.35f * 0.4f : 0);
    hud.ShowResume(phase == "play" && !locked);
    hud.Tick(dt);

    flickT += dt;
    for (int i = 0; i < rooms.lamps.Count; i++)
      rooms.lamps[i].intensity = rooms.lampBase[i] * (0.94f + 0.06f * Mathf.Sin(flickT * 11 + i * 2.1f));

    for (int i = decals.Count - 1; i >= 0; i--)
    {
      var d = decals[i];
      d.t += dt;
      if (d.t > 6) { Destroy(d.go); decals.RemoveAt(i); }
      else if (d.t > 5) d.go.transform.localScale = new Vector3(4 * (6 - d.t), 0.12f, 4 * (6 - d.t));
    }

    // The dash echoes fade out behind him.
    for (int i = ghosts.Count - 1; i >= 0; i--)
    {
      var gh = ghosts[i];
      gh.t += dt;
      if (gh.t > 0.24f) { Destroy(gh.go); ghosts.RemoveAt(i); }
    }

    // The damage numbers rise and fade, always facing the camera — the 3D
    // twin of the 2D floating numbers.
    for (int i = floaters.Count - 1; i >= 0; i--)
    {
      var f = floaters[i];
      f.t += dt;
      if (f.t > 0.75f) { Destroy(f.go); floaters.RemoveAt(i); continue; }
      f.go.transform.position += Vector3.up * 1.5f * dt;
      var c = f.tm.color;
      f.tm.color = new Color(c.r, c.g, c.b, Mathf.Clamp01(1f - f.t / 0.75f));
      if (player.cam) f.go.transform.rotation = player.cam.transform.rotation;
    }

    UpdateBars();

    if (phase == "intro")
    {
      introT -= dt;
      if (introT <= 0) { phase = "play"; StartWave(0); }
    }
    else if (phase == "play")
    {
      // Each subsystem guarded: one bad frame logs once and the loop lives,
      // instead of an exception killing the whole update and freezing the game.
      Tick("player", () => player.Update0(dt, locked || TouchInput.IsTouch));
      Tick("rifle", () => rifle.Update0(dt));
      Tick("blade", () => blade.Update0(dt));
      Tick("daisy", () => daisy.Update0(dt));
      for (int i = hosts.Count - 1; i >= 0; i--) { int k = i; Tick("host" + k, () => hosts[k].Update0(dt)); if (hosts[k].Gone) hosts.RemoveAt(k); }

      // The hand answers with whatever is in it: the rifle fires, the blade
      // sweeps — and the right hand always gets the slice.
      bool aimed = locked || TouchInput.IsTouch;
      bool firePressed = Input.GetMouseButtonDown(0) || TouchInput.Flag("fire");
      if (blade.equipped)
      {
        if (firePressed && aimed) blade.Sweep();
        if ((Input.GetMouseButtonDown(1) || TouchInput.Flag("slice")) && aimed) blade.Slice();
      }
      else if (firePressed && aimed) rifle.TryFire();
      if (Input.GetKeyDown(KeyCode.R) || TouchInput.Flag("reload")) rifle.Reload();
      // THE TICA: the sidearm fires alongside the rifle — a quick double-tap.
      if (player.hasSidearm && !blade.equipped && firePressed && aimed) rifle.TryFireSide();
      // V — and the BLADE button on a phone — puts the steel back in the hand.
      if ((Input.GetKeyDown(KeyCode.V) || TouchInput.Flag("blade")) && hasBlade && aimed)
      {
        blade.Toggle();
        hud.Callout(blade.equipped ? "THE BLADE" : "THE RIFLE");
      }
      // Test hook: the page sets __tf_getblade and the steel lands at his feet.
      if (TouchInput.Flag("getblade")) DropPickup(player.pos, "blade");
      // Test hook: the probe flag makes the blade's arc explain itself.
      if (TouchInput.Flag("~trace")) traceOn = true;
      // Test hook: the page sets __tf_hostat and a rusher drops in right in
      // front of the player — the blade's test cannot spend it chasing one
      // across three rooms while Daisy mows the field.
      if (TouchInput.Flag("~hostat"))
      {
        var hg = new GameObject("host");
        var nh = hg.AddComponent<Host>();
        nh.player = player;
        nh.rooms = rooms;
        nh.game = this;
        float sy = Mathf.Sin(player.yaw * Mathf.Deg2Rad), cy = Mathf.Cos(player.yaw * Mathf.Deg2Rad);
        nh.Setup(Host.Kind.Rusher, player.pos + new Vector3(sy, 0, cy) * 4.2f, Random.Range(0, 99));
        nh.hp = nh.maxHp = 6;
        nh.speed = 0;
        hosts.Add(nh);
      }
      // Test hook: the gunner's gun — a sidearm lands at his feet.
      if (TouchInput.Flag("~sidearm")) DropPickup(player.pos, "sidearm");
      // Test hook: the espresso cup lands at his feet.
      if (TouchInput.Flag("~espresso")) DropPickup(player.pos, "espresso");

      if (spawnQueue.Count > 0)
      {
        spawnT -= dt;
        if (spawnT <= 0) { SpawnNext(); spawnT = 0.85f; }
      }
      else if (AllDown())
      {
        gapT -= dt;
        if (gapT <= 0)
        {
          if (wave >= 4) End("JOB COMPLETE");
          else
          {
            score += 250;
            player.hp = Mathf.Min(player.maxHp, player.hp + 1);
            hud.Banner("WAVE " + (wave + 1) + " CLEAR", "+250 — the suit mends itself");
            StartWave(wave + 1);
          }
          gapT = 1.6f;
        }
      }

      comboT -= dt;
      if (comboT <= 0) combo = 0;
      if (streakT > 0)
      {
        streakT -= dt;
        if (streakT <= 0) streakN = 0;
      }
      // Test hook: the page sets __tf_streak and the two nearest hosts go
      // down back-to-back — the callout fires without anybody having to aim.
      // Read-and-clear, exactly like the touch flags.
      if (TouchInput.Flag("streak"))
      {
        Host first = null, second = null;
        float fd = 1e9f, sd = 1e9f;
        foreach (var h in hosts)
        {
          if (!h.alive) continue;
          float d = (h.pos.x - player.pos.x) * (h.pos.x - player.pos.x)
                  + (h.pos.z - player.pos.z) * (h.pos.z - player.pos.z);
          if (d < fd) { sd = fd; second = first; fd = d; first = h; }
          else if (d < sd) { sd = d; second = h; }
        }
        if (first != null) KillHost(first, false);
        if (second != null) KillHost(second, false);
      }
      // Test hook: the page sets __tf_tonic and a bottle lands at his feet.
      if (TouchInput.Flag("tonic")) DropPickup(player.pos, "tonic");
      // Test hook: the page sets __tf_dmg and a damage number floats up.
      if (TouchInput.Flag("dmg"))
        SpawnFloater(player.pos + player.cam.transform.forward * 4 + Vector3.up * 1.6f, 42, false);
      // Test hook: the page sets __tf_bar and a wounded brute walks in —
      // the elite bar rides over his head.
      if (TouchInput.Flag("bar"))
      {
        var go = new GameObject("host");
        var h = go.AddComponent<Host>();
        h.player = player;
        h.rooms = rooms;
        h.game = this;
        h.Setup(Host.Kind.Brute, player.pos + player.cam.transform.forward * 5, 7);
        h.hp = 4;
        hosts.Add(h);
      }
      UpdatePickups(dt);
      hud.Tonic(player.tonicT);
      hud.Espresso(player.espressoT);
      if (player.hp <= 0) End("YOU WENT DOWN");
    }
    else if (phase == "over")
    {
      if (Input.GetKeyDown(KeyCode.R)) ReloadPage();
    }

    if ((Input.GetKeyDown(KeyCode.Q) || TouchInput.Flag("swap")) && !locked) Back();

    hud.SetHp(Mathf.Max(0, player.hp));
    if (blade.equipped) hud.SetBlade();
    else hud.SetMag(rifle.mag, rifle.reloadT > 0);
    hud.SetLedger(score, best, wave + 1, kills, combo);
    Publish();
  }

  bool AllDown()
  {
    foreach (var h in hosts) if (h.alive) return false;
    return true;
  }

  void Back()
  {
#if UNITY_WEBGL
    Application.ExternalEval("location.href='../'");
#else
    Debug.Log("back to the lobby");
#endif
  }

  void ReloadPage()
  {
#if UNITY_WEBGL
    Application.ExternalEval("location.reload()");
#else
    UnityEngine.SceneManagement.SceneManager.LoadScene(0);
#endif
  }

  void StartWave(int w)
  {
    wave = w;
    int n = new[] { 4, 5, 6, 8, 10 }[w];
    spawnQueue.Clear();
    for (int i = 0; i < n; i++)
    {
      Host.Kind k;
      if (w == 0) k = Host.Kind.Rusher;
      else if (w == 1) k = i % 4 == 3 ? Host.Kind.Gunner : Host.Kind.Rusher;
      else if (w == 2) k = i % 6 == 5 ? Host.Kind.Sentinel : (i % 5 == 4 ? Host.Kind.Brute : (i % 4 == 3 ? Host.Kind.Wraith : (i % 3 == 2 ? Host.Kind.Gunner : Host.Kind.Rusher)));
      else k = i % 7 == 6 ? Host.Kind.Sentinel : (i % 6 == 5 ? Host.Kind.Wraith : (i % 6 == 4 ? Host.Kind.Brute : (i % 3 == 1 ? Host.Kind.Gunner : Host.Kind.Rusher)));
      spawnQueue.Add(k);
    }
    spawnT = 0.4f;
    gapT = 1.6f;
    lobbyFirst = true;
    if (w > 0)
      hud.Banner("WAVE " + (w + 1) + " / 5",
        w == 1 ? "hooded ones come — they carry steel"
        : w >= 3 ? "they are not asking twice"
        : "more coming through the doors");
  }

  void SpawnNext()
  {
    var k = spawnQueue[0];
    spawnQueue.RemoveAt(0);
    // The first host of every wave is already inside; the rest come in off
    // the street through the doors.
    var sp = lobbyFirst
      ? rooms.lobbySpawn
      : rooms.spawns[Random.Range(0, rooms.spawns.Count)] + Vector3.back * 10;
    lobbyFirst = false;
    var go = new GameObject("host");
    var h = go.AddComponent<Host>();
    h.player = player;
    h.rooms = rooms;
    h.game = this;
    h.Setup(k, sp, Random.Range(0, 99));
    hosts.Add(h);
  }

  public void KillHost(Host h, bool daisyHit)
  {
    // The shelf is shared between modes: THE JOB's kills count for it too.
    Unlock("first-blood");
    // The kill feed: the name that fell, newest on top — the same corner
    // the 2D run keeps its ledger in.
    hud.Feed(daisyHit ? "DAISY" : h.kind.ToString().ToUpperInvariant());
    if (daisyHit)
    {
      daisyKills++;
      score += 60;
      // The dog earns his own shelf, inside the job too.
      Unlock("daisy");
    }
    else
    {
      combo++;
      comboT = 2.5f;
      maxCombo = Mathf.Max(maxCombo, combo);
      score += 100 * Mathf.Min(combo, 8);
      kills++;
      // The same callouts as the 2D run: back-to-back kills announce themselves.
      streakN = streakT > 0 ? streakN + 1 : 1;
      streakT = 2.5f;
      if (streakN >= 2)
      {
        hud.Callout(STREAK_TITLES[Mathf.Min(streakN - 2, STREAK_TITLES.Length - 1)]);
        Unlock("double");
      }
    }
    // Bank the ledger now: a run cut short by a page reload still counts.
    int b2;
    int.TryParse(best, out b2);
    if (score > b2)
    {
      best = score.ToString();
      Bridge.Store("jobBest", best);
      Bridge.Store("jobBestLatest", best);
    }
    // The floor is stocked kill by kill, the same as the 2D run. And the
    // hooded ones carry steel: a wraith drops THE BLADE the first time.
    float roll = Random.value;
    if (h.kind == Host.Kind.Wraith && !hasBlade) DropPickup(h.pos, "blade");
    // The gunner's gun: a sidearm drops for the belt, the same as the 2D run.
    else if (h.kind == Host.Kind.Gunner && !player.hasSidearm) DropPickup(h.pos, "sidearm");
    // The espresso cup drops for the quick, the same as the 2D run.
    else if (roll < 0.25f && roll >= 0.15f) DropPickup(h.pos, "espresso");
    else if (roll < 0.3f) DropPickup(h.pos, "health");
    else if (roll < 0.4f) DropPickup(h.pos, "tonic");
  }

  class Pickup { public GameObject go; public string kind; public Vector3 at; public float t; }
  readonly List<Pickup> pickups = new List<Pickup>();

  void DropPickup(Vector3 at, string kind)
  {
    // The blade is a long thin thing, not a bottle: steel on the floor.
    var go = GameObject.CreatePrimitive(
      kind == "health" || kind == "blade" ? PrimitiveType.Cube : PrimitiveType.Capsule);
    go.transform.localScale = kind == "health" ? Vector3.one * 0.55f
      : kind == "blade" ? new Vector3(0.16f, 0.16f, 2.2f)
      : new Vector3(0.42f, 0.6f, 0.42f);
    go.GetComponent<MeshRenderer>().sharedMaterial =
      kind == "health" ? Rooms.Mat(Rooms.Hex("#c94a4a"), true, 1.6f)
      : kind == "blade" ? Rooms.Mat(Rooms.Hex("#dfe8f6"), true, 1.1f)
      : Rooms.Mat(Rooms.Hex("#f2d98a"), true, 1.6f);
    Destroy(go.GetComponent<Collider>());
    var at2 = at + Vector3.up * 0.9f;
    go.transform.position = at2;
    pickups.Add(new Pickup { go = go, kind = kind, at = at2, t = Random.Range(0, 6.28f) });
  }

  void UpdatePickups(float dt)
  {
    for (int i = pickups.Count - 1; i >= 0; i--)
    {
      var pk = pickups[i];
      pk.t += dt;
      pk.go.transform.position = pk.at + Vector3.up * (Mathf.Sin(pk.t * 3f) * 0.14f);
      pk.go.transform.Rotate(0, 100f * dt, 0);
      bool taken =
        Vector3.Distance(pk.go.transform.position, player.pos + Vector3.up * 1.5f) < 2.2f;
      if (taken)
      {
        if (pk.kind == "health")
        {
          player.hp = Mathf.Min(player.maxHp, player.hp + 2);
          hud.Callout("+2 SUIT");
        }
        else if (pk.kind == "blade")
        {
          // The first blade rides the belt and comes out of the scabbard;
          // a second one is just score, the same as the 2D run.
          if (!hasBlade)
          {
            hasBlade = true;
            blade.Equip();
            hud.Callout("THE BLADE");
          }
          else
          {
            score += 250;
            hud.Callout("ANOTHER EDGE");
          }
        }
        else if (pk.kind == "sidearm")
        {
          // The sidearm rides the belt; a second one is just score.
          if (!player.hasSidearm)
          {
            player.hasSidearm = true;
            player.sideAmmo = 2;
            hud.Callout("THE TICA");
          }
          else
          {
            score += 250;
            hud.Callout("ANOTHER GUN");
          }
        }
        else if (pk.kind == "espresso")
        {
          // The espresso: fast hands on a clock, stacking to twice as long.
          player.espressoT = Mathf.Min(24f, player.espressoT + 12f);
          hud.Callout("THE ESPRESSO");
        }
        else
        {
          player.tonicT = 8f;
          hud.Callout("THE TONIC");
        }
        hud.SetHp(player.hp);
      }
      if (taken || pk.t > 26f) { Destroy(pk.go); pickups.RemoveAt(i); }
    }
  }

  public void Decal(Vector3 p)
  {
    var go = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    go.transform.position = new Vector3(p.x, 0.32f, p.z);
    go.transform.localScale = new Vector3(4, 0.12f, 4);
    go.GetComponent<MeshRenderer>().sharedMaterial = Rooms.Mat(Rooms.Hex("#4a1218"));
    Destroy(go.GetComponent<Collider>());
    decals.Add(new Dec { go = go, t = 0 });
  }

  /// <summary>The dash echo: a stretched oval along the dash line, fading
  /// out behind him. The 3D twin of the 2D suit's ghosts.</summary>
  public void SpawnGhost(Vector3 at, float yawDeg)
  {
    var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    go.transform.position = new Vector3(at.x, 1.2f, at.z);
    go.transform.localScale = new Vector3(2.2f, 1.4f, 1.1f);
    go.transform.rotation = Quaternion.Euler(0, yawDeg, 0);
    var mat = Rooms.Mat(Rooms.Hex("#e8b54a"), true, 0.6f);
    go.GetComponent<MeshRenderer>().sharedMaterial = mat;
    Destroy(go.GetComponent<Collider>());
    ghosts.Add(new Ghost { go = go, t = 0 });
  }

  /// <summary>A damage number: it rides the hit, rises, and fades — the 3D
  /// twin of the 2D floating numbers. Gold for the rifle, orange for the blade.</summary>
  public void SpawnFloater(Vector3 at, int dmg, bool melee)
  {
    var go = new GameObject("floater", typeof(TextMesh));
    go.transform.position = at + new Vector3(Random.Range(-0.35f, 0.35f), 0, 0);
    var tm = go.GetComponent<TextMesh>();
    tm.font = Hud.F();
    tm.text = dmg.ToString();
    tm.characterSize = dmg >= 4 ? 0.055f : 0.04f;
    tm.color = melee ? Rooms.Hex("#ff9a5a") : Rooms.Hex("#ffd36a");
    tm.anchor = TextAnchor.MiddleCenter;
    tm.alignment = TextAlignment.Center;
    floaters.Add(new Floater { go = go, tm = tm, t = 0 });
    if (floaters.Count > 24) { Destroy(floaters[0].go); floaters.RemoveAt(0); }
  }

  /// <summary>The wounded elites carry a bar over the head: the sentinel and
  /// the brute. The 3D twin of the 2D elite bar — it shrinks with the blood
  /// loss and always faces the camera.</summary>
  void UpdateBars()
  {
    foreach (var h in hosts)
    {
      bool want = h.alive && h.maxHp >= 5 && h.hp > 0 && h.hp < h.maxHp;
      Bar have = null;
      foreach (var b in bars) if (b.h == h) { have = b; break; }
      if (want && have == null)
      {
        var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
        go.GetComponent<MeshRenderer>().sharedMaterial = Rooms.Mat(Rooms.Hex("#c94a4a"), true, 1.8f);
        Destroy(go.GetComponent<Collider>());
        have = new Bar { go = go, h = h };
        bars.Add(have);
      }
      else if (!want && have != null)
      {
        Destroy(have.go);
        bars.Remove(have);
      }
    }
    foreach (var b in bars)
    {
      if (!b.h.alive) continue;
      float frac = Mathf.Clamp01((float)b.h.hp / b.h.maxHp);
      b.go.transform.position = b.h.pos + Vector3.up * 3.4f;
      b.go.transform.localScale = new Vector3(Mathf.Max(0.05f, 1.7f * frac), 0.14f, 0.14f);
      if (player.cam) b.go.transform.rotation = player.cam.transform.rotation;
    }
  }

  /// <summary>The blade's light: a stretched steel streak where the swing
  /// lands, fading as the light goes. The 3D twin of the 2D crescent.</summary>
  public void SpawnBladeArc(Vector3 at, float yawDeg)
  {
    var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    go.transform.position = new Vector3(at.x, 1.4f, at.z);
    go.transform.localScale = new Vector3(0.5f, 0.22f, 3.4f);
    go.transform.rotation = Quaternion.Euler(0, yawDeg, 0);
    var mat = Rooms.Mat(Rooms.Hex("#dfe8f6"), true, 1f);
    go.GetComponent<MeshRenderer>().sharedMaterial = mat;
    Destroy(go.GetComponent<Collider>());
    ghosts.Add(new Ghost { go = go, t = 0 });
    bladeArcs++;
  }

  void End(string title)
  {
    phase = "over";
    int total = score;
    int b;
    int.TryParse(best, out b);
    if (total > b) { best = total.ToString(); Bridge.Store("jobBest", best); }
    // The page reads jobBest directly too (the specs probe it after reload).
    Bridge.Store("jobBestLatest", best);
    hud.End(title,
      "SCORE " + score + "\nBEST " + best + "\nWAVES " + (wave + 1) + " / 5"
      + "\nYOUR KILLS " + kills + "\nDAISY'S KILLS " + daisyKills
      + "\nBARKS " + hud.barks
      + "\nBEST GUN KATA ×" + Mathf.Max(1, maxCombo),
      "Q — THE LOBBY  ·  R — RUN IT AGAIN");
  }

  void Publish()
  {
    sb.Length = 0;
    sb.Append("{\"phase\":\"").Append(phase).Append("\",\"locked\":").Append(locked ? "true" : "false");
    sb.Append(",\"mv\":").Append(player.lastMove.magnitude.ToString("F2", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"mvf\":").Append(player.lastMove.y.ToString("F2", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"wave\":").Append(wave + 1).Append(",\"kills\":").Append(kills);
    sb.Append(",\"daisyKills\":").Append(daisyKills).Append(",\"score\":").Append(score);
    sb.Append(",\"hp\":").Append(player.hp).Append(",\"mag\":").Append(rifle.mag);
    sb.Append(",\"hasBlade\":").Append(hasBlade ? "true" : "false");
    sb.Append(",\"sidearm\":").Append(player.hasSidearm ? "true" : "false");
    sb.Append(",\"sideAmmo\":").Append(player.sideAmmo);
    sb.Append(",\"espressoT\":").Append(player.espressoT.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"bladed\":").Append(blade.equipped ? "true" : "false");
    sb.Append(",\"combo\":").Append(combo).Append(",\"streakN\":").Append(streakN)
      .Append(",\"tonicT\":").Append(player.tonicT.ToString("F1", System.Globalization.CultureInfo.InvariantCulture))
      .Append(",\"best\":\"").Append(best).Append("\"");
    sb.Append(",\"px\":").Append(player.pos.x.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"pz\":").Append(player.pos.z.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"yaw\":").Append(player.yaw.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"pitch\":").Append(player.pitch.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    int alive = 0;
    foreach (var h in hosts) if (h.alive) alive++;
    sb.Append(",\"enemies\":").Append(alive);
    sb.Append(",\"ghosts\":").Append(ghosts.Count);
    sb.Append(",\"floaters\":").Append(floaters.Count);
    sb.Append(",\"bars\":").Append(bars.Count);
    sb.Append(",\"bladeArcs\":").Append(bladeArcs);
    // The kill feed as the specs read it: newest first, pipe-separated.
    sb.Append(",\"feed\":\"").Append(hud.FeedJoined()).Append('\"');
    // A compact census of every living host, for the specs' eyes.
    sb.Append(",\"hosts\":[");
    bool first = true;
    foreach (var h in hosts)
    {
      if (!h.alive) continue;
      if (!first) sb.Append(',');
      first = false;
      sb.Append('{');
      sb.Append("\"x\":").Append(h.pos.x.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
      sb.Append(",\"z\":").Append(h.pos.z.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
      sb.Append(",\"s\":\"").Append(h.state).Append('"');
      sb.Append('}');
    }
    sb.Append(']');
    sb.Append(",\"daisyX\":").Append(daisy.pos.x.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    sb.Append(",\"daisyZ\":").Append(daisy.pos.z.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    // The nearest living host, so the page can steer the camera at it.
    Host nearest = null;
    float nd = 1e9f;
    foreach (var h in hosts)
    {
      if (!h.alive) continue;
      float d = (h.pos.x - player.pos.x) * (h.pos.x - player.pos.x)
              + (h.pos.z - player.pos.z) * (h.pos.z - player.pos.z);
      if (d < nd) { nd = d; nearest = h; }
    }
    if (nearest != null)
    {
      sb.Append(",\"hostX\":").Append(nearest.pos.x.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
      sb.Append(",\"hostZ\":").Append(nearest.pos.z.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
      // Floor distance — the page steers and measures on the floor, the way
      // the blade's own arc does.
      float ndx = nearest.pos.x - player.pos.x, ndz = nearest.pos.z - player.pos.z;
      float hd = Mathf.Sqrt(ndx * ndx + ndz * ndz);
      float hhp = nearest.hp;
      sb.Append(",\"hostD\":").Append(hd.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
      sb.Append(",\"hostHp\":").Append(hhp);
    }    else
    {
      sb.Append(",\"hostX\":").Append(player.pos.x.ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
      sb.Append(",\"hostZ\":").Append((player.pos.z + 10).ToString("F1", System.Globalization.CultureInfo.InvariantCulture));
    }
    sb.Append('}');
    Bridge.Publish(sb.ToString());
  }
}