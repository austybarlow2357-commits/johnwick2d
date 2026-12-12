mergeInto(LibraryManager.library, {
  /** Touch layer in: the page writes these globals; C# polls them per frame. */
  touchMoveX: function () {
    return window.__tmx || 0;
  },
  touchMoveY: function () {
    return window.__tmy || 0;
  },
  /** One-shot button flags: read clears, so a press is never double-counted.
   *  A flag named with a leading ~ sticks: probes want a held switch, not a
   *  press. */
  touchFlag: function (namePtr) {
    var n = UTF8ToString(namePtr);
    var key = '__tf_' + n;
    if (n.charAt(0) === '~') return window[key] ? 1 : 0;
    var v = !!window[key];
    window[key] = false;
    return v ? 1 : 0;
  },

  /** Whether the page is touch-driven. */
  touchIsTouch: function () {
    return ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) ? 1 : 0;
  },

  /** Game state out: JSON in, page global. */
  jobPublish: function (jsonPtr) {
    var s = UTF8ToString(jsonPtr);
    window.__job = s;
    try {
      window.__jobState = JSON.parse(s);
    } catch (e) {
      /* half a frame, never fatal */
    }
  },

  /** The ledger out: localStorage write that survives reloads. */
  jobStore: function (keyPtr, valPtr) {
    try {
      localStorage.setItem(UTF8ToString(keyPtr), UTF8ToString(valPtr));
    } catch (e) {
      /* private mode: the best score simply is not kept */
    }
  },

  /** The ledger back. The allocation is inlined: a second jslib function
   *  is not guaranteed to be in scope at call time in a Unity 6 build. */
  jobLoad: function (keyPtr) {
    var v = null;
    try {
      v = localStorage.getItem(UTF8ToString(keyPtr));
    } catch (e) {
      v = null;
    }
    if (!v) return 0;
    var len = lengthBytesUTF8(v) + 1;
    var ptr = _malloc(len);
    stringToUTF8(v, ptr, len);
    return ptr;
  },
});