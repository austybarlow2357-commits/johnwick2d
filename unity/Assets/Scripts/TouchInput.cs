using System.Runtime.InteropServices;
using UnityEngine;

/// <summary>
/// The page's touch layer for THE JOB: a virtual stick and action buttons,
/// polled from jslib every frame. Outside WebGL (editor, specs) every read
/// is zero, so keyboard play never changes.
/// </summary>
public static class TouchInput
{
#if UNITY_WEBGL && !UNITY_EDITOR
  [DllImport("__Internal")] private static extern float touchMoveX();
  [DllImport("__Internal")] private static extern float touchMoveY();
  [DllImport("__Internal")] private static extern float touchFlag(string name);
  [DllImport("__Internal")] private static extern float touchIsTouch();

  public static float MoveX => touchMoveX();
  public static float MoveY => touchMoveY();

  /** One-shot: true once per press, then cleared. */
  public static bool Flag(string name) => touchFlag(name) > 0.5f;

  /** True when the page is driven by touches (phones/tablets). */
  public static bool IsTouch => touchIsTouch() > 0.5f;
#else
  public static float MoveX => 0f;
  public static float MoveY => 0f;
  public static bool Flag(string name) => false;
  public static bool IsTouch => false;
#endif
}