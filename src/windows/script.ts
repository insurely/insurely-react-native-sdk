// Copyright © 2026 Insurely AB. All rights reserved.

/**
 * The windows Blocks opens with `window.open`.
 *
 * For a login at the user's bank (a PSD2 login) Blocks opens one of its own
 * pages in a new window, sends that window on to the consent and the bank with
 * `location.replace`, and waits for it to come back and close itself. A
 * WebView has no windows: iOS loads the page in place of Blocks, and Android
 * loads it where nobody can see it. Either way the login can never finish.
 *
 * So `window.open` is replaced in Blocks' page. A window that starts on
 * Blocks' own origin becomes a second WebView that React Native shows over the
 * app (`BlocksWindow`), and the page gets a stand-in for the window it asked
 * for: enough of `Window` to send it on, close it and see that it has closed.
 * Every other `window.open` goes to the WebView as before, which hands another
 * site to the device's browser.
 */

/** What the page tells React Native about a window, over the bridge. */
export type WindowMessage =
  | { action: 'open'; id: number; url: string }
  | { action: 'navigate'; id: number; url: string }
  | { action: 'close'; id: number };

/** Marks a bridge message as the SDK's own, not one Blocks posted. */
const MARKER = 'window';

/**
 * Goes inside the script `buildInjectedScript` runs in Blocks' page. It talks
 * to React Native directly, not through `window.postMessage`, so none of this
 * reaches the integrator's `onEvent`.
 */
export const WINDOW_OPEN_PATCH = `
  if (!window.__insurelyWindowsPatched) {
    window.__insurelyWindowsPatched = true;
    var nativeOpen = window.open;
    var openWindows = {};
    var lastWindowId = 0;
    var tell = function(message) {
      message.insurelySdk = ${JSON.stringify(MARKER)};
      window.ReactNativeWebView.postMessage(JSON.stringify(message));
    };
    var resolveUrl = function(url) {
      try {
        return new URL(String(url), window.location.href);
      } catch (error) {
        return null;
      }
    };

    window.open = function(url, target) {
      var resolved = url ? resolveUrl(url) : null;
      var replacesPage = target === '_self' || target === '_top' || target === '_parent';
      if (replacesPage || !resolved || resolved.origin !== window.location.origin) {
        return nativeOpen.apply(window, arguments);
      }

      var id = ++lastWindowId;
      var href = resolved.href;
      var standIn = { closed: false, opener: window };
      var navigate = function(next) {
        var to = resolveUrl(next);
        if (standIn.closed || !to) return;
        href = to.href;
        tell({ action: 'navigate', id: id, url: href });
      };
      var location = {
        replace: navigate,
        assign: navigate,
        toString: function() { return href; }
      };
      Object.defineProperty(location, 'href', {
        get: function() { return href; },
        set: navigate
      });
      Object.defineProperty(standIn, 'location', {
        get: function() { return location; },
        set: navigate
      });
      standIn.focus = function() {};
      standIn.blur = function() {};
      standIn.postMessage = function() {};
      standIn.close = function() {
        if (standIn.closed) return;
        standIn.closed = true;
        delete openWindows[id];
        tell({ action: 'close', id: id });
      };

      try {
        tell({ action: 'open', id: id, url: href });
      } catch (error) {
        // As when a browser blocks a popup
        return null;
      }
      openWindows[id] = standIn;
      return standIn;
    };

    window.__insurelyWindowClosed = function(id) {
      var standIn = openWindows[id];
      if (!standIn) return;
      standIn.closed = true;
      delete openWindows[id];
    };
  }
`;

/** Tells Blocks' page that the window it opened is gone. */
export function buildWindowClosedScript(id: number): string {
  return `(function() {
  if (typeof window.__insurelyWindowClosed === 'function') {
    window.__insurelyWindowClosed(${JSON.stringify(id)});
  }
})(); true;`;
}

/** A message from `WINDOW_OPEN_PATCH`, or null for anything else. */
export function parseWindowMessage(raw: string): WindowMessage | null {
  // Cheap, and nearly every message is one of Blocks' own
  if (!raw.includes('"insurelySdk"')) return null;

  let message: Record<string, unknown>;
  try {
    message = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!message || message.insurelySdk !== MARKER) return null;

  const { action, id, url } = message;
  if (typeof id !== 'number') return null;
  if (action === 'close') return { action, id };
  if ((action === 'open' || action === 'navigate') && typeof url === 'string') {
    return { action, id, url };
  }
  return null;
}

/** What a page in the window posts when it calls `window.close()`. */
export const WINDOW_CLOSES_ITSELF = 'insurely-sdk:window-closes-itself';

/**
 * Runs in every page the window loads. A WebView doesn't tell React Native
 * about `window.close()`, so the page does. It carries nothing else: the
 * window's pages are the bank's as well as Blocks'.
 */
export const WINDOW_CLOSE_PATCH = `(function() {
  window.close = function() {
    try {
      window.ReactNativeWebView.postMessage(${JSON.stringify(WINDOW_CLOSES_ITSELF)});
    } catch (error) {
      // Nothing to tell: the window stays open until the user closes it.
    }
  };
})(); true;`;

/** `location.replace` in the window's page: the page it was on leaves its history. */
export function buildReplaceLocationScript(url: string): string {
  const literal = JSON.stringify(url)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `window.location.replace(${literal}); true;`;
}
