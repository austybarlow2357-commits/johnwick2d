using System.Collections.Generic;
using UnityEngine;

/// <summary>A circle sliding against axis-aligned footprints. Two passes so a
/// corner squeeze cannot push anyone through a wall.</summary>
public static class Collide
{
  public static Vector3 Resolve(Vector3 pos, float r, List<Box2> cols)
  {
    for (int pass = 0; pass < 2; pass++)
    {
      foreach (var b in cols)
      {
        float cx = Mathf.Clamp(pos.x, b.minX, b.maxX);
        float cz = Mathf.Clamp(pos.z, b.minZ, b.maxZ);
        float dx = pos.x - cx, dz = pos.z - cz;
        float d2 = dx * dx + dz * dz;
        if (d2 > r * r) continue;
        if (d2 > 1e-6f)
        {
          float d = Mathf.Sqrt(d2);
          pos.x = cx + (dx / d) * r;
          pos.z = cz + (dz / d) * r;
        }
        else
        {
          // Dead centre inside the box: leave along the shallowest side.
          float pl = pos.x - b.minX + r, pr = b.maxX - pos.x + r;
          float pd = pos.z - b.minZ + r, pu = b.maxZ - pos.z + r;
          float m = Mathf.Min(Mathf.Min(pl, pr), Mathf.Min(pd, pu));
          if (m == pl) pos.x = b.minX - r;
          else if (m == pr) pos.x = b.maxX + r;
          else if (m == pd) pos.z = b.minZ - r;
          else pos.z = b.maxZ + r;
        }
      }
    }
    return pos;
  }
}