mergeInto(LibraryManager.library, {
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