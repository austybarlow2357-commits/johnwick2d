using UnityEngine;

/// <summary>
/// THE BLADE, inside the building: held like a rifle, swung like a question.
/// The left hand sweeps the room — wide, quick, and it answers to everyone
/// in the arc. The right hand ends it — one line, one answer.
///
/// The view model is steel in the camera's grip; the swing is its arc. No
/// scenes, no prefabs: the build script adds one MonoBehaviour and the rest
/// assembles itself, the way everything else in THE JOB does.
/// </summary>
public class Blade : MonoBehaviour
{
  public PlayerFPS player;
  public JobGame game;

  public float sweepCd, sliceCd;
  public bool equipped;

  float swingT, swingDur;
  bool slicing;
  GameObject view;
  Vector3 restPos = new Vector3(0.52f, -0.5f, 0.95f);

  void Start()
  {
    // Built in Start, not Awake: JobGame.Awake adds this component and hands
    // it player and game a heartbeat later — Awake would see nulls. By Start
    // every field is in place, and the grip is already holding the camera.
    view = new GameObject("blade");
    view.transform.SetParent(player.cam.transform, false);
    var steel = Rooms.Mat(Rooms.Hex("#dfe8f6"), true, 0.8f);
    var gold = Rooms.Mat(Rooms.Hex("#c9a24a"), true, 0.5f);
    var wrap = Rooms.Mat(Rooms.Hex("#23252e"));
    Part(steel, new Vector3(0.055f, 0.1f, 2.3f), new Vector3(0, 0, 1.15f));
    Part(gold, new Vector3(0.17f, 0.17f, 0.07f), new Vector3(0, 0, 0.02f));
    Part(wrap, new Vector3(0.075f, 0.095f, 0.55f), new Vector3(0, 0, -0.28f));
    Rest();
    view.SetActive(equipped);
  }

  void Part(Material m, Vector3 scale, Vector3 localPos)
  {
    var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
    go.transform.SetParent(view.transform, false);
    go.transform.localScale = scale;
    go.transform.localPosition = localPos;
    go.GetComponent<MeshRenderer>().sharedMaterial = m;
    Destroy(go.GetComponent<BoxCollider>());
  }

  void Rest()
  {
    if (!view) return;
    view.transform.localPosition = restPos;
    view.transform.localRotation = Quaternion.Euler(-6, 7, 0);
  }

  public void Update0(float dt)
  {
    sweepCd = Mathf.Max(0, sweepCd - dt);
    sliceCd = Mathf.Max(0, sliceCd - dt);
    if (swingT > 0)
    {
      swingT -= dt;
      float k = 1 - Mathf.Clamp01(swingT / swingDur);
      if (slicing)
      {
        // The slice is a thrust: the blade runs the line and comes home.
        float push = Mathf.Sin(k * Mathf.PI) * 1.5f;
        view.transform.localPosition = restPos + Vector3.forward * push;
        view.transform.localRotation =
          Quaternion.Euler(-6, 7, Mathf.Sin(k * Mathf.PI) * 16);
      }
      else
      {
        // The sweep crosses the whole view, the way an arc should.
        float yaw = Mathf.Lerp(72, -72, k);
        view.transform.localPosition =
          restPos + Vector3.forward * (Mathf.Sin(k * Mathf.PI) * 0.35f);
        view.transform.localRotation = Quaternion.Euler(-4, yaw, 0);
      }
      // The light the swing drags: a steel streak ahead of the blade, fading
      // as the swing ends. The sweep sweeps; the slice cuts a line.
      float arcYaw = slicing
        ? player.yaw
        : player.yaw + Mathf.Lerp(72, -72, k) * (slicing ? 0 : 1) * 0.6f;
      float dist = slicing ? 6.2f : 5.2f;
      var dir = Quaternion.Euler(0, arcYaw, 0) * Vector3.forward;
      game.SpawnBladeArc(player.pos + dir * dist, arcYaw);
      if (swingT <= 0) Rest();
    }
  }

  /// <summary>
  /// The sweep: everyone within reach and inside the arc takes the edge.
  /// Cheap on damage — it is there to keep the room honest, not to end it.
  /// </summary>
  public bool Sweep()
  {
    if (!equipped || sweepCd > 0) return false;
    sweepCd = 0.44f;
    swingT = swingDur = 0.28f;
    slicing = false;
    int dmg = player.tonicT > 0 ? 2 : 1;
    bool hit = false;
    foreach (var h in game.hosts)
    {
      if (!h.alive) continue;
      if (InArc(h, 5f, 60))
      {
        h.Damage(dmg, false, true);
        game.rifle.Blood(h.pos + Vector3.up * 1.1f);
        hit = true;
      }
    }
    return hit;
  }

  /// <summary>
  /// The slice: one line, one answer. Longer reach, narrower arc, twice the
  /// edge — and it goes through the man in front of the one it should hit.
  /// </summary>
  public bool Slice()
  {
    if (!equipped || sliceCd > 0) return false;
    sliceCd = 0.95f;
    swingT = swingDur = 0.38f;
    slicing = true;
    int dmg = player.tonicT > 0 ? 4 : 2;
    bool hit = false;
    foreach (var h in game.hosts)
    {
      if (!h.alive) continue;
      if (InArc(h, 7f, 26))
      {
        h.Damage(dmg, false, true);
        game.rifle.Blood(h.pos + Vector3.up * 1.1f);
        hit = true;
      }
    }
    return hit;
  }

  /// <summary>
  /// One host inside the blade's reach and arc, measured on the floor plane:
  /// the swing is horizontal, and so is the answer.
  /// </summary>
  bool InArc(Host h, float reach, float arcDeg)
  {
    Vector3 to = h.pos - player.pos;
    to.y = 0;
    float d = to.magnitude;
    if (game.traceOn)
    {
      Vector3 fw = player.cam.transform.forward;
      float fy = fw.y; fw.y = 0; fw.Normalize();
      float fang = d > 0.001f ? Vector3.Angle(fw, to / d) : 0;
      Debug.Log($"InArc {h.name}: d={d:F1} reach={reach} ang={fang:F0} arc={arcDeg} ppos={player.pos:F1} hpos={h.pos:F1} camY={player.cam.transform.position.y:F1} fwdY={fy:F2}");
    }
    if (d > reach + 1.6f) return false;
    if (d < 0.001f) return true;
    Vector3 fwd = player.cam.transform.forward;
    fwd.y = 0;
    fwd.Normalize();
    return Vector3.Angle(fwd, to / d) <= arcDeg;
  }

  public void Equip()
  {
    equipped = true;
    if (view) { view.SetActive(true); Rest(); }
  }

  public void Unequip()
  {
    equipped = false;
    swingT = 0;
    if (view) view.SetActive(false);
  }

  public void Toggle()
  {
    if (equipped) Unequip();
    else Equip();
  }
}