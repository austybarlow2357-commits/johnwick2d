using UnityEngine;

/// <summary>
/// Daisy. A corgi, inside, doing her rounds: she wanders the rooms through
/// the door gaps, and when a host is in her room she closes on it and bites.
/// Her kills are counted on the end screen, separately from yours.
/// </summary>
public class Daisy : MonoBehaviour
{
  public Vector3 pos;
  public float face;
  public Rooms rooms;
  public JobGame game;

  Vector3 target;
  float retargetT, biteCd, walkT;
  GameObject root;
  Transform legA, legB, tail;

  public void Setup()
  {
    pos = new Vector3(Rooms.RoomCenterX(0) - 12, 0, Rooms.D * 0.5f + 16);
    Build();
    NewTarget();
  }

  void NewTarget()
  {
    int r = Random.Range(0, Rooms.COUNT);
    float x0 = Rooms.X0(r);
    target = new Vector3(x0 + 20 + Random.value * (Rooms.W - 40), 0, 16 + Random.value * (Rooms.D - 32));
    retargetT = 4 + Random.value * 4;
  }

  void Build()
  {
    root = new GameObject("daisy");
    Color fur = Rooms.Hex("#d98a3f");
    Color white = Rooms.Hex("#efe9df");
    Part(PrimitiveType.Cube, Rooms.Mat(fur), 0, 1.35f, 0, new Vector3(1.8f, 1.6f, 3.6f));
    Part(PrimitiveType.Cube, Rooms.Mat(white), 0, 1.0f, 1.2f, new Vector3(1.4f, 1.0f, 1.6f));
    Part(PrimitiveType.Cube, Rooms.Mat(fur), 0, 2.0f, 1.9f, new Vector3(1.7f, 1.5f, 1.5f));
    Part(PrimitiveType.Cube, Rooms.Mat(fur), -0.55f, 2.9f, 1.8f, new Vector3(0.4f, 0.9f, 0.3f));
    Part(PrimitiveType.Cube, Rooms.Mat(fur), 0.55f, 2.9f, 1.8f, new Vector3(0.4f, 0.9f, 0.3f));
    Part(PrimitiveType.Cube, Rooms.Mat(Rooms.Hex("#17141c")), 0, 1.9f, 2.7f, new Vector3(0.34f, 0.34f, 0.3f));
    legA = Part2(PrimitiveType.Cube, Rooms.Mat(fur), -0.7f, 0.5f, 1.1f, new Vector3(0.42f, 1.0f, 0.42f));
    legB = Part2(PrimitiveType.Cube, Rooms.Mat(fur), 0.7f, 0.5f, 1.1f, new Vector3(0.42f, 1.0f, 0.42f));
    Part2(PrimitiveType.Cube, Rooms.Mat(fur), -0.7f, 0.5f, -1.1f, new Vector3(0.42f, 1.0f, 0.42f));
    Part2(PrimitiveType.Cube, Rooms.Mat(fur), 0.7f, 0.5f, -1.1f, new Vector3(0.42f, 1.0f, 0.42f));
    tail = Part2(PrimitiveType.Cube, Rooms.Mat(white), 0, 1.8f, -1.9f, new Vector3(0.36f, 0.36f, 0.9f));
  }

  GameObject Part(PrimitiveType p, Material m, float x, float y, float z, Vector3 s)
  {
    var go = GameObject.CreatePrimitive(p);
    go.transform.SetParent(root.transform, true);
    go.transform.localPosition = new Vector3(x, y, z);
    go.transform.localScale = s;
    go.GetComponent<MeshRenderer>().sharedMaterial = m;
    Destroy(go.GetComponent<Collider>());
    return go;
  }

  Transform Part2(PrimitiveType p, Material m, float x, float y, float z, Vector3 s)
  {
    return Part(p, m, x, y, z, s).transform;
  }

  public void Update0(float dt)
  {
    biteCd -= dt;
    retargetT -= dt;

    Host chase = null;
    float bd = 30f;
    int myRoom = Rooms.RoomOf(pos.x);
    foreach (var h in game.hosts)
    {
      if (!h.alive) continue;
      if (Rooms.RoomOf(h.pos.x) != myRoom) continue;
      float d = Vector2.Distance(h.pos, pos);
      if (d < bd) { bd = d; chase = h; }
    }

    Vector3 goal;
    float speed = 12f;
    if (chase != null)
    {
      goal = chase.pos;
      speed = 26f;
      if (bd < 3.8f && biteCd <= 0)
      {
        chase.Damage(2, true);
        biteCd = 0.85f;
        game.hud.Callout("BARK");
        game.hud.barks++;
      }
    }
    else
    {
      goal = target;
      if (retargetT <= 0 || Vector2.Distance(pos, target) < 5) NewTarget();
    }

    int mr = Rooms.RoomOf(pos.x), gr = Rooms.RoomOf(goal.x);
    if (mr != gr)
    {
      int di = gr > mr ? mr : mr - 1;
      Vector2 d = rooms.innerDoors[di];
      goal = new Vector3(d.x, 0, d.y);
    }

    Vector2 to = new Vector2(goal.x - pos.x, goal.z - pos.z);
    if (to.sqrMagnitude > 0.6f)
    {
      to.Normalize();
      pos.x += to.x * speed * dt;
      pos.z += to.y * speed * dt;
      face = Mathf.Atan2(to.x, to.y) * Mathf.Rad2Deg;
      walkT += dt * speed * 0.9f;
    }
    pos = Collide.Resolve(pos, 1.2f, rooms.colliders);
    root.transform.SetPositionAndRotation(pos, Quaternion.Euler(0, face, 0));

    float sw = Mathf.Sin(walkT) * 24f;
    legA.localEulerAngles = new Vector3(sw, 0, 0);
    legB.localEulerAngles = new Vector3(-sw, 0, 0);
    tail.localEulerAngles = new Vector3(0, Mathf.Sin(walkT * 1.7f) * 24f, 0);
  }
}