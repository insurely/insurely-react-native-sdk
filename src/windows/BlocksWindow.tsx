// Copyright © 2026 Insurely AB. All rights reserved.

import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewNavigation,
} from 'react-native-webview';

import { hostOf, pageTitle } from './pageTitle';
import {
  WINDOW_CLOSES_ITSELF,
  WINDOW_CLOSE_PATCH,
  buildReplaceLocationScript,
} from './script';

export interface BlocksWindowHandle {
  /** Sends the window on to `url`, as `location.replace` does. */
  navigate(url: string): void;
}

export interface BlocksWindowProps {
  /** The page the window opens on. Later pages come through `navigate`. */
  url: string;
  /** The close button's name, for screen readers. */
  closeLabel: string;
  onClose: () => void;
  /** A link the window can't load itself, such as a bank's app. */
  onOpenOutside: (url: string) => void;
}

/** Schemes a WebView loads itself. Anything else belongs to another app. */
const LOADS_IN_WINDOW = /^(https?|about|blob|data):/i;

/**
 * A window Blocks opened, shown over the app: a bar with a close button and
 * the page's title, such as Blocks' "Connect to Demo Bank", and the page
 * under it. A page with no title of its own gets its host there.
 *
 * It is a sheet on iOS and covers the screen on Android. Android's back
 * button goes back in the window, then closes it.
 */
export const BlocksWindow = forwardRef<BlocksWindowHandle, BlocksWindowProps>(
  function BlocksWindowComponent(
    { url, closeLabel, onClose, onOpenOutside },
    ref
  ) {
    const webViewRef = useRef<WebView<{}>>(null);
    // The address the WebView was told to load. Changed only while its first
    // page is still on its way; after that the page is sent on from inside.
    const [source, setSource] = useState(url);
    const hasLoaded = useRef(false);
    const canGoBack = useRef(false);
    const [title, setTitle] = useState<string | null>(null);
    const [host, setHost] = useState(() => hostOf(url));
    const isDark = useColorScheme() === 'dark';

    useImperativeHandle(
      ref,
      () => ({
        navigate(next) {
          if (hasLoaded.current && webViewRef.current) {
            webViewRef.current.injectJavaScript(
              buildReplaceLocationScript(next)
            );
          } else {
            setSource(next);
          }
        },
      }),
      []
    );

    const handleNavigationStateChange = useCallback(
      (state: WebViewNavigation) => {
        canGoBack.current = state.canGoBack;
        setHost(hostOf(state.url));
        // While a page loads, the title is still the one of the page before
        setTitle(state.loading ? null : pageTitle(state.title, state.url));
      },
      []
    );

    const handleMessage = useCallback(
      (event: WebViewMessageEvent) => {
        if (event.nativeEvent.data === WINDOW_CLOSES_ITSELF) onClose();
      },
      [onClose]
    );

    const handleShouldStartLoad = useCallback(
      (request: { url: string; isTopFrame?: boolean }) => {
        if (LOADS_IN_WINDOW.test(request.url)) return true;
        // A bank's app, or BankID
        onOpenOutside(request.url);
        return false;
      },
      [onOpenOutside]
    );

    const handleRequestClose = useCallback(() => {
      // iOS has already put the sheet away when it asks
      if (Platform.OS === 'android' && canGoBack.current) {
        webViewRef.current?.goBack();
        return;
      }
      onClose();
    }, [onClose]);

    const colors = isDark ? DARK : LIGHT;

    return (
      <Modal
        visible
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined}
        // Under the status bar on every Android version, so one inset fits all
        statusBarTranslucent
        onRequestClose={handleRequestClose}
      >
        <View
          style={[styles.window, { backgroundColor: colors.surface }]}
          testID="insurely-window"
        >
          <View style={[styles.bar, { borderBottomColor: colors.divider }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              hitSlop={8}
              onPress={onClose}
              style={styles.close}
              testID="insurely-window-close"
            >
              <View
                style={[
                  styles.closeLine,
                  styles.closeLineDown,
                  { backgroundColor: colors.text },
                ]}
              />
              <View
                style={[
                  styles.closeLine,
                  styles.closeLineUp,
                  { backgroundColor: colors.text },
                ]}
              />
            </Pressable>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[styles.title, { color: colors.text }]}
              testID="insurely-window-title"
            >
              {title ?? host}
            </Text>
          </View>
          <WebView<{}>
            ref={webViewRef}
            style={styles.page}
            source={{ uri: source }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            // A link the bank's page opens in a new window loads in this one
            setSupportMultipleWindows={false}
            injectedJavaScriptBeforeContentLoaded={WINDOW_CLOSE_PATCH}
            injectedJavaScript={WINDOW_CLOSE_PATCH}
            onMessage={handleMessage}
            onLoadEnd={() => {
              hasLoaded.current = true;
            }}
            onNavigationStateChange={handleNavigationStateChange}
            onShouldStartLoadWithRequest={handleShouldStartLoad}
          />
        </View>
      </Modal>
    );
  }
);

const LIGHT = { surface: '#ffffff', text: '#1c1b1f', divider: '#cac4d0' };
const DARK = { surface: '#1c1b1f', text: '#e6e1e5', divider: '#49454f' };

const styles = StyleSheet.create({
  window: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  close: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeLine: {
    position: 'absolute',
    width: 18,
    height: 2,
    borderRadius: 1,
  },
  closeLineDown: { transform: [{ rotate: '45deg' }] },
  closeLineUp: { transform: [{ rotate: '-45deg' }] },
  title: {
    flex: 1,
    marginLeft: 4,
    marginRight: 16,
    fontSize: 16,
    fontWeight: '600',
  },
  page: { flex: 1 },
});
