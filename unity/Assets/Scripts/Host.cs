using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// The hosts: men in suits who come through the doors. Rushers close and
/// lunge, gunners stop at range and put a slow ball of lead into your chest,
/// brutes are the wall with a tie. They walk the rooms by the door gaps,
/// swing their legs while they do, and fall along the shot when you are done.
/// </summary>
public class Host : MonoBehaviour
{
  public enum Kind { Rusher, Gunner, Brute, Sentinel, Wraith }

  public Kind kind;
  public bool alive = true;
  public int hp, maxHp;
  public float speed;
  public Vector3 pos;
  public float face;
  public string state = "enter";
  public bool lastDaisy;

  public PlayerFPS player;
  public Rooms rooms;
  public JobGame game;

  float t, fireCd, lungeCd, lungeT, windT, aimT, deathT, walkT, flashT;
  float blinkT;
  Vector2 lungeDir, blinkDir;
  Vector3 enterTarget;
  GameObject root;
  /// <summary>True once the corpse has finished falling and the root is gone —
  /// the game prunes these so a dead host stops being updated.</summary>
  public bool Gone => root == null;
  Transform legL, legR, armL, armR;
  Material suitMat;
  readonly List<Shot> shots = new List<Shot>();

  class Shot { public GameObject go; public Vector3 v; public float t; }

  static readonly Color[] Suits = { Rooms.Hex("#4a5573"), Rooms.Hex("#6e3636"), Rooms.Hex("#3f5a45") };
  static readonly Color[] Ties = { Rooms.Hex("#c94a4a"), Rooms.Hex("#e8b54a"), Rooms.Hex("#b85a4a") };
  static readonly Color Skin = Rooms.Hex("#d99a6a");
  static readonly Color Trouser = Rooms.Hex("#241f1c");
  static readonly Color Gun = Rooms.Hex("#2b2b33");

  public void Setup(Kind k, Vector3 spawn, int seed)
  {
    kind = k;
    pos = spawn;
    maxHp = k == Kind.Rusher ? 2 : k == Kind.Gunner ? 3 : k == Kind.Sentinel ? 5 : k == Kind.Wraith ? 2 : 7;
    hp = maxHp;
    speed = k == Kind.Rusher ? 15f : k == Kind.Gunner ? 10.5f : k == Kind.Sentinel ? 6.5f : k == Kind.Wraith ? 16f : 7.5f;
    enterTarget = new Vector3(Mathf.Clamp(spawn.x, Rooms.X0(Rooms.RoomOf(spawn.x)) + 14, Rooms.X0(Rooms.RoomOf(spawn.x)) + Rooms.W - 14), 0, 26);
    Build(seed);
  }

  void Build(int seed)
  {
    int suit = seed % 3;
    root = new GameObject("host");
    suitMat = new Material(Shader.Find("Standard")) { color = Suits[suit] };
    suitMat.SetFloat("_Glossiness", 0.06f);
    suitBase = Suits[suit];

    var torso = Part(PrimitiveType.Capsule, suitMat, 0, 2.7f, 0, new Vector3(1.5f, 1.5f, 1.5f));
    torso.name = "torso";
    Part(PrimitiveType.Sphere, Rooms.Mat(Skin), 0, 4.95f, 0, Vector3.one * 1.2f);
    Part(PrimitiveType.Cube, Rooms.Mat(Ties[suit]), 0, 3.5f, 0.72f, new Vector3(0.5f, 1.7f, 0.24f));

    legL = Hip(-0.45f);
    legR = Hip(0.45f);
    armL = Shoulder(-0.98f);
    armR = Shoulder(0.98f);
    if (kind == Kind.Gunner || kind == Kind.Sentinel)
    {
      var gun = GameObject.CreatePrimitive(PrimitiveType.Cube);
      gun.transform.SetParent(armR, true);
      gun.transform.localPosition = new Vector3(0, -1.5f, 0.6f);
      // The sentinel carries a sawn-off: wider, blunter, heavier.
      gun.transform.localScale = kind == Kind.Sentinel
        ? new Vector3(0.5f, 0.46f, 1.9f)
        : new Vector3(0.34f, 0.4f, 1.7f);
      gun.GetComponent<MeshRenderer>().sharedMaterial = Rooms.Mat(Gun);
      Destroy(gun.GetComponent<Collider>());
    }
    if (kind == Kind.Brute) root.transform.localScale = Vector3.one * 1.35f;
    if (kind == Kind.Sentinel) root.transform.localScale = Vector3.one * 1.15f;
    if (kind == Kind.Wraith)
    {
      // He comes in thin and cold: a smaller frame and a hood over the head.
      root.transform.localScale = Vector3.one * 0.92f;
      var hood = Part(PrimitiveType.Sphere, Rooms.Mat(Rooms.Hex("#242733")), 0, 5.1f, -0.15f, Vector3.one * 1.5f);
      hood.name = "hood";
      var eyeL = Part(PrimitiveType.Sphere, Rooms.Mat(Rooms.Hex("#d2dcf0")), -0.22f, 5.0f, 0.52f, Vector3.one * 0.14f);
      var eyeR = Part(PrimitiveType.Sphere, Rooms.Mat(Rooms.Hex("#d2dcf0")), 0.22f, 5.0f, 0.52f, Vector3.one * 0.14f);
      Destroy(eyeL.GetComponent<Collider>());
      Destroy(eyeR.GetComponent<Collider>());
    }
  }

  GameObject Part(PrimitiveType p, Material m, float x, float y, float z, Vector3 scale)
  {
    var go = GameObject.CreatePrimitive(p);
    go.transform.SetParent(root.transform, true);
    go.transform.localPosition = new Vector3(x, y, z);
    go.transform.localScale = scale;
    go.GetComponent<MeshRenderer>().sharedMaterial = m;
    Destroy(go.GetComponent<Collider>());
    return go;
  }

  Transform Hip(float x)
  {
    var hip = new GameObject("hip");
    hip.transform.SetParent(root.transform, true);
    hip.transform.localPosition = new Vector3(x, 1.95f, 0);
    var leg = GameObject.CreatePrimitive(PrimitiveType.Cube);
    leg.transform.SetParent(hip.transform, true);
    leg.transform.localPosition = new Vector3(0, -0.95f, 0);
    leg.transform.localScale = new Vector3(0.5f, 1.9f, 0.5f);
    leg.GetComponent<MeshRenderer>().sharedMaterial = Rooms.Mat(Trouser);
    Destroy(leg.GetComponent<Collider>());
    return hip.transform;
  }

  Transform Shoulder(float x)
  {
    var sh = new GameObject("shoulder");
    sh.transform.SetParent(root.transform, true);
    sh.transform.localPosition = new Vector3(x, 3.75f, 0);
    var arm = GameObject.CreatePrimitive(PrimitiveType.Cube);
    arm.transform.SetParent(sh.transform, true);
    arm.transform.localPosition = new Vector3(0, -0.85f, 0);
    arm.transform.localScale = new Vector3(0.44f, 1.7f, 0.44f);
    arm.GetComponent<MeshRenderer>().sharedMaterial = suitMat;
    Destroy(arm.GetComponent<Collider>());
    return sh.transform;
  }

  public void Update0(float dt)
  {
    if (!alive)
    {
      if (root == null) return;
      deathT += dt;
      root.transform.localEulerAngles = new Vector3(0, face, Mathf.Min(88, deathT * 300));
      if (deathT > 1.0f) root.transform.position = pos + Vector3.down * ((deathT - 1.0f) * 3.2f);
      if (deathT > 2.4f) { Destroy(root); root = null; }
      return;
    }

    fireCd -= dt;
    lungeCd -= dt;
    flashT -= dt;
    suitMat.color = flashT > 0 ? Color.Lerp(suitBase, Color.white, flashT / 0.12f) : suitBase;

    int mr = Rooms.RoomOf(pos.x), pr = Rooms.RoomOf(player.pos.x);
    // Floor distance, not through the air: the player's position carries the
    // eye height, and a lunge is a matter of the floor between two people.
    float dx = pos.x - player.pos.x, dz = pos.z - player.pos.z;
    float distP = Mathf.Sqrt(dx * dx + dz * dz);
    Vector3 target = player.pos;

    switch (state)
    {
      case "enter":
        target = enterTarget;
        if (Vector2.Distance(pos, enterTarget) < 7) state = "walk";
        break;
      case "walk":
        if (mr == pr)
        {
          // The sentinel is the anchor: he holds his lane. Too close, he
          // backs away; the rest of them come straight for you.
          if (kind == Kind.Sentinel && distP < 11f)
          {
            Vector2 away = new Vector2(pos.x - player.pos.x, pos.z - player.pos.z).normalized;
            target = new Vector3(pos.x - away.x * 10f, 0, pos.z - away.y * 10f);
          }
          else target = player.pos;
          if (kind != Kind.Gunner && kind != Kind.Sentinel && distP < 7.5f && lungeCd <= 0) { state = "wind"; windT = 0.32f; }
          else if ((kind == Kind.Gunner || kind == Kind.Sentinel) && distP < 38 && fireCd <= 0) { state = "aim"; aimT = kind == Kind.Sentinel ? 0.7f : 0.45f; }
        }
        else
        {
          int di = pr > mr ? mr : mr - 1;
          Vector2 d = rooms.innerDoors[di];
          target = new Vector3(d.x, 0, d.y);
        }
        break;
      case "wind":
        windT -= dt;
        FaceToward(player.pos);
        if (windT <= 0)
        {
          if (kind == Kind.Wraith)
          {
            // He does not lunge. He blinks: a short dash, and he is closer.
            state = "blink";
            blinkT = 0.16f;
            blinkDir = new Vector2(player.pos.x - pos.x, player.pos.z - pos.z).normalized;
            face = Mathf.Atan2(blinkDir.x, blinkDir.y) * Mathf.Rad2Deg;
          }
          else
          {
            state = "lunge";
            lungeT = 0.26f;
            lungeDir = new Vector2(player.pos.x - pos.x, player.pos.z - pos.z).normalized;
          }
        }
        break;
      case "blink":
        blinkT -= dt;
        pos.x += blinkDir.x * speed * 3.4f * dt;
        pos.z += blinkDir.y * speed * 3.4f * dt;
        if (distP < 3.8f)
        {
          player.Hurt(1);
          lungeCd = 1.1f;
          state = "walk";
        }
        else if (blinkT <= 0) { lungeCd = 0.9f; state = "walk"; }
        break;
      case "lunge":
        lungeT -= dt;
        pos.x += lungeDir.x * speed * 3.1f * dt;
        pos.z += lungeDir.y * speed * 3.1f * dt;
        if (distP < 3.8f)
        {
          player.Hurt(kind == Kind.Brute ? 2 : 1);
          lungeCd = 1.7f;
          state = "walk";
        }
        else if (lungeT <= 0) { lungeCd = 1.2f; state = "walk"; }
        break;
      case "aim":
        aimT -= dt;
        FaceToward(player.pos);
        if (aimT <= 0) { Fire(); fireCd = kind == Kind.Sentinel ? 2.4f : 1.7f; state = "walk"; }
        break;
    }

    if (state == "enter" || state == "walk")
    {
      Vector2 to = new Vector2(target.x - pos.x, target.z - pos.z);
      if (to.sqrMagnitude > 0.5f)
      {
        to.Normalize();
        pos.x += to.x * speed * dt;
        pos.z += to.y * speed * dt;
        face = Mathf.Atan2(to.x, to.y) * Mathf.Rad2Deg;
        walkT += dt * speed * 0.55f;
      }
    }
    pos = Collide.Resolve(pos, 1.5f, rooms.colliders);
    root.transform.SetPositionAndRotation(pos, Quaternion.Euler(0, face, 0));

    bool marching = state == "walk" || state == "enter";
    float sw = Mathf.Sin(walkT) * (marching ? 26f : 5f);
    legL.localEulerAngles = new Vector3(sw, 0, 0);
    legR.localEulerAngles = new Vector3(-sw, 0, 0);
    armL.localEulerAngles = new Vector3(-sw * 0.7f, 0, 0);
    armR.localEulerAngles = kind == Kind.Gunner || kind == Kind.Sentinel
      ? new Vector3(-24, 0, 0)
      : new Vector3(sw * 0.7f, 0, 0);

    for (int i = shots.Count - 1; i >= 0; i--)
    {
      var s = shots[i];
      s.t -= dt;
      s.go.transform.position += s.v * dt;
      bool gone = s.t <= 0;
      if (!gone && Vector2.Distance(s.go.transform.position, player.pos) < 2.3f
        && Mathf.Abs(s.go.transform.position.y - 3.6f) < 3.4f)
      {
        player.Hurt(1);
        gone = true;
      }
      if (gone) { Destroy(s.go); shots.RemoveAt(i); }
    }
  }

  Color suitBase;

  void FaceToward(Vector3 p)
  {
    face = Mathf.Atan2(p.x - pos.x, p.z - pos.z) * Mathf.Rad2Deg;
  }

  void Fire()
  {
    // The sentinel fans: three slow, heavy shells instead of one fast ball.
    int n = kind == Kind.Sentinel ? 3 : 1;
    float spd = kind == Kind.Sentinel ? 34f : 44f;
    for (int i = 0; i < n; i++)
    {
      float spread = n > 1 ? (i - 1) * 0.14f : 0f;
      float ang = face * Mathf.Deg2Rad + spread;
      var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
      go.transform.position = pos + Vector3.up * 3.6f + new Vector3(Mathf.Sin(ang), 0, Mathf.Cos(ang)) * 1.4f;
      go.transform.localScale = Vector3.one * (n > 1 ? 1.05f : 0.9f);
      go.GetComponent<MeshRenderer>().sharedMaterial = Rooms.Mat(Rooms.Hex("#f2d98a"), true, 2.2f);
      Destroy(go.GetComponent<Collider>());
      Vector3 to = (player.pos + Vector3.up * 3.4f) - go.transform.position;
      shots.Add(new Shot { go = go, v = to.normalized * spd, t = 1.8f });
    }
  }

  public void Damage(int n, bool daisy, bool melee = false)
  {
    hp -= n;
    lastDaisy = daisy;
    flashT = 0.12f;
    // The damage number rides the hit: gold for the rifle, orange for steel.
    game.SpawnFloater(pos + Vector3.up * 2.7f, n, melee);
    if (hp <= 0)
    {
      alive = false;
      deathT = 0;
      game.KillHost(this, daisy);
      game.Decal(pos);
    }
  }
}