using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// The HUD, built entirely in code: hearts top-left, the ledger top-right,
/// the chamber counter at the bottom, banners in the middle, the end screen
/// over everything. No scenes, no prefabs — the build script adds one
/// MonoBehaviour and this draws the rest of the interface.
/// </summary>
public class Hud : MonoBehaviour
{
  static Font font;

  public static Font F()
  {
    if (font != null) return font;
    try { font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); } catch { /* older runtime */ }
    if (font == null)
    {
      try { font = Resources.GetBuiltinResource<Font>("Arial.ttf"); } catch { /* none at all */ }
    }
    return font;
  }

  Text score, banner, sub, hintL, hintR, magText, resume, endTitle, endRows, endPrompt, tracker, callout, tonic, espresso;
  readonly Text[] feed = new Text[3];
  readonly float[] feedT = new float[3];
  Image flash, endPanel;
  readonly Image[] hearts = new Image[6];
  readonly Image[] mags = new Image[6];
  float bannerT;
  float calloutT;

  public void Build()
  {
    var go = new GameObject("hud", typeof(RectTransform), typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
    go.transform.SetParent(transform, false);
    var canvas = go.GetComponent<Canvas>();
    canvas.renderMode = RenderMode.ScreenSpaceOverlay;
    canvas.sortingOrder = 10;
    var sc = go.GetComponent<CanvasScaler>();
    sc.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
    sc.referenceResolution = new Vector2(1280, 720);
    sc.matchWidthOrHeight = 0.5f;
    var rootT = go.transform;

    flash = Img(rootT, new Vector2(0, 0), new Vector2(1, 1), Vector2.zero, new Color(0.85f, 0.2f, 0.2f, 0));
    flash.transform.SetAsFirstSibling();

    // Hearts, top-left.
    for (int i = 0; i < 6; i++)
      hearts[i] = Img(rootT, new Vector2(0, 1), new Vector2(0, 1), new Vector2(18 + i * 30, -44), new Vector2(24, 24), Rooms.Hex("#ff6b6b"));
    tracker = Txt(rootT, new Vector2(0, 1), new Vector2(18, -78), 13, Rooms.Hex("#9aa0ad"), TextAnchor.UpperLeft);
    tracker.text = "THE TRACKER";

    // The ledger, top-right.
    score = Txt(rootT, new Vector2(1, 1), new Vector2(-18, -14), 17, Rooms.Hex("#f2d98a"), TextAnchor.UpperRight);
    score.alignment = TextAnchor.UpperRight;
    SetLedgerWidth(score);

    // The kill feed, under the ledger: the last three names that fell,
    // newest on top — the same corner the 2D run keeps it in.
    for (int i = 0; i < 3; i++)
    {
      feed[i] = Txt(rootT, new Vector2(1, 1), new Vector2(-18, -152 - i * 19), 12,
        Rooms.Hex("#c9c6bd"), TextAnchor.UpperRight);
      feed[i].text = "";
    }

    // The chamber, bottom-centre.
    magText = Txt(rootT, new Vector2(0.5f, 0), new Vector2(0, 46), 15, Rooms.Hex("#e8e6df"), TextAnchor.LowerCenter);
    for (int i = 0; i < 6; i++)
      mags[i] = Img(rootT, new Vector2(0.5f, 0), new Vector2(-75 + i * 26, 18), new Vector2(20, 14), Rooms.Hex("#e8b54a"));

    hintL = Txt(rootT, new Vector2(0, 0), new Vector2(18, 14), 12, Rooms.Hex("#ff8f8f"), TextAnchor.LowerLeft);
    hintL.text = "DAISY IS INSIDE";
    hintR = Txt(rootT, new Vector2(1, 0), new Vector2(-18, 14), 12, Rooms.Hex("#9aa0ad"), TextAnchor.LowerRight);
    hintR.text = "ESC — RELEASE THE MOUSE  ·  Q — THE LOBBY";

    banner = Txt(rootT, new Vector2(0.5f, 0.5f), new Vector2(0, 64), 46, Rooms.Hex("#f2d98a"), TextAnchor.MiddleCenter);
    sub = Txt(rootT, new Vector2(0.5f, 0.5f), new Vector2(0, 12), 15, Rooms.Hex("#c9c6bd"), TextAnchor.MiddleCenter);
    // The multi-kill callout rides above the banner, in the same orange as 2D.
    callout = Txt(rootT, new Vector2(0.5f, 0.74f), new Vector2(0, 0), 34, Rooms.Hex("#ff9a5a"), TextAnchor.MiddleCenter);
    // The tonic countdown rides under the callout: heavy hands, timed.
    tonic = Txt(rootT, new Vector2(0.5f, 0.665f), new Vector2(0, 0), 15, Rooms.Hex("#f2d98a"), TextAnchor.MiddleCenter);
    // The espresso countdown rides under the tonic: fast hands, timed.
    espresso = Txt(rootT, new Vector2(0.5f, 0.62f), new Vector2(0, 0), 15, Rooms.Hex("#8fd6e6"), TextAnchor.MiddleCenter);
    callout.color = new Color(1f, 0.6f, 0.35f, 0);
    resume = Txt(rootT, new Vector2(0.5f, 0.5f), new Vector2(0, -46), 16, Rooms.Hex("#f4f2ea"), TextAnchor.MiddleCenter);
    resume.text = "CLICK TO RESUME";
    resume.gameObject.SetActive(false);

    // The end screen.
    endPanel = Img(rootT, new Vector2(0, 0), new Vector2(1, 1), Vector2.zero, new Color(0.03f, 0.03f, 0.05f, 0.86f));
    endTitle = Txt(rootT, new Vector2(0.5f, 0.5f), new Vector2(0, 110), 52, Rooms.Hex("#f2d98a"), TextAnchor.MiddleCenter);
    endRows = Txt(rootT, new Vector2(0.5f, 0.5f), new Vector2(0, -6), 18, Rooms.Hex("#e8e6df"), TextAnchor.MiddleCenter);
    endPrompt = Txt(rootT, new Vector2(0.5f, 0.5f), new Vector2(0, -150), 14, Rooms.Hex("#9aa0ad"), TextAnchor.MiddleCenter);
    endPanel.gameObject.SetActive(false);
    endTitle.gameObject.SetActive(false);
    endRows.gameObject.SetActive(false);
    endPrompt.gameObject.SetActive(false);
  }

  static void SetLedgerWidth(Text t)
  {
    var rt = (RectTransform)t.transform;
    rt.sizeDelta = new Vector2(420, 110);
  }

  static Text Txt(Transform parent, Vector2 anchor, Vector2 pos, int size, Color c, TextAnchor align)
  {
    var go = new GameObject("t", typeof(RectTransform), typeof(Text));
    go.transform.SetParent(parent, false);
    var rt = (RectTransform)go.transform;
    rt.anchorMin = rt.anchorMax = anchor;
    rt.pivot = new Vector2(anchor.x, anchor.y);
    rt.sizeDelta = new Vector2(760, 64);
    rt.anchoredPosition = pos;
    var t = go.GetComponent<Text>();
    t.font = F();
    t.fontSize = size;
    t.color = c;
    t.alignment = align;
    t.horizontalOverflow = HorizontalWrapMode.Overflow;
    t.verticalOverflow = VerticalWrapMode.Overflow;
    t.raycastTarget = false;
    return t;
  }

  static Image Img(Transform parent, Vector2 anchor, Vector2 pos, Vector2 size, Color c)
  {
    return Img(parent, anchor, pos, pos, size, c);
  }

  static Image Img(Transform parent, Vector2 anchor, Vector2 pos, Vector2 anchorOffset, Vector2 size, Color c)
  {
    var go = new GameObject("i", typeof(RectTransform), typeof(Image));
    go.transform.SetParent(parent, false);
    var rt = (RectTransform)go.transform;
    bool stretch = size.x <= 0 && size.y <= 0;
    rt.anchorMin = anchor;
    rt.anchorMax = stretch ? new Vector2(1, 1) : anchor;
    rt.pivot = new Vector2(anchor.x, anchor.y);
    rt.sizeDelta = stretch ? Vector2.zero : size;
    rt.anchoredPosition = stretch ? Vector2.zero : anchorOffset;
    var im = go.GetComponent<Image>();
    im.color = c;
    im.raycastTarget = false;
    return im;
  }

  public void Banner(string a, string b)
  {
    banner.text = a;
    sub.text = b;
    bannerT = 2.6f;
  }

  /// <summary>The multi-kill callout: slams in over 0.18s, fades over 0.3s.</summary>
  public void Callout(string t)
  {
    if (!callout) return;
    callout.text = t;
    calloutT = 1.1f;
  }

  /// <summary>The kill feed: push a fallen name; the newest sits on top.</summary>
  public void Feed(string name)
  {
    for (int i = feed.Length - 1; i > 0; i--)
    {
      feed[i].text = feed[i - 1].text;
      feedT[i] = feedT[i - 1];
    }
    feed[0].text = name;
    feedT[0] = 3f;
  }

  /// <summary>Barks the dog has landed this job: the ledger counts every one.</summary>
  public int barks;

  /// <summary>The names still in the feed, newest first, pipe-separated.</summary>
  public string FeedJoined()
  {
    var s = new System.Text.StringBuilder();
    for (int i = 0; i < feed.Length; i++)
      if (feedT[i] > 0)
      {
        if (s.Length > 0) s.Append('|');
        s.Append(feed[i].text);
      }
    return s.ToString();
  }

  /// <summary>The tonic countdown: seconds of heavy hands left, or silence.</summary>
  public void Tonic(float s)
  {
    if (!tonic) return;
    if (s <= 0.05f)
    {
      tonic.color = new Color(0.949f, 0.851f, 0.541f, 0);
      return;
    }
    tonic.text = "THE TONIC  ·  ×2 DAMAGE  ·  " + Mathf.Ceil(s) + "s";
    tonic.color = new Color(0.949f, 0.851f, 0.541f, 0.92f);
  }

  /// <summary>The espresso countdown: seconds of fast hands left, or silence.</summary>
  public void Espresso(float s)
  {
    if (!espresso) return;
    if (s <= 0.05f)
    {
      espresso.color = new Color(0.561f, 0.839f, 0.902f, 0);
      return;
    }
    espresso.text = "THE ESPRESSO  ·  FAST HANDS  ·  " + Mathf.Ceil(s) + "s";
    espresso.color = new Color(0.561f, 0.839f, 0.902f, 0.92f);
  }

  public void Tick(float dt)
  {
    if (bannerT > 0)
    {
      bannerT -= dt;
      float a = bannerT > 0.6f ? 1 : Mathf.Max(0, bannerT / 0.6f);
      banner.color = new Color(0.949f, 0.851f, 0.541f, a);
      sub.color = new Color(0.788f, 0.776f, 0.741f, a);
      if (bannerT <= 0) { banner.color = new Color(0.949f, 0.851f, 0.541f, 0); sub.color = new Color(0.788f, 0.776f, 0.741f, 0); }
    }
    if (calloutT > 0)
    {
      calloutT -= dt;
      float age = 1.1f - calloutT;
      float a = age < 0.1f ? age / 0.1f : Mathf.Clamp01(calloutT / 0.3f);
      float s = age < 0.18f ? 1f + (1f - age / 0.18f) * 0.5f : 1f;
      callout.color = new Color(1f, 0.6f, 0.35f, a);
      ((RectTransform)callout.transform).localScale = Vector3.one * s;
      if (calloutT <= 0)
      {
        callout.color = new Color(1f, 0.6f, 0.35f, 0);
        ((RectTransform)callout.transform).localScale = Vector3.one;
      }
    }
    // The kill feed ages out: three seconds, newest brightest, the rest dim.
    for (int i = 0; i < feed.Length; i++)
    {
      if (feedT[i] <= 0) continue;
      feedT[i] -= dt;
      if (feedT[i] <= 0)
      {
        feedT[i] = 0;
        feed[i].text = "";
        continue;
      }
      feed[i].color = i == 0 ? Rooms.Hex("#c9c6bd") : Rooms.Hex("#6b6f7d");
    }
  }

  public void ShowResume(bool on) { if (resume) resume.gameObject.SetActive(on); }

  public void SetHp(int hp)
  {
    for (int i = 0; i < 6; i++)
      hearts[i].color = i < hp ? Rooms.Hex("#ff6b6b") : Rooms.Hex("#3a2430");
  }

  public void SetMag(int mag, bool reloading)
  {
    for (int i = 0; i < 6; i++)
      mags[i].color = i < mag ? Rooms.Hex("#e8b54a") : Rooms.Hex("#3a3325");
    magText.text = reloading ? "RIFLE — RELOADING" : "RIFLE — " + mag + " IN THE CHAMBER";
  }

  /// <summary>
  /// THE BLADE is out: no chamber, no magazine — instructions instead.
  /// </summary>
  public void SetBlade()
  {
    for (int i = 0; i < 6; i++)
      mags[i].color = Rooms.Hex("#3a3325");
    magText.text = "THE BLADE — SWEEP · SLICE";
  }

  public void SetLedger(int score, string best, int wave, int kills, int combo)
  {
    score_text = "SCORE " + score.ToString("000000") + "\nBEST " + best
      + "\nWAVE " + (wave) + " / 5  ·  KILLS " + kills
      + (combo > 1 ? "\nGUN KATA ×" + combo : "");
    if (this.score) this.score.text = score_text;
  }
  string score_text;

  public void Flash(float a)
  {
    if (flash) flash.color = new Color(0.85f, 0.2f, 0.2f, Mathf.Clamp01(a));
  }

  public void End(string title, string rows, string prompt)
  {
    endPanel.gameObject.SetActive(true);
    endTitle.gameObject.SetActive(true);
    endRows.gameObject.SetActive(true);
    endPrompt.gameObject.SetActive(true);
    endTitle.text = title;
    endRows.text = rows;
    endPrompt.text = prompt;
  }
}