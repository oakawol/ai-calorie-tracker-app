// Minimal local types so typecheck works before the native package lands.
// The real package ships with the next native build.
declare module 'react-native-webview' {
  import type { Component } from 'react';
  import type { StyleProp, ViewStyle } from 'react-native';

  export interface WebViewMessageEvent {
    nativeEvent: { data: string };
  }

  export interface WebViewNavigationRequest {
    url: string;
    isTopFrame: boolean;
  }

  export interface WebViewProps {
    style?: StyleProp<ViewStyle>;
    source: { html: string; baseUrl?: string } | { uri: string };
    javaScriptEnabled?: boolean;
    domStorageEnabled?: boolean;
    allowsInlineMediaPlayback?: boolean;
    mediaPlaybackRequiresUserAction?: boolean;
    allowsFullscreenVideo?: boolean;
    allowsBackForwardNavigationGestures?: boolean;
    javaScriptCanOpenWindowsAutomatically?: boolean;
    setSupportMultipleWindows?: boolean;
    scrollEnabled?: boolean;
    nestedScrollEnabled?: boolean;
    bounces?: boolean;
    overScrollMode?: 'always' | 'content' | 'never';
    originWhitelist?: string[];
    onMessage?: (event: WebViewMessageEvent) => void;
    onShouldStartLoadWithRequest?: (request: WebViewNavigationRequest) => boolean;
    onError?: () => void;
    onHttpError?: () => void;
    onContentProcessDidTerminate?: () => void;
    onRenderProcessGone?: () => void;
  }

  export class WebView extends Component<WebViewProps> {
    injectJavaScript(script: string): void;
  }

  export default WebView;
}
