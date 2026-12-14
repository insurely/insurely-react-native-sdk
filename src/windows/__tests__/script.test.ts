// Copyright © 2026 Insurely AB. All rights reserved.

import { describe, expect, it, jest } from '@jest/globals';

import {
  WINDOW_CLOSES_ITSELF,
  WINDOW_CLOSE_PATCH,
  WINDOW_OPEN_PATCH,
  buildReplaceLocationScript,
  buildWindowClosedScript,
  parseWindowMessage,
} from '../script';

const BLOCKS = 'https://blocks.insurely.com';

interface StandIn {
  closed: boolean;
  opener: unknown;
  location: { href: string; replace(url: string): void };
  close(): void;
}

/** Blocks' page, as far as the patch can tell. */
const blocksPage = () => {
  const told: unknown[] = [];
  const nativeOpen = jest.fn((..._args: unknown[]) => 'the WebView’s own');
  const win: Record<string, unknown> = {
    location: { origin: BLOCKS, href: `${BLOCKS}/data-aggregation` },
    open: nativeOpen,
    ReactNativeWebView: {
      postMessage: (data: string) => told.push(JSON.parse(data)),
    },
  };
  const run = (script: string) =>
    // eslint-disable-next-line no-new-func
    new Function('window', 'URL', script)(win, URL);
  run(WINDOW_OPEN_PATCH);
  const open = (...args: unknown[]) =>
    (win.open as (...a: unknown[]) => unknown)(...args);
  return { win, told, nativeOpen, open, run };
};

describe('WINDOW_OPEN_PATCH', () => {
  it("opens a window on Blocks' own origin over the app", () => {
    const { told, nativeOpen, open } = blocksPage();

    const opened = open('/psd2/consent?connecting=1', '_blank') as StandIn;

    expect(nativeOpen).not.toHaveBeenCalled();
    expect(opened.closed).toBe(false);
    expect(told).toEqual([
      {
        insurelySdk: 'window',
        action: 'open',
        id: 1,
        url: `${BLOCKS}/psd2/consent?connecting=1`,
      },
    ]);
  });

  it('sends the window on, as Blocks does once the login has its consent', () => {
    const { told, open } = blocksPage();
    const opened = open(`${BLOCKS}/psd2/consent`, '_blank') as StandIn;
    // Blocks cuts the window's way back to its page at once
    opened.opener = null;

    opened.location.replace('https://bank.example/login');

    expect(told.at(-1)).toEqual({
      insurelySdk: 'window',
      action: 'navigate',
      id: 1,
      url: 'https://bank.example/login',
    });
    expect(opened.location.href).toBe('https://bank.example/login');
  });

  it('lets the page close the window, once', () => {
    const { told, open } = blocksPage();
    const opened = open(`${BLOCKS}/psd2/consent`, '_blank') as StandIn;

    opened.close();
    opened.close();
    opened.location.replace('https://bank.example/login');

    expect(opened.closed).toBe(true);
    expect(told).toHaveLength(2);
    expect(told.at(-1)).toEqual({
      insurelySdk: 'window',
      action: 'close',
      id: 1,
    });
  });

  it('shows the page that the user closed the window', () => {
    const { open, run } = blocksPage();
    const first = open(`${BLOCKS}/psd2/consent`, '_blank') as StandIn;
    const second = open(`${BLOCKS}/psd2/consent`, '_blank') as StandIn;

    run(buildWindowClosedScript(1));

    expect(first.closed).toBe(true);
    expect(second.closed).toBe(false);
  });

  it('leaves every other window to the WebView', () => {
    const { told, nativeOpen, open } = blocksPage();

    expect(open('https://insurely.com/privacy', '_blank')).toBe(
      'the WebView’s own'
    );
    open(`${BLOCKS}/data-aggregation`, '_top');
    open('', '_blank');
    open(undefined);

    expect(nativeOpen).toHaveBeenCalledTimes(4);
    expect(told).toEqual([]);
  });

  it('is applied once per page', () => {
    const { win, run } = blocksPage();
    const patched = win.open;

    run(WINDOW_OPEN_PATCH);

    expect(win.open).toBe(patched);
  });

  it('gives the page no window when React Native cannot be told', () => {
    const { win, open } = blocksPage();
    win.ReactNativeWebView = undefined;

    expect(open(`${BLOCKS}/psd2/consent`, '_blank')).toBeNull();
  });
});

describe('parseWindowMessage', () => {
  it('reads what the patch sends', () => {
    expect(
      parseWindowMessage(
        '{"action":"open","id":1,"url":"https://a.example/","insurelySdk":"window"}'
      )
    ).toEqual({ action: 'open', id: 1, url: 'https://a.example/' });
    expect(
      parseWindowMessage('{"action":"close","id":2,"insurelySdk":"window"}')
    ).toEqual({ action: 'close', id: 2 });
  });

  it("is nothing for Blocks' own messages and for malformed ones", () => {
    expect(parseWindowMessage('{"name":"APP_LOADED"}')).toBeNull();
    expect(
      parseWindowMessage('{"name":"X","value":{"insurelySdk":"window"}}')
    ).toBeNull();
    expect(
      parseWindowMessage('{"action":"open","id":1,"insurelySdk":"window"}')
    ).toBeNull();
    expect(
      parseWindowMessage('{"action":"close","id":"1","insurelySdk":"window"}')
    ).toBeNull();
    expect(parseWindowMessage('"insurelySdk" not json')).toBeNull();
  });
});

describe('WINDOW_CLOSE_PATCH', () => {
  it('tells React Native when a page in the window closes it', () => {
    const posted: string[] = [];
    const win = {
      close: () => {},
      ReactNativeWebView: { postMessage: (data: string) => posted.push(data) },
    };
    // eslint-disable-next-line no-new-func
    new Function('window', WINDOW_CLOSE_PATCH)(win);

    win.close();

    expect(posted).toEqual([WINDOW_CLOSES_ITSELF]);
  });
});

describe('buildReplaceLocationScript', () => {
  it('cannot be broken out of by the address', () => {
    const script = buildReplaceLocationScript(
      'https://a.example/?q="</script> '
    );

    expect(script).not.toContain('</script>');
    expect(script).not.toContain(' ');
    const replace = jest.fn();
    // eslint-disable-next-line no-new-func
    new Function('window', script)({ location: { replace } });
    expect(replace).toHaveBeenCalledWith('https://a.example/?q="</script> ');
  });
});
