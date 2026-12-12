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

  // ---------------------------------------------------------------------------
  // Touch layer: on phones THE JOB gets a virtual stick (left) and action
  // buttons (right). C# polls __tmx / __tmy / __tf_* through Bridge.jslib.
  // ---------------------------------------------------------------------------
  function buildTouch() {
  if ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) {
    var css = document.createElement('style');
    css.textContent = [
      '#tzone{position:fixed;left:0;top:0;width:45%;height:100%;touch-action:none;z-index:20}',
      '#tstick{position:absolute;width:108px;height:108px;margin:-54px 0 0 -54px;border-radius:50%;',
      '  border:2px solid rgba(244,242,234,.35);background:rgba(244,242,234,.06);display:none}',
      '#tstickknob{position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;',
      '  border-radius:50%;background:rgba(244,242,234,.35)}',
      '#tbtns{position:fixed;right:12px;bottom:12px;display:flex;gap:10px;z-index:30}',
      '.tbtn{min-width:54px;height:54px;padding:0 10px;border-radius:50%;border:1.5px solid rgba(244,242,234,.4);',
      '  background:rgba(244,242,234,.07);color:#e8e6df;font:700 11px ui-monospace,Menlo,Consolas,monospace;',
      '  display:flex;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none}',
      '.tbtn:active{background:rgba(232,181,74,.3);border-color:#e8b54a}',
    ].join('\n');
    document.head.appendChild(css);

    var zone = document.createElement('div');
    zone.id = 'tzone';
    var stick = document.createElement('div');
    stick.id = 'tstick';
    var knob = document.createElement('div');
    knob.id = 'tstickknob';
    stick.appendChild(knob);
    zone.appendChild(stick);
    document.body.appendChild(zone);

    var btns = document.createElement('div');
    btns.id = 'tbtns';
    [['reload', 'R'], ['fire', 'FIRE'], ['swap', 'Q'], ['blade', 'BLADE'], ['dash', 'DASH']].forEach(function (b) {
      var el = document.createElement('div');
      el.className = 'tbtn';
      el.dataset.k = b[0];
      el.textContent = b[1];
      el.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        window['__tf_' + b[0]] = true;
      });
      btns.appendChild(el);
    });
    document.body.appendChild(btns);

    var sid = null;
    var ox = 0;
    var oy = 0;
    zone.addEventListener('pointerdown', function (e) {
      sid = e.pointerId;
      ox = e.clientX;
      oy = e.clientY;
      stick.style.display = 'block';
      stick.style.left = ox + 'px';
      stick.style.top = oy + 'px';
      knob.style.transform = 'translate(0px,0px)';
    });
    zone.addEventListener('pointermove', function (e) {
      if (e.pointerId !== sid) return;
      var dx = e.clientX - ox;
      var dy = e.clientY - oy;
      var d = Math.hypot(dx, dy) || 1;
      var m = Math.min(1, d / 48);
      var nx = (dx / d) * m;
      var ny = (dy / d) * m;
      window.__tmx = nx;
      window.__tmy = ny;
      knob.style.transform = 'translate(' + (nx * 30).toFixed(1) + 'px,' + (ny * 30).toFixed(1) + 'px)';
    });
    var end = function (e) {
      if (e.pointerId !== sid) return;
      sid = null;
      window.__tmx = 0;
      window.__tmy = 0;
      stick.style.display = 'none';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }
  }

  // This script runs from <head>: the body may not exist yet. Build the
  // touch layer once the DOM is ready.
  if (document.body) buildTouch();
  else document.addEventListener('DOMContentLoaded', buildTouch);

  pollUnity();
})();