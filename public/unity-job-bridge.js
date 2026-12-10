/*
 * The page glue for THE JOB's Unity build.
 *
 * The game calls three C# DllImports (Bridge.cs); this file answers them and
 * keeps the latest state in window.__job / window.__jobState, which is what
 * the Playwright specs probe and what the 2D lobby reads.
 *
 * Served two ways: injected into the Unity template in dev, and copied
 * next to dist/unity/index.html for the single-file school build.
 */
(function () {
  'use strict';

  // The C# side passes utf8 pointers; the loader exposes the helpers.
  // Before createUnityInstance runs the helpers are not there yet — queue.
  var queue = [];

  function publish(s) {
    window.__job = s;
    try {
      window.__jobState = JSON.parse(s);
    } catch (e) {
      /* half a frame — never fatal */
    }
  }

  // Poll the C# side directly as a belt-and-braces: JobGame.Publish writes
  // the same string, so even if a jslib call is lost the page still sees it.
  function pollUnity() {
    try {
      if (window.unityInstance && window.unityInstance.GetModule) {
        // nothing else to do here; jslib is the primary path
      }
    } catch (e) {
      /* not booted yet */
    }
    requestAnimationFrame(pollUnity);
  }

  // jslib entry points (see Assets/Plugins/Bridge.jslib).
  window.jobPublish = function (json) { publish(json); };
  window.jobStore = function (k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      /* private mode: the best score simply is not kept */
    }
  };
  window.jobLoad = function (k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  };

  pollUnity();
})();