using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

public class Box2
{
  public float minX, maxX, minZ, maxZ;
  public bool sight;
  public Box2(float minX, float maxX, float minZ, float maxZ, bool sight = true)
  {
    this.minX = minX; this.maxX = maxX; this.minZ = minZ; this.maxZ = maxZ; this.sight = sight;
  }
}

/// <summary>
/// The house: three rooms in a row on a real floor plan. Every room is a real
/// place with a baseboard, a wainscot band and a crown moulding; furniture is
/// anchored the way a blueprint anchors it — a rug under a conversation group,
/// the sofa facing the focal wall, the coffee table a hand's reach in front of
/// the seat, lamps beside the seating, the piano against a wall — instead of
/// scattered at random. Everything solid reports its footprint so the player
/// and the hosts collide against it; the walls and pillars also stop bullets.
/// </summary>
public class Rooms
{
  public const float W = 150f;   // room width, x
  public const float D = 110f;   // room depth, z
  public const float H = 26f;    // wall height
  public const float T = 4f;     // wall thickness
  public const int COUNT = 3;

  public readonly List<Box2> colliders = new List<Box2>();
  public readonly List<Vector3> spawns = new List<Vector3>();      // outside the doors
  // One host is already inside the lobby when a wave opens — not everyone
  // queues on the street. West of the conversation group, clear of the pillars.
  public readonly Vector3 lobbySpawn = new Vector3(RoomCenterX(0) - 52, 0, 62);
  public readonly List<Vector2> innerDoors = new List<Vector2>();  // [i] = door between room i and i+1
  public readonly List<Light> lamps = new List<Light>();
  public readonly List<float> lampBase = new List<float>();

  // The Continental, straight from the 2D palette.
  static readonly Color FloorA = Hex("#9c8768");
  static readonly Color Grout = Hex("#857252");
  static readonly Color FloorWood = Hex("#96703f");
  static readonly Color FloorWoodAlt = Hex("#8d6839");
  static readonly Color GroutWood = Hex("#6d4f2b");
  static readonly Color FloorSlab = Hex("#97907e");
  static readonly Color Wall = Hex("#8f8468");
  static readonly Color Trim = Hex("#e6ddc6");
  static readonly Color Wainscot = Hex("#4a3d26");
  static readonly Color Crown = Hex("#2b2430");
  static readonly Color Wood = Hex("#5a4130");
  static readonly Color WoodDark = Hex("#3c2a1e");
  static readonly Color Metal = Hex("#8a8272");
  static readonly Color Stone = Hex("#bcb29a");
  static readonly Color Slate = Hex("#43464c");
  static readonly Color Marble = Hex("#ded7c6");
  static readonly Color Brass = Hex("#c9a24a");
  static readonly Color Accent = Hex("#e8b54a");
  static readonly Color LightCol = Hex("#ffd9a0");
  static readonly Color Ceiling = Hex("#241f2b");
  static readonly Color Night = Hex("#0a0c14");
  static readonly Color Moon = Hex("#9fb4dd");
  static readonly Color Glass = Hex("#35405e");
  static readonly Color SofaCloth = Hex("#5d4a63");
  static readonly Color SofaClothAlt = Hex("#46586b");
  static readonly Color RugLobby = Hex("#63302a");
  static readonly Color RugLobbyEdge = Hex("#8a4a3c");
  static readonly Color RugBar = Hex("#2c374b");
  static readonly Color RugBarEdge = Hex("#54648a");
  static readonly Color RugStudy = Hex("#27423b");
  static readonly Color RugStudyEdge = Hex("#4a7a6e");
  static readonly Color FireGlow = Hex("#ff9a3c");
  static readonly Color Leaf = Hex("#3f6b3a");
  static readonly Color Pot = Hex("#6b4a33");

  public static Color Hex(string h)
  {
    ColorUtility.TryParseHtmlString(h, out Color c);
    return c;
  }

  static readonly Dictionary<string, Material> mats = new Dictionary<string, Material>();

  public static Material Mat(Color c, bool emissive = false, float em = 1f)
  {
    string key = c.r.ToString("F3") + "," + c.g.ToString("F3") + "," + c.b.ToString("F3")
      + (emissive ? ",e" + em.ToString("F1") : "");
    Material m;
    if (mats.TryGetValue(key, out m)) return m;
    m = new Material(Shader.Find("Standard")) { color = c };
    if (emissive) m.EnableKeyword("_EMISSION");
    m.SetColor("_EmissionColor", emissive ? c * em : Color.black);
    mats[key] = m;
    return m;
  }

  public static float X0(int i) { return i * W; }
  public static float RoomCenterX(int i) { return i * W + W * 0.5f; }
  public static int RoomOf(float x)
  {
    int r = Mathf.FloorToInt(x / W);
    return r < 0 ? 0 : (r > COUNT - 1 ? COUNT - 1 : r);
  }

  // -- the building -----------------------------------------------------------

  public Rooms Build(int seed)
  {
    var rnd = new System.Random(seed);
    RenderSettings.ambientLight = new Color(0.1f, 0.105f, 0.14f);
    RenderSettings.fog = true;
    RenderSettings.fogMode = FogMode.Exponential;
    RenderSettings.fogColor = Night;
    RenderSettings.fogDensity = 0.0035f;

    // The moon, leaning in through the north windows.
    var moon = new GameObject("moon").AddComponent<Light>();
    moon.type = LightType.Directional;
    moon.color = Moon;
    moon.intensity = 0.22f;
    moon.transform.rotation = Quaternion.Euler(52f, 168f, 0f);

    // The street outside, so the entry doors open onto something.
    Box("street", 0, -1.2f, 1.2f, 980, 520, -D * 0.5f - 150, Mat(Hex("#12141d")), false);

    for (int i = 0; i < COUNT; i++) BuildRoom(i, rnd);

    // South walls with an entry door per room: wall either side of the
    // door, the gap is the door. Before this the south face was open air
    // and the street read as a void at the edge of every room.
    for (int i = 0; i < COUNT; i++)
    {
      float x0 = X0(i);
      float doorX = x0 + 34 + (float)rnd.NextDouble() * (W - 68);
      WallSeg(i, x0, doorX - 9, -T * 0.5f);
      WallSeg(i, doorX + 9, x0 + W, -T * 0.5f);
      spawns.Add(new Vector3(doorX, 0, -16));
      StreetLamp(doorX - 15, -28);
    }
    // The main door, west of room one; the service door, east of room three.
    EndWall(-T * 0.5f, 40, 66);
    spawns.Add(new Vector3(-18, 0, 53));
    StreetLamp(-16, 62);
    EndWall(X0(COUNT - 1) + W + T * 0.5f, 42, 62);
    spawns.Add(new Vector3(X0(COUNT - 1) + W + 18, 0, 52));
    StreetLamp(X0(COUNT - 1) + W + 16, 44);
    return this;
  }

  // -- one room: shell, trim, windows, doors, light ---------------------------

  void BuildRoom(int i, System.Random rnd)
  {
    float x0 = X0(i), cx = RoomCenterX(i);

    // Floors: marble in the lobby and the bar, oak boards in the study.
    Floor(i, cx, i == 2 ? FloorWood : FloorA, i == 2 ? GroutWood : Grout);

    // Ceiling.
    Box("ceil" + i, cx, H, 1.2f, W, D, D * 0.5f, Mat(Ceiling), false);

    // North wall, full, with two lit windows hung on a picture rail.
    Box("north" + i, cx, 0, H, W + T, T, D + T * 0.5f, Mat(Wall), true);
    colliders.Add(new Box2(x0, x0 + W, D, D + T));
    for (int w = 0; w < 2; w++)
    {
      float wx = cx + (w == 0 ? -38 : 38);
      Box("winframe", wx, 7.5f, 11.5f, 17, 0.7f, D - 0.35f, Mat(WoodDark), false);
      Box("winglass", wx, 8.4f, 9.6f, 14, 0.35f, D - 0.75f, Mat(Glass, true, 1.4f), false);
      // The sill and the rail above it — the trim a real house keeps.
      Box("sill", wx, 7.1f, 0.7f, 18.5f, 1.6f, D - 0.6f, Mat(Trim), false);
      Box("rail", wx, 20.6f, 0.7f, 18.5f, 1.1f, D - 0.45f, Mat(Trim), false);
    }

    // Framed art between the windows: the way a real house hangs a wall.
    var art = new Color[] { Hex("#7a4a3a"), Hex("#3a5a4a"), Hex("#4a4a6a") };
    Box("artframe", cx, 10.5f, 8, 13, 0.9f, D - 0.45f, Mat(WoodDark), false);
    Box("artcanvas", cx, 11.2f, 6.6f, 10, 0.9f, D - 1f, Mat(art[i % 3]), false);
    Box("artbar", cx, 19f, 0.8f, 13.6f, 1f, D - 0.9f, Mat(Brass), false);

    // Partition walls: two segments and a lintel, with the door gap where the
    // hosts and Daisy will pass between rooms. The gap is wide enough that a
    // 1.5-radius body clears it without scraping the jambs.
    float dz = 26 + (float)rnd.NextDouble() * (D - 52);
    if (i < COUNT - 1)
    {
      float px = X0(i) + W + T * 0.5f;
      PartSeg(px, 0, dz - 14);
      PartSeg(px, dz + 14, D);
      Box("lintel", px, 16, H - 16, T, 28, dz, Mat(Wall), true);
      // Door jambs and a head, so the gap reads as a doorway, not a black hole.
      Box("jamb", px, 0, 16f, T + 0.8f, 1.4f, dz - 14f, Mat(Trim), false);
      Box("jamb", px, 0, 16f, T + 0.8f, 1.4f, dz + 14f, Mat(Trim), false);
      Box("doorhead", px, 16f, 1.4f, T + 0.8f, 29.4f, dz, Mat(Trim), false);
      innerDoors.Add(new Vector2(px, dz));
    }

    // Trim: baseboards, the wainscot band and chair rail, and the crown.
    WallTrim(i, cx);

    // Bookcases flanking every doorway on this room's four walls — the way a
    // real house fills the wall either side of an opening.
    DoorShelves(i, x0);

    // Chandeliers and lamps: the warm light the whole look rests on.
    if (i != 1)
    {
      Chandelier(cx, D * 0.5f);
      for (int s = 0; s < 2; s++)
        Sconce(cx + (s == 0 ? -42 : 42), D * 0.5f, H - 3.5f, 1.0f, 120);
    }

    // Furniture, on the blueprint — one anchored arrangement per room.
    Layout(i, cx);
  }

  /// <summary>Bookcase runs filling the wall either side of each doorway on
  /// the room's west and east walls, skipping the opening itself.</summary>
  void DoorShelves(int i, float x0)
  {
    float wz0, wz1;
    if (i == 0) { wz0 = 40; wz1 = 66; }                    // the main door
    else { wz0 = innerDoors[i - 1].y - 14; wz1 = innerDoors[i - 1].y + 14; }
    float westX = i == 0 ? 3 : x0 + 4;
    ShelfRun(westX, 6, wz0 - 4);
    ShelfRun(westX, wz1 + 4, 104);

    float ez0, ez1;
    if (i == COUNT - 1) { ez0 = 42; ez1 = 62; }            // the service door
    else { ez0 = innerDoors[i].y - 14; ez1 = innerDoors[i].y + 14; }
    float eastX = i == COUNT - 1 ? 446 : x0 + W - 4;
    ShelfRun(eastX, 6, ez0 - 4);
    ShelfRun(eastX, ez1 + 4, 104);
  }

  void ShelfRun(float x, float z0, float z1)
  {
    if (z1 - z0 < 16) return;
    Shelf(x, (z0 + z1) * 0.5f, z1 - z0);
  }

  /// <summary>Baseboard, wainscot band with chair rail, and crown moulding on
  /// the north and partition walls — the trim that makes a room read as built.</summary>
  void WallTrim(int i, float cx)
  {
    float x0 = X0(i);
    // North wall.
    Box("bb-n", cx, 0, 1.4f, W, 0.9f, D - 0.45f, Mat(Trim), false);
    Box("wain-n", cx, 1.4f, 6.7f, W, 0.6f, D - 0.3f, Mat(Wainscot), false);
    Box("chair-n", cx, 8.1f, 1.2f, W, 1.1f, D - 0.5f, Mat(Trim), false);
    Box("crown-n", cx, H - 1.4f, 1.2f, W, 1.4f, D - 0.7f, Mat(Crown), false);
    // East and west partitions (the building's ends get the same on their inner faces).
    for (int e = 0; e < 2; e++)
    {
      float px = e == 0 ? x0 : x0 + W;
      if (e == 0 && i == 0) px = -T * 0.5f;
      if (e == 1 && i == COUNT - 1) px = x0 + W + T * 0.5f;
      float inx = e == 0 ? 0.45f : -0.45f;
      Box("bb-p", px + inx, 0, 1.4f, 0.9f, D, D * 0.5f, Mat(Trim), false);
      Box("wain-p", px + inx * 0.66f, 1.4f, 6.7f, 0.6f, D, D * 0.5f, Mat(Wainscot), false);
      Box("chair-p", px + inx, 8.1f, 1.2f, 1.1f, D, D * 0.5f, Mat(Trim), false);
      Box("crown-p", px + inx, H - 1.4f, 1.2f, 1.4f, D, D * 0.5f, Mat(Crown), false);
    }
  }

  /// <summary>The floor: one calm material with plank or grid seams, no field
  /// island — a real floor is one surface.</summary>
  void Floor(int i, float cx, Color baseCol, Color seamCol)
  {
    Box("floor" + i, cx, -1.2f, 1.2f, W, D, D * 0.5f, Mat(baseCol), false);
    if (seamCol == GroutWood)
    {
      // Oak boards: long seams running the length of the room.
      for (int b = 1; b < 6; b++)
        Box("plank", cx - W * 0.5f + b * (W / 6f), 0.02f, 0.12f, 0.4f, D, D * 0.5f, Mat(seamCol), false);
    }
    else
    {
      // Marble: a quiet grid, grout lines every 30 units.
      for (int g = 30; g < W; g += 30)
        Box("groutx", cx - W * 0.5f + g, 0, 0.14f, 0.5f, D, D * 0.5f, Mat(seamCol), false);
      for (int g = 30; g < D; g += 30)
        Box("groutz", cx, 0, 0.14f, W, 0.5f, g, Mat(seamCol), false);
    }
  }

  void PartSeg(float px, float z0, float z1)
  {
    if (z1 - z0 < 0.5f) return;
    Box("part", px, 0, H, T, z1 - z0, (z0 + z1) * 0.5f, Mat(Wall), true);
    colliders.Add(new Box2(px - T * 0.5f, px + T * 0.5f, z0, z1));
  }

  void WallSeg(int i, float xa, float xb, float z)
  {
    if (xb - xa < 0.5f) return;
    float mid = (xa + xb) * 0.5f, len = xb - xa;
    Box("wall", mid, 0, H, len, T, z, Mat(Wall), true);
    colliders.Add(new Box2(xa, xb, z - T, z + T));
    // Baseboard and wainscot on the inside face, so the south wall is a wall too.
    Box("bb-s", mid, 0, 1.4f, len, 0.9f, z + 0.45f, Mat(Trim), false);
    Box("wain-s", mid, 1.4f, 6.7f, len, 0.6f, z + 0.3f, Mat(Wainscot), false);
    Box("chair-s", mid, 8.1f, 1.2f, len, 1.1f, z + 0.5f, Mat(Trim), false);
  }

  void EndWall(float x, float z0, float z1)
  {
    Box("endw", x, 0, H, T, z0, z0 * 0.5f, Mat(Wall), true);
    colliders.Add(new Box2(x - T, x + T, 0, z0));
    Box("endw", x, 0, H, T, D - z1, (z1 + D) * 0.5f, Mat(Wall), true);
    colliders.Add(new Box2(x - T, x + T, z1, D));
    Box("endlintel", x, 16, H - 16, T, z1 - z0, (z0 + z1) * 0.5f, Mat(Wall), true);
  }

  // -- light fixtures ---------------------------------------------------------

  void Chandelier(float x, float z)
  {
    var ch = new GameObject("chandelier");
    ch.transform.position = new Vector3(x, H - 5.5f, z);
    var ring = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    ring.transform.SetParent(ch.transform);
    ring.transform.localScale = new Vector3(5, 2.2f, 5);
    ring.GetComponent<MeshRenderer>().sharedMaterial = Mat(LightCol, true, 2.2f);
    Object.Destroy(ring.GetComponent<Collider>());
    var cord = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    cord.transform.SetParent(ch.transform);
    cord.transform.localPosition = new Vector3(0, 3, 0);
    cord.transform.localScale = new Vector3(0.25f, 3, 0.25f);
    cord.GetComponent<MeshRenderer>().sharedMaterial = Mat(Metal);
    Object.Destroy(cord.GetComponent<Collider>());
    var l = ch.AddComponent<Light>();
    l.type = LightType.Point; l.color = LightCol; l.intensity = 1.4f; l.range = 95;
    lamps.Add(l); lampBase.Add(l.intensity);
  }

  void Sconce(float x, float z, float y, float intensity, float range)
  {
    var lgo = new GameObject("lamp");
    lgo.transform.position = new Vector3(x, y, z);
    var bulb = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    bulb.transform.SetParent(lgo.transform);
    bulb.transform.localScale = Vector3.one * 2.2f;
    bulb.GetComponent<MeshRenderer>().sharedMaterial = Mat(LightCol, true, 2.6f);
    Object.Destroy(bulb.GetComponent<Collider>());
    var l = lgo.AddComponent<Light>();
    l.type = LightType.Point; l.color = LightCol; l.intensity = intensity; l.range = range;
    lamps.Add(l); lampBase.Add(l.intensity);
  }

  /// <summary>A standing lamp beside the seating: post, shade, warm light.</summary>
  void FloorLamp(float x, float z)
  {
    var post = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    post.transform.position = new Vector3(x, 4.4f, z);
    post.transform.localScale = new Vector3(0.5f, 4.4f, 0.5f);
    post.GetComponent<MeshRenderer>().sharedMaterial = Mat(Metal);
    Object.Destroy(post.GetComponent<Collider>());
    var shade = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    shade.transform.position = new Vector3(x, 9.2f, z);
    shade.transform.localScale = new Vector3(3.4f, 1.4f, 3.4f);
    shade.GetComponent<MeshRenderer>().sharedMaterial = Mat(Hex("#e8c98f"), true, 1.6f);
    Object.Destroy(shade.GetComponent<Collider>());
    Sconce(x, z, 9.2f, 1.0f, 90);
  }

  void StreetLamp(float x, float z)
  {
    var post = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    post.transform.position = new Vector3(x, 9f, z);
    post.transform.localScale = new Vector3(0.6f, 9f, 0.6f);
    post.GetComponent<MeshRenderer>().sharedMaterial = Mat(Metal);
    Object.Destroy(post.GetComponent<Collider>());
    var head = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    head.transform.position = new Vector3(x, 19f, z);
    head.transform.localScale = Vector3.one * 3f;
    head.GetComponent<MeshRenderer>().sharedMaterial = Mat(LightCol, true, 2.4f);
    Object.Destroy(head.GetComponent<Collider>());
    Sconce(x, z, 19f, 0.8f, 160);
  }

  // -- the blueprint: one anchored arrangement per room -----------------------

  /// <summary>
  /// Room 0 THE LOBBY: a symmetrical conversation group — rug, sofa facing the
  /// bar's counter, a coffee table a hand's reach in front of the seat, two
  /// facing armchairs, floor lamps beside the seating, plants in the corners,
  /// concierge desk and piano against the walls.
  /// Room 1 THE BAR: the bar counter as the focal piece with a stone slab top
  /// and brass rail, four stools in front of it, bottles on a back bar shelf,
  /// two dining tables with chairs on a rug.
  /// Room 2 THE STUDY: bookshelves down the partition walls, a desk facing the
  /// windows with a chair behind it, a reading corner — two armchairs and a
  /// low table on a rug between floor lamps.
  /// </summary>
  void Layout(int i, float cx)
  {
    if (i == 0) LobbyLayout(cx);
    else if (i == 1) BarLayout(cx);
    else StudyLayout(cx);
  }

  void LobbyLayout(float cx)
  {
    // The conversation group, centred on a rug that extends past every leg.
    Rug(cx, 55, 74, 46, RugLobby, RugLobbyEdge);
    Sofa(cx, 74, 1);            // faces north, toward the bar
    CoffeeTable(cx, 55);
    Chair(cx - 21, 42, 20);        // faces north, toward the coffee table
    Chair(cx + 21, 42, 20);        // faces south, across the table
    FloorLamp(cx - 32, 78);
    FloorLamp(cx + 32, 78);
    Plant(cx - 62, 102);
    Plant(cx + 62, 102);
    // The service side: concierge desk and piano against the walls.
    Counter(cx, 14, -1);           // desk front faces the room, stone top
    Piano(cx + 52, 96);
    Pillar(cx - 51, 30);
    Pillar(cx + 51, 30);
  }

  void BarLayout(float cx)
  {
    // The bar: counter with a stone slab and a brass foot rail, bottles on a
    // shelf behind, stools in front — the focal wall of the room.
    Box("barbody", cx, 0, 4.4f, 64, 10, 84, Mat(WoodDark), true);
    Box("barslab", cx, 4.4f, 0.8f, 66, 12, 84, Mat(Wood), false);
    Box("barrail", cx, 1.6f, 0.5f, 64, 0.8f, 77.5f, Mat(Brass), false);
    colliders.Add(new Box2(cx - 33, cx + 33, 78, 90));
    // Pendants over the counter — the bar's own pool of warm light.
    for (int p = 0; p < 2; p++)
    {
      float px = cx + (p == 0 ? -16 : 16);
      var shade = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
      shade.transform.position = new Vector3(px, 15f, 84);
      shade.transform.localScale = new Vector3(3.2f, 1.2f, 3.2f);
      shade.GetComponent<MeshRenderer>().sharedMaterial = Mat(Hex("#e8c98f"), true, 1.6f);
      Object.Destroy(shade.GetComponent<Collider>());
      Sconce(px, 84, 14.2f, 0.6f, 70);
    }
    Box("backbar", cx, 0, 9f, 64, 3, 96, Mat(WoodDark), false);
    for (int s = 0; s < 2; s++)
    {
      Box("shelf", cx, 8 + s * 5, 0.6f, 56, 2.4f, 94.5f, Mat(Wood), false);
      for (int b = 0; b < 8; b++)
      {
        float bx = cx - 24 + b * 6.8f;
        var bottle = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        bottle.transform.position = new Vector3(bx, 10.4f + s * 5, 94.5f);
        bottle.transform.localScale = new Vector3(0.9f, 1.8f, 0.9f);
        bottle.GetComponent<MeshRenderer>().sharedMaterial =
          Mat(Hex(b % 3 == 0 ? "#3f6b3a" : (b % 3 == 1 ? "#7a4a2a" : "#4a5a7a")));
        Object.Destroy(bottle.GetComponent<Collider>());
      }
    }
    for (int s = 0; s < 4; s++)
      Stool(cx - 24 + s * 16, 72);
    // Two dining tables on a rug, chairs drawn up to them.
    Rug(cx, 38, 96, 44, RugBar, RugBarEdge);
    Table(cx - 26, 38); Chair(cx - 26, 26, 20); Chair(cx - 26, 50, 200);
    Table(cx + 26, 38); Chair(cx + 26, 26, 20); Chair(cx + 26, 50, 200);
    Plant(cx - 62, 8);
    Plant(cx + 62, 8);
  }

  void StudyLayout(float cx)
  {
    // The desk faces the east window; the chair sits behind it.
    Desk(cx + 35, 88);
    Chair(cx + 35, 76, 200);
    // The reading corner: two armchairs and a low table on a rug, lamps beside.
    Rug(cx, 36, 64, 40, RugStudy, RugStudyEdge);
    Chair(cx - 18, 30, 20);
    Chair(cx + 18, 42, 200);
    CoffeeTable(cx, 36);
    FloorLamp(cx - 32, 24);
    FloorLamp(cx + 32, 48);
    Plant(cx + 60, 102);
    Plant(cx + 60, 10);
    Pillar(cx + 60, 60);
    Pillar(cx + 60, 24);
  }

  // -- furniture, anchored ----------------------------------------------------

  /// <summary>A rectangular rug: field, border, and a fringe line. No collider —
  /// rugs are flat.</summary>
  void Rug(float cx, float cz, float sx, float sz, Color field, Color edge)
  {
    Box("rugedge", cx, 0.02f, 0.14f, sx, sz, cz, Mat(edge), false);
    Box("rug", cx, 0.06f, 0.14f, sx - 8, sz - 8, cz, Mat(field), false);
  }

  /// <summary>A sofa facing `face` (+1 north / -1 south): plinth seat, backrest,
  /// arms, and two cushions.</summary>
  void Sofa(float x, float z, int face)
  {
    float back = z - face * 4.4f;
    Box("sofa", x, 1.4f, 1.6f, 24, 9, z, Mat(SofaCloth), true);
    Box("sofaback", x, 3.0f, 3.2f, 24, 2.4f, back, Mat(SofaCloth), true);
    Box("sofaarmL", x - 12.6f, 1.4f, 2.6f, 2.2f, 9.5f, z, Mat(SofaCloth), true);
    Box("sofaarmR", x + 12.6f, 1.4f, 2.6f, 2.2f, 9.5f, z, Mat(SofaCloth), true);
    Box("cushionL", x - 6, 3.0f, 0.8f, 10.5f, 7.5f, z + face * 0.6f, Mat(Hex("#6d5a73")), false);
    Box("cushionR", x + 6, 3.0f, 0.8f, 10.5f, 7.5f, z + face * 0.6f, Mat(Hex("#6d5a73")), false);
    colliders.Add(new Box2(x - 13.7f, x + 13.7f, z - 5.6f, z + 5.6f));
  }

  /// <summary>A single armchair facing `face` (+1 north / -1 south).</summary>
  void Chair(float x, float z, int face)
  {
    float back = z - face * 3.6f;
    Box("chair", x, 1.4f, 1.5f, 9, 8, z, Mat(SofaClothAlt), true);
    Box("chairback", x, 2.9f, 3.4f, 9, 2f, back, Mat(SofaClothAlt), true);
    Box("chairarmL", x - 5f, 1.4f, 2.2f, 1.8f, 8f, z, Mat(SofaClothAlt), true);
    Box("chairarmR", x + 5f, 1.4f, 2.2f, 1.8f, 8f, z, Mat(SofaClothAlt), true);
    colliders.Add(new Box2(x - 5.9f, x + 5.9f, z - 4.6f, z + 4.6f));
  }

  /// <summary>A coffee table: top, apron, four legs. Low, under nothing tall.</summary>
  void CoffeeTable(float x, float z)
  {
    Box("ctop", x, 2.2f, 0.7f, 14, 8, z, Mat(Wood), false);
    Box("capron", x, 1.6f, 0.6f, 12.5f, 6.5f, z, Mat(WoodDark), false);
    for (int sx = -1; sx <= 1; sx += 2)
      for (int sz = -1; sz <= 1; sz += 2)
      {
        var leg = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        leg.transform.position = new Vector3(x + sx * 5.8f, 0.8f, z + sz * 2.8f);
        leg.transform.localScale = new Vector3(0.5f, 0.8f, 0.5f);
        leg.GetComponent<MeshRenderer>().sharedMaterial = Mat(WoodDark);
        Object.Destroy(leg.GetComponent<Collider>());
      }
    colliders.Add(new Box2(x - 7, x + 7, z - 4, z + 4, false));
  }

  /// <summary>A writing desk with drawers, facing north.</summary>
  void Desk(float x, float z)
  {
    Box("desktop", x, 3.6f, 0.8f, 26, 12, z, Mat(Wood), false);
    Box("drawerL", x - 9, 0, 3.6f, 7, 10.5f, z, Mat(WoodDark), true);
    Box("drawerR", x + 9, 0, 3.6f, 7, 10.5f, z, Mat(WoodDark), true);
    for (int k = 0; k < 2; k++)
      Box("pull", x + (k == 0 ? -9 : 9), 2.2f, 0.5f, 2.4f, 0.6f, z - 5.4f, Mat(Brass), false);
    // A ledger and an inkpot on top, because the desk is used.
    Box("ledger", x - 5, 4.4f, 0.5f, 6, 4.4f, z, Mat(Hex("#7a3a30")), false);
    Box("inkpot", x + 7, 4.4f, 1.2f, 1.6f, 1.6f, z + 2, Mat(Hex("#20242e")), false);
    colliders.Add(new Box2(x - 13, x + 13, z - 6, z + 6));
  }

  /// <summary>A bookshelf against a partition wall, `face` = the room side
  /// (+1 east / -1 west), filled with books.</summary>
  void Shelf(float x, float z, float length)
  {
    float d = 4;   // depth
    Box("shelfback", x, 0, 13, 1.2f, length, z, Mat(WoodDark), false);
    for (int s = 0; s < 3; s++)
    {
      Box("shelfboard", x, 1.2f + s * 4.2f, 0.6f, d, length, z, Mat(Wood), false);
      for (int b = 0; b < 10; b++)
      {
        float bz = z - length * 0.5f + 3 + b * (length - 6) / 9f;
        var book = GameObject.CreatePrimitive(PrimitiveType.Cube);
        book.transform.position = new Vector3(x + (x < 0 ? 1.4f : -1.4f), 3.1f + s * 4.2f, bz);
        book.transform.localScale = new Vector3(2.2f, 3f, 1.4f);
        book.GetComponent<MeshRenderer>().sharedMaterial =
          Mat(Hex(((b * 7 + s * 3) % 5) switch { 0 => "#7a3a30", 1 => "#3f6b3a", 2 => "#4a5a7a", 3 => "#8a6a30", _ => "#5a4160" }));
        Object.Destroy(book.GetComponent<Collider>());
      }
    }
    Box("shelftop", x, 12.6f, 0.8f, d + 0.6f, length + 0.6f, z, Mat(Wood), false);
    colliders.Add(new Box2(x - d * 0.5f - 0.6f, x + d * 0.5f + 0.6f, z - length * 0.5f, z + length * 0.5f));
  }

  /// <summary>A bar stool: post, seat, foot ring.</summary>
  void Stool(float x, float z)
  {
    var post = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    post.transform.position = new Vector3(x, 2.6f, z);
    post.transform.localScale = new Vector3(0.6f, 2.6f, 0.6f);
    post.GetComponent<MeshRenderer>().sharedMaterial = Mat(Metal);
    Object.Destroy(post.GetComponent<Collider>());
    var seat = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    seat.transform.position = new Vector3(x, 5.4f, z);
    seat.transform.localScale = new Vector3(3.6f, 0.7f, 3.6f);
    seat.GetComponent<MeshRenderer>().sharedMaterial = Mat(Wood);
    Object.Destroy(seat.GetComponent<Collider>());
    colliders.Add(new Box2(x - 1.8f, x + 1.8f, z - 1.8f, z + 1.8f, false));
  }

  void Table(float x, float z)
  {
    Box("table", x, 3.1f, 1.1f, 20, 10, z, Mat(Wood), false);
    colliders.Add(new Box2(x - 10, x + 10, z - 5, z + 5, false));
    for (int sx = -1; sx <= 1; sx += 2)
      for (int sz = -1; sz <= 1; sz += 2)
      {
        var leg = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        leg.transform.position = new Vector3(x + sx * 8.6f, 1.55f, z + sz * 3.6f);
        leg.transform.localScale = new Vector3(0.7f, 1.55f, 0.7f);
        leg.GetComponent<MeshRenderer>().sharedMaterial = Mat(Wood);
        Object.Destroy(leg.GetComponent<Collider>());
      }
  }

  void Plant(float x, float z)
  {
    var pot = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    pot.transform.position = new Vector3(x, 1.6f, z);
    pot.transform.localScale = new Vector3(3.4f, 1.6f, 3.4f);
    pot.GetComponent<MeshRenderer>().sharedMaterial = Mat(Pot);
    Object.Destroy(pot.GetComponent<Collider>());
    var leaf = GameObject.CreatePrimitive(PrimitiveType.Sphere);
    leaf.transform.position = new Vector3(x, 5.4f, z);
    leaf.transform.localScale = new Vector3(6.4f, 6.8f, 6.4f);
    leaf.GetComponent<MeshRenderer>().sharedMaterial = Mat(Leaf);
    Object.Destroy(leaf.GetComponent<Collider>());
    colliders.Add(new Box2(x - 2, x + 2, z - 2, z + 2, false));
  }

  void Counter(float x, float z, int side)
  {
    Box("counter", x, 2.2f, 2.1f, 34, 9, z, Mat(Wood), true);
    Box("countertop", x, 4.4f, 0.7f, 35.5f, 10.5f, z, Mat(Stone), false);
    colliders.Add(new Box2(x - 17, x + 17, z - 4.5f, z + 4.5f));
  }

  void Piano(float x, float z)
  {
    Box("piano", x, 2.6f, 2.5f, 26, 15, z, Mat(Hex("#17141c")), true);
    Box("keys", x, 2.2f, 0.8f, 22, 3.4f, z - 8.4f, Mat(Hex("#e8e4da")), false);
    Box("bench", x, 1.4f, 1.4f, 12, 4.5f, z - 14, Mat(WoodDark), true);
    colliders.Add(new Box2(x - 13, x + 13, z - 16.5f, z + 7.5f));
  }

  void Pillar(float x, float z)
  {
    var p = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    p.transform.position = new Vector3(x, H * 0.5f, z);
    p.transform.localScale = new Vector3(5f, H * 0.5f, 5f);
    p.GetComponent<MeshRenderer>().sharedMaterial = Mat(Stone);
    Object.Destroy(p.GetComponent<Collider>());
    var cap = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
    cap.transform.position = new Vector3(x, H - 1.6f, z);
    cap.transform.localScale = new Vector3(6.4f, 0.8f, 6.4f);
    cap.GetComponent<MeshRenderer>().sharedMaterial = Mat(Accent);
    Object.Destroy(cap.GetComponent<Collider>());
    colliders.Add(new Box2(x - 2.6f, x + 2.6f, z - 2.6f, z + 2.6f));
  }

  // -- primitives ---------------------------------------------------------------

  /// <summary>A box from y0 up to y0+h, centred on (cx, cz) in x/z.</summary>
  GameObject Box(string name, float cx, float y0, float h, float sx, float sz, float cz, Material m, bool collider)
  {
    var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
    go.name = name;
    go.transform.position = new Vector3(cx, y0 + h * 0.5f, cz);
    go.transform.localScale = new Vector3(sx, h, sz);
    go.GetComponent<MeshRenderer>().sharedMaterial = m;
    if (!collider) Object.Destroy(go.GetComponent<Collider>());
    return go;
  }
}