// Copyright © 2026 Insurely AB. All rights reserved.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';

import { InsurelyView } from '../InsurelyView';
import { WINDOW_CLOSES_ITSELF } from '../windows/script';

const mockWebViewInstance = {
  injectJavaScript: jest.fn(),
  reload: jest.fn(),
  goBack: jest.fn(),
};

jest.mock('react-native-webview', () => {
  const { View } = require('react-native');
  const { useImperativeHandle } = require('react');
  return {
    WebView: jest.fn((props: { ref?: unknown }) => {
      useImperativeHandle(props.ref, () => mockWebViewInstance);
      return <View testID="webview" />;
    }),
  };
});
jest.mock('../links/openUrl', () => ({
  performAction: jest.fn(() => Promise.resolve(null)),
}));
jest.mock('../native/NativeInsurelyHttp', () => ({
  __esModule: true,
  default: { execute: jest.fn() },
}));

const { WebView } = require('react-native-webview');
const { performAction } = require('../links/openUrl');
const config = { customerId: 'c1', configName: 'cfg' };
const BLOCKS_ORIGIN = 'https://blocks.test.insurely.com';
const CONSENT = `${BLOCKS_ORIGIN}/psd2/consent?connecting=1`;

interface WebViewProps {
  source: { uri: string };
  onMessage: (event: { nativeEvent: { data: string; url: string } }) => void;
  onLoadEnd?: () => void;
  onShouldStartLoadWithRequest: (request: {
    url: string;
    isTopFrame: boolean;
  }) => boolean;
}

/** The props each WebView was last rendered with: Blocks first, then its window. */
const webViews = (): WebViewProps[] => {
  const latest = new Map<string, WebViewProps>();
  for (const [props] of WebView.mock.calls as [WebViewProps][]) {
    latest.set(
      props.source.uri.startsWith(`${BLOCKS_ORIGIN}/psd2`)
        ? 'window'
        : 'blocks',
      props
    );
  }
  return [latest.get('blocks')!, latest.get('window')!];
};

const fromBlocks = async (message: Record<string, unknown>) => {
  await act(async () => {
    webViews()[0]!.onMessage({
      nativeEvent: {
        data: JSON.stringify({ ...message, insurelySdk: 'window' }),
        url: `${BLOCKS_ORIGIN}/`,
      },
    });
  });
};

const lastScript = () =>
  mockWebViewInstance.injectJavaScript.mock.calls.at(-1)![0] as string;

beforeEach(() => {
  WebView.mockClear();
  performAction.mockClear();
  mockWebViewInstance.injectJavaScript.mockClear();
});

describe('InsurelyView, a window Blocks opens', () => {
  it('is shown over the app, and kept from the integrator', async () => {
    const onEvent = jest.fn();
    const view = await render(
      <InsurelyView environment="test" config={config} onEvent={onEvent} />
    );
    expect(view.queryByTestId('insurely-window')).toBeNull();

    await fromBlocks({ action: 'open', id: 1, url: CONSENT });

    expect(view.getByTestId('insurely-window')).toBeTruthy();
    expect(webViews()[1]!.source.uri).toBe(CONSENT);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('is not opened on another site', async () => {
    const view = await render(
      <InsurelyView environment="test" config={config} />
    );

    await fromBlocks({ action: 'open', id: 1, url: 'https://evil.example/' });

    expect(view.queryByTestId('insurely-window')).toBeNull();
    // Blocks sees it as closed
    expect(lastScript()).toContain('__insurelyWindowClosed');
  });

  it('is sent on to the bank once its first page has loaded', async () => {
    await render(<InsurelyView environment="test" config={config} />);
    await fromBlocks({ action: 'open', id: 1, url: CONSENT });
    await act(async () => webViews()[1]!.onLoadEnd?.());

    await fromBlocks({
      action: 'navigate',
      id: 1,
      url: 'https://bank.example/login',
    });

    expect(lastScript()).toBe(
      'window.location.replace("https://bank.example/login"); true;'
    );
  });

  it('is sent on even when Blocks does so before the window is shown', async () => {
    const next = `${BLOCKS_ORIGIN}/psd2/consent?step=2`;
    await render(<InsurelyView environment="test" config={config} />);
    const { onMessage } = webViews()[0]!;
    const send = (message: Record<string, unknown>) =>
      onMessage({
        nativeEvent: {
          data: JSON.stringify({ ...message, insurelySdk: 'window' }),
          url: `${BLOCKS_ORIGIN}/`,
        },
      });

    // Both before React renders again
    await act(async () => {
      send({ action: 'open', id: 1, url: CONSENT });
      send({ action: 'navigate', id: 1, url: next });
    });

    expect(webViews()[1]!.source.uri).toBe(next);
  });

  it('is not sent on for another window', async () => {
    await render(<InsurelyView environment="test" config={config} />);
    await fromBlocks({ action: 'open', id: 2, url: CONSENT });
    await act(async () => webViews()[1]!.onLoadEnd?.());
    mockWebViewInstance.injectJavaScript.mockClear();

    await fromBlocks({
      action: 'navigate',
      id: 1,
      url: 'https://bank.example/login',
    });

    expect(mockWebViewInstance.injectJavaScript).not.toHaveBeenCalled();
  });

  it('closes when its page closes it, and Blocks is told', async () => {
    const view = await render(
      <InsurelyView environment="test" config={config} />
    );
    await fromBlocks({ action: 'open', id: 1, url: CONSENT });

    await act(async () => {
      webViews()[1]!.onMessage({
        nativeEvent: {
          data: WINDOW_CLOSES_ITSELF,
          url: 'https://bank.example/',
        },
      });
    });

    expect(view.queryByTestId('insurely-window')).toBeNull();
    expect(lastScript()).toContain('__insurelyWindowClosed(1)');
  });

  it('closes when Blocks closes it', async () => {
    const view = await render(
      <InsurelyView environment="test" config={config} />
    );
    await fromBlocks({ action: 'open', id: 1, url: CONSENT });

    await fromBlocks({ action: 'close', id: 1 });

    expect(view.queryByTestId('insurely-window')).toBeNull();
  });

  it("hands a bank's app link to the device", async () => {
    await render(<InsurelyView environment="test" config={config} />);
    await fromBlocks({ action: 'open', id: 1, url: CONSENT });
    const { onShouldStartLoadWithRequest } = webViews()[1]!;

    expect(
      onShouldStartLoadWithRequest({
        url: 'https://bank.example/login',
        isTopFrame: true,
      })
    ).toBe(true);
    expect(
      onShouldStartLoadWithRequest({ url: 'bankid:///?x=1', isTopFrame: true })
    ).toBe(false);
    expect(performAction).toHaveBeenCalledWith(
      { kind: 'browser', url: 'bankid:///?x=1' },
      expect.anything()
    );
  });
});
