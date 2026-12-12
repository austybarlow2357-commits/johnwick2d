using UnityEngine;

/// <summary>
/// First person, on foot, inside the building. WASD against the yaw, mouse
/// for the eyes, Shift for the dash — the same contract the 2D run keeps.
/// The camera rides the head; the body is a circle against the walls.
/// </summary>
public class PlayerFPS : MonoBehaviour
{
  public const float Eye = 6.2f;
  public const float Radius = 1.7f;

  public Camera cam;
  public Rooms rooms;

  public Vector3 pos;
  public float yaw = 90f, pitch;
  public int hp = 6, maxHp = 6;
  public float hurtT, invulnT, dashT, dashCd, bobT;
  /** THE TONIC: seconds of ×2 damage left on the clock. */
  public float tonicT;
  /** THE ESPRESSO: seconds of fast hands left on the clock. */
  public float espressoT;
  /** The sidearm's magazine: the gunner's gun, carried like the blade. */
  public bool hasSidearm;
  public int sideAmmo = 2;
  Vector2 dashDir;
  /** The last wish vector this frame — for the bridge's own eyes. */
  public Vector2 lastMove;
  /** The dash-echo clock: the suit leaves ghosts behind it. */
  public float ghostT;
  /** The job, so the dash can leave its echoes through him. */
  public JobGame game;

  public void Update0(float dt, bool active)
  {
    if (active && tonicT > 0) tonicT = Mathf.Max(0, tonicT - dt);
    if (active && espressoT > 0) espressoT = Mathf.Max(0, espressoT - dt);
    // On a touch device the stick's horizontal axis turns the head: there
    // is no mouse to look with, and pointer lock eats the touch stream.
    if (active && TouchInput.IsTouch && Mathf.Abs(TouchInput.MoveX) > 0.2f)
      yaw += TouchInput.MoveX * 140f * dt;

    if (active)
    {
      yaw += Input.mousePositionDelta.x * 0.11f;
      pitch = Mathf.Clamp(pitch - Input.mousePositionDelta.y * 0.11f, -78f, 78f);
    }

    Vector2 dir = Vector2.zero;
    if (active)
    {
      float f = (Input.GetKey(KeyCode.W) ? 1 : 0) - (Input.GetKey(KeyCode.S) ? 1 : 0);
      float s = (Input.GetKey(KeyCode.D) ? 1 : 0) - (Input.GetKey(KeyCode.A) ? 1 : 0);
      // The page's virtual stick overrides the keyboard when it is held.
      if (Mathf.Abs(TouchInput.MoveY) > 0.15f || Mathf.Abs(TouchInput.MoveX) > 0.15f) {
        f = -TouchInput.MoveY;
        s = TouchInput.MoveX;
      }
      if (f != 0 || s != 0)
      {
        Vector2 wish = new Vector2(s, f).normalized;
        float sy = Mathf.Sin(yaw * Mathf.Deg2Rad), cy = Mathf.Cos(yaw * Mathf.Deg2Rad);
        // forward = (sin, cos), right = (cos, -sin) in (x, z)
        dir = new Vector2(wish.y * sy + wish.x * cy, wish.y * cy - wish.x * sy);
      }
      if ((Input.GetKeyDown(KeyCode.LeftShift) || TouchInput.Flag("dash")) && dashCd <= 0 && dir.sqrMagnitude > 0.01f)
      {
        dashT = 0.16f;
        dashCd = 1.15f;
        dashDir = dir;
      }
    }
    dashCd = Mathf.Max(0, dashCd - dt);
    invulnT = Mathf.Max(0, invulnT - dt);
    hurtT = Mathf.Max(0, hurtT - dt);

    Vector2 move = dir;
    lastMove = dir;
    // The espresso buys fast feet, the same as the 2D run.
    float speed = 24f * (espressoT > 0 ? 1.18f : 1f);
    if (dashT > 0)
    {
      move = dashDir;
      speed = 62f;
      dashT -= dt;
      // The suit leaves ghosts behind it: an echo every 50ms of the dash.
      ghostT -= dt;
      if (ghostT <= 0)
      {
        ghostT = 0.05f;
        game.SpawnGhost(pos, yaw);
      }
    }
    bool walking = move.sqrMagnitude > 0.0001f;
    if (walking)
    {
      pos.x += move.x * speed * dt;
      pos.z += move.y * speed * dt;
      bobT += dt * (dashT > 0 ? 19f : 10f);
    }
    pos = Collide.Resolve(pos, Radius, rooms.colliders);

    float bob = walking ? Mathf.Sin(bobT) * 0.14f : 0;
    cam.transform.SetPositionAndRotation(
      new Vector3(pos.x, Eye + bob, pos.z),
      Quaternion.Euler(pitch, yaw, 0));
  }

  public void Hurt(int n)
  {
    if (invulnT > 0) return;
    hp -= n;
    invulnT = 0.9f;
    hurtT = 0.35f;
  }
}