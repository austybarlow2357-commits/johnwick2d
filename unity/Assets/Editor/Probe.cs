using UnityEditor;
using UnityEngine;
public static class Probe
{
  [MenuItem("Job/Probe")]
  public static void Run()
  {
    string[] names = { "Standard", "Legacy Shaders/Diffuse", "Legacy Shaders/VertexLit", "Sprites/Default", "UI/Default", "Hidden/Internal-Colored", "Hidden/InternalErrorShader", "Skybox/Procedural" };
    foreach (var n in names) Debug.Log("FIND " + n + " => " + (Shader.Find(n) != null ? "yes" : "NULL"));
  }

  /// <summary>Print every room collider that blocks the point a walker stands at,
  /// plus the door gaps — for diagnosing "why did the walk stop here".</summary>
  [MenuItem("Job/Dump")]
  public static void Dump()
  {
    var r = new Rooms().Build(1337);
    float x = 175.3f, z = 49.3f, rad = 1.5f;
    foreach (var b in r.colliders)
      if (x + rad >= b.minX && x - rad <= b.maxX && z + rad >= b.minZ && z - rad <= b.maxZ)
        Debug.Log("BLOCK x " + b.minX + ".." + b.maxX + " z " + b.minZ + ".." + b.maxZ);
    foreach (var b in r.colliders)
      if (b.minX <= 300 && b.maxX >= 75 && b.minZ <= 50.8f && b.maxZ >= 47.8f)
        Debug.Log("LANE x " + b.minX + ".." + b.maxX + " z " + b.minZ + ".." + b.maxZ);
    Debug.Log("DOORS " + string.Join(" | ", r.innerDoors.ConvertAll(v => v.x + "," + v.y)));
  }
}
