using System.Runtime.InteropServices;

/// <summary>
/// The page around the Unity build: game state out as JSON, the best score
/// through localStorage. Outside WebGL the calls are no-ops and the game
/// still runs — the HUD simply is not watched.
/// </summary>
public static class Bridge
{
#if UNITY_WEBGL && !UNITY_EDITOR
  [DllImport("__Internal")] private static extern void jobPublish(string json);
  [DllImport("__Internal")] private static extern void jobStore(string k, string v);
  [DllImport("__Internal")] private static extern string jobLoad(string k);
#else
  private static void jobPublish(string json) { }
  private static void jobStore(string k, string v) { }
  private static string jobLoad(string k) { return null; }
#endif

  public static void Publish(string json) { jobPublish(json); }
  public static void Store(string k, string v) { jobStore(k, v); }
  public static string Load(string k) { return jobLoad(k) ?? ""; }
}