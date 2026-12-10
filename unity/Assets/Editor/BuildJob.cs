using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

/// <summary>
/// THE JOB's build button: put one JobGame into a scene, save it, and build
/// the WebGL version into ../public/unity so the 2D game's title screen can
/// walk straight over to it. Run it with:
///   Unity.exe -batchmode -quit -projectPath unity -executeMethod BuildJob.Run
/// </summary>
public static class BuildJob
{
  const string ScenePath = "Assets/Scenes/Job.unity";
  const string OutPath = "../public/unity";

  [MenuItem("Job/Build THE JOB (WebGL)")]
  public static void Run()
  {
    Directory.CreateDirectory("Assets/Scenes");
    Scene scene;
    if (File.Exists(ScenePath))
      scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
    else
      scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

    var go = GameObject.Find("JobGame");
    if (go == null) go = new GameObject("JobGame");
    if (go.GetComponent<JobGame>() == null) go.AddComponent<JobGame>();

    // Every material in the game is made at runtime, so the shader packer
    // would ship no lit shaders at all — Shader.Find("Standard") then
    // returns null inside the player. Plant one keeper per shader the runtime
    // creates; something in the build keeps each of them alive.
    var std = Shader.Find("Standard");
    const string matPath = "Assets/JobStandard.mat";
    if (std != null && !File.Exists(matPath))
    {
      AssetDatabase.CreateAsset(new Material(std), matPath);
      AssetDatabase.SaveAssets();
      AssetDatabase.Refresh();
    }
    var stdMat = AssetDatabase.LoadAssetAtPath<Material>(matPath);
    if (stdMat != null)
    {
      // Placed in the SAVED scene on purpose: the shader packer only ships
      // what a build scene references, and JobGame's runtime materials would
      // otherwise leave every Shader.Find null inside the player.
      var kept = new GameObject("KeptShaders");
      kept.transform.position = new Vector3(0, -6, 0);
      var keepers = new Material[]
      {
        stdMat,
        new Material(Shader.Find("Legacy Shaders/Diffuse")),
        new Material(Shader.Find("Legacy Shaders/VertexLit")),
        new Material(Shader.Find("Sprites/Default")),
        new Material(Shader.Find("UI/Default")),
        new Material(Shader.Find("Hidden/Internal-Colored")),
        new Material(Shader.Find("Hidden/InternalErrorShader")),
      };
      for (int i = 0; i < keepers.Length; i++)
      {
        if (keepers[i] == null || keepers[i].shader == null) continue;
        var part = GameObject.CreatePrimitive(PrimitiveType.Cube);
        part.name = "Keeper" + i;
        part.transform.SetParent(kept.transform);
        part.transform.localPosition = new Vector3(i * 2, 0, 0);
        part.GetComponent<MeshRenderer>().sharedMaterial = keepers[i];
      }
    }

    EditorSceneManager.MarkSceneDirty(scene);
    EditorSceneManager.SaveScene(scene, ScenePath);
    EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };

    // An earlier edit persisted a project template name; 6.7's resolver
    // only knows the shipped ones, so put the default back. The page glue
    // is patched in after the build instead (see below).
    var ps = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset")[0]);
    ps.FindProperty("webGLTemplate").stringValue = "APPLICATION:Default";
    ps.ApplyModifiedProperties();

    var opts = new BuildPlayerOptions
    {
      scenes = new[] { ScenePath },
      locationPathName = OutPath,
      target = BuildTarget.WebGL,
      options = BuildOptions.CleanBuildCache,
    };
    var report = BuildPipeline.BuildPlayer(opts);
    if (report.summary.result != BuildResult.Succeeded)
    {
      Debug.LogError("THE JOB build failed: " + report.summary.result);
      EditorApplication.Exit(1);
    }

    // 6.7's WebGL postprocessor cannot resolve project templates
    // (UpdateHTMLTemplatePath throws), so patch the built page instead:
    // the specs probe window.__job, which the bridge script publishes.
    char sep = Path.DirectorySeparatorChar;
    string page = (OutPath + sep + "index.html");
    if (File.Exists(page))
    {
      string html = File.ReadAllText(page);
      if (!html.Contains("unity-job-bridge"))
      {
        html = html.Replace("</head>", "  <script src=\"./unity-job-bridge.js\"></script>\n  </head>");
        File.WriteAllText(page, html);
      }
      string glue = OutPath + sep + "unity-job-bridge.js";
      if (!File.Exists(glue))
        File.Copy("../public/unity-job-bridge.js", glue);
      // Unity 6's loader gunzips what the server labels Content-Encoding:
      // gzip, so the page must ask for the PLAIN names while the server
      // serves the .gz files under them.
      html = File.ReadAllText(page);
      html = html.Replace("unity.data.gz", "unity.data")
                 .Replace("unity.framework.js.gz", "unity.framework.js")
                 .Replace("unity.wasm.gz", "unity.wasm");
      File.WriteAllText(page, html);
    }
    Debug.Log("THE JOB built into " + OutPath);
  }
}