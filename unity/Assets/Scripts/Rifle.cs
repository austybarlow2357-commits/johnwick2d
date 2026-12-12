using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// The rifle: one in the chamber, six in the magazine, a click per shot.
/// Hitscan against the hosts and the walls that stop them, tracers that
/// shrink out, a flash light at the muzzle, blood that obeys gravity.
/// </summary>
public class Rifle : MonoBehaviour
{
  public const int MagMax = 6;

  public PlayerFPS player;
  public JobGame game;
  public Rooms rooms;

  public int mag = MagMax;
  public float fireCd, reloadT;
  /** THE TICA: the gunner's sidearm. Two shots, quick hands, no reload. */
  public float sideCd;
  Light flash;

  class Tr { public GameObject go; public float t; public float r = 0.16f; public bool uniform; }
  class Bl { public GameObject go; public Vector3 v; public float t; }
  readonly List<Tr> tracers = new List<Tr>();
  readonly List<Bl> blood = new List<Bl>();

  /// <summary>THE TICA: the sidearm fires — a quick double-tap, no reload,
  /// the same tracer line as the rifle but shorter and meaner.</summary>
  public bool TryFireSide()
  {
    if (sideCd > 0 || player.sideAmmo <= 0) return false;
    player.sideAmmo--;
    sideCd = player.espressoT > 0 ? 0.187f : 0.22f;

    Transform c = player.cam.transform;
    Vector3 o = c.position;
    Vector3 fwd = c.forward;
    Vector3 dir = (fwd + c.right * Random.Range(-0.02f, 0.02f) + c.up * Random.Range(-0.02f, 0.02f)).normalized;

    float wallT = 90f;
    bool hitWall = false;
    foreach (var b in rooms.colliders)
    {
      if (!b.sight) continue;
      float t;
      if (SegBox(o, dir, b, out t) && t < wallT) { wallT = t; hitWall = true; }
    }
    Host best = null;
    float bestT = hitWall ? wallT : 90f;
    foreach (var h in game.hosts)
    {
      if (!h.alive) continue;
      float t;
      if (SegCyl(o, dir, h.pos, 1.6f, out t) && t < bestT) { bestT = t; best = h; }
    }
    Vector3 end = o + dir * bestT;
    Tracer(o + fwd * 1.2f + c.right * 0.7f - c.up * 0.4f, end);
    flash.transform.position = o + fwd * 1.2f + c.right * 0.7f - c.up * 0.4f;
    flash.intensity = 4;
    if (best) { best.Damage(player.tonicT > 0 ? 2 : 1, false); Blood(end); }
    else if (hitWall) Spark(end);
    // An empty gun is score, the way the 2D run retires it.
    if (player.sideAmmo <= 0) game.hud.Callout("TICA RETIRED");
    return true;
  }

  void Awake()
  {
    flash = gameObject.AddComponent<Light>();
    flash.type = LightType.Point;
    flash.color = Rooms.Hex("#ffd9a0");
    flash.range = 46;
    flash.intensity = 0;
  }

  public void Update0(float dt)
  {
    fireCd -= dt;
    sideCd -= dt;
    if (reloadT > 0)
    {
      reloadT -= dt;
      if (reloadT <= 0) mag = MagMax;
    }
    else if (mag == 0 && fireCd <= 0)
    {
      Reload();
    }
    flash.intensity = Mathf.MoveTowards(flash.intensity, 0, dt * 70);

    for (int i = tracers.Count - 1; i >= 0; i--)
    {
      var t = tracers[i];
      t.t += dt;
      float k = 1 - t.t / 0.14f;
      if (k <= 0) { Destroy(t.go); tracers.RemoveAt(i); continue; }
      if (t.uniform)
      {
        t.go.transform.localScale = Vector3.one * t.r * (0.25f + 0.75f * k);
      }
      else
      {
        // Taper: the trace is fat at the muzzle and thins to a hair as it
        // cools, the way a bright streak dies.
        float rr = t.r * (0.3f + 0.7f * k);
        t.go.transform.localScale = new Vector3(rr, t.go.transform.localScale.y, rr);
      }
    }
    for (int i = blood.Count - 1; i >= 0; i--)
    {
      var b = blood[i];
      b.t += dt;
      b.v.y -= 70 * dt;
      b.go.transform.position += b.v * dt;
      float k = 1 - b.t / 0.5f;
      if (k <= 0) { Destroy(b.go); blood.RemoveAt(i); continue; }
      b.go.transform.localScale = Vector3.one * (0.55f * k + 0.1f);
    }
  }

  public bool TryFire()
  {
    if (reloadT > 0 || fireCd > 0) return false;
    if (mag <= 0) { Reload(); return false; }
    mag--;
    // The espresso buys fast hands: the trigger resets quicker.
    fireCd = player.espressoT > 0 ? 0.255f : 0.3f;

    Transform c = player.cam.transform;
    Vector3 o = c.position;
    Vector3 fwd = c.forward;
    Vector3 right = c.right;
    Vector3 up = c.up;
    Vector3 dir = (fwd + right * Random.Range(-0.014f, 0.014f) + up * Random.Range(-0.014f, 0.014f)).normalized;

    // The nearest wall that stops a bullet at eye height.
    float wallT = 160f;
    bool hitWall = false;
    foreach (var b in rooms.colliders)
    {
      if (!b.sight) continue;
      float t;
      if (SegBox(o, dir, b, out t) && t < wallT) { wallT = t; hitWall = true; }
    }
    // The nearest host in the line.
    Host best = null;
    float bestT = hitWall ? wallT : 160f;
    foreach (var h in game.hosts)
    {
      if (!h.alive) continue;
      float t;
      if (SegCyl(o, dir, h.pos, 1.6f, out t) && t < bestT) { bestT = t; best = h; }
    }
    Vector3 end = o + dir * bestT;
    Vector3 mz = o + fwd * 1.5f + right * 0.8f - up * 0.5f;

    Tracer(mz, end);
    flash.transform.position = mz;
    flash.intensity = 5;
    if (best) { best.Damage(player.tonicT > 0 ? 2 : 1, false); Blood(end); }
    else if (hitWall) Spark(end);
    return true;
  }

  public void Reload()
  {
    if (reloadT > 0 || mag == MagMax) return;
    reloadT = 1.15f;
  }

  void Tracer(Vector3 a, Vector3 b)
  {
    Vector3 mid = (a + b) * 0.5f;
    Vector3 d = b - a;
    float len = d.magnitude;
    if (len < 0.5f) return;
    var go = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    go.transform.position = mid;
    go.transform.rotation = Quaternion.LookRotation(d) * Quaternion.Euler(90, 0, 0);
    go.transform.localScale = new Vector3(0.16f, len * 0.5f, 0.16f);
    go.GetComponent<MeshRenderer>().sharedMaterial = TracerMat();
    Destroy(go.GetComponent<Collider>());
    tracers.Add(new Tr { go = go, t = 0, r = 0.16f });
  }

  static Material tracerMat;
  static Material TracerMat()
  {
    // One material for every tracer: per-shot allocation used to leak, and
    // the brighter emission is the glow the eye reads as heat.
    if (tracerMat == null)
    {
      tracerMat = new Material(Shader.Find("Standard")) { color = Rooms.Hex("#f2d98a") };
      tracerMat.EnableKeyword("_EMISSION");
      tracerMat.SetColor("_EmissionColor", Rooms.Hex("#f2d98a") * 2.6f);
    }
    return tracerMat;
  }

  public void Blood(Vector3 at)
  {
    for (int i = 0; i < 4; i++)
    {
      var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
      go.transform.position = at;
      go.transform.localScale = Vector3.one * 0.6f;
      go.GetComponent<MeshRenderer>().sharedMaterial = RoomsMat();
      Destroy(go.GetComponent<Collider>());
      blood.Add(new Bl
      {
        go = go,
        v = new Vector3(Random.Range(-9, 9), Random.Range(4, 14), Random.Range(-9, 9)),
        t = 0,
      });
    }
  }

  static Material bloodMat;
  static Material RoomsMat()
  {
    if (bloodMat == null) bloodMat = Rooms.Mat(Rooms.Hex("#7a1620"));
    return bloodMat;
  }

  void Spark(Vector3 at)
  {
    var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    go.transform.position = at;
    go.transform.localScale = Vector3.one * 0.8f;
    go.GetComponent<MeshRenderer>().sharedMaterial = Rooms.Mat(Rooms.Hex("#ffd9a0"), true, 2.4f);
    Destroy(go.GetComponent<Collider>());
    tracers.Add(new Tr { go = go, t = 0, r = 0.8f, uniform = true });
  }

  /// <summary>Segment against an axis-aligned box in x/z (walls span the full
  /// height, so the y axis carries nothing).</summary>
  static bool SegBox(Vector3 o, Vector3 d, Box2 b, out float t)
  {
    t = 0;
    float tn = 0, tf = 160;
    // x slab
    if (Mathf.Abs(d.x) < 1e-6f)
    {
      if (o.x < b.minX || o.x > b.maxX) return false;
    }
    else
    {
      float t1 = (b.minX - o.x) / d.x, t2 = (b.maxX - o.x) / d.x;
      if (t1 > t2) { float s = t1; t1 = t2; t2 = s; }
      tn = Mathf.Max(tn, t1);
      tf = Mathf.Min(tf, t2);
      if (tf < tn) return false;
    }
    // z slab
    if (Mathf.Abs(d.z) < 1e-6f)
    {
      if (o.z < b.minZ || o.z > b.maxZ) return false;
    }
    else
    {
      float t1 = (b.minZ - o.z) / d.z, t2 = (b.maxZ - o.z) / d.z;
      if (t1 > t2) { float s = t1; t1 = t2; t2 = s; }
      tn = Mathf.Max(tn, t1);
      tf = Mathf.Min(tf, t2);
      if (tf < tn) return false;
    }
    t = Mathf.Max(tn, 0.01f);
    return true;
  }

  /// <summary>Segment against a vertical cylinder — the hosts, roughly.</summary>
  static bool SegCyl(Vector3 o, Vector3 d, Vector3 c, float r, out float t)
  {
    t = 0;
    float ox = o.x - c.x, oz = o.z - c.z;
    float a = d.x * d.x + d.z * d.z;
    if (a < 1e-6f) return false;
    float b = 2 * (ox * d.x + oz * d.z);
    float cc = ox * ox + oz * oz - r * r;
    float disc = b * b - 4 * a * cc;
    if (disc < 0) return false;
    float sq = Mathf.Sqrt(disc);
    float t1 = (-b - sq) / (2 * a);
    if (t1 < 0.01f) t1 = (-b + sq) / (2 * a);
    if (t1 < 0.01f) return false;
    float y = o.y + d.y * t1;
    if (y < 0 || y > 7f) return false;
    t = t1;
    return true;
  }
}