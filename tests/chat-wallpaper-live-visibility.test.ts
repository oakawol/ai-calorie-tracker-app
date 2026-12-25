import { readFileSync } from 'node:fs';
import { transpileModule, JsxEmit, ScriptTarget, ModuleKind } from 'typescript';
import { describe, expect, it } from 'vitest';
import { findChatTheme } from '../shared/chatThemes';

const screen = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const theme = findChatTheme('premium-rose-quartz')!;

// Execute the actual JSX wallpaper branches with light element fixtures.
// This proves the heavy-room flag controls motion, not artwork visibility.
function renderLayer(overrides: Record<string, unknown> = {}) {
  const start = screen.indexOf('      {wallpaperLayerReady && !showWallpaperPhoto && activeTheme');
  const end = screen.indexOf('      {/* Keep the composer', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const snippet = 'const render = () => <>{' + 'null}' + screen.slice(start, end) + '</>;';
  const code = transpileModule(snippet, { compilerOptions: { target: ScriptTarget.ES2022, jsx: JsxEmit.React, module: ModuleKind.None } }).outputText;
  const bindings = {
    React: { createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({ type, props: props ?? {}, children }), Fragment: 'Fragment' },
    AnimatedChatWallpaper: 'Artwork',
    View: 'View', FastImage: 'Photo', StyleSheet: { absoluteFill: {} },
    wallpaperLayerReady: true, showWallpaperPhoto: false, activeTheme: theme,
    heavyChat: true, chatScrolling: false, showWallpaper: false,
    roomWallpaperPreference: { animation: true, dimness: 0.3 }, wallpaperPhotoUri: null,
    ...overrides,
  };
  return new Function(...Object.keys(bindings), code + ';return render()')(...Object.values(bindings)) as { children: any[] };
}
describe('live chat wallpaper matches preview even in media-heavy rooms', () => {
  it('renders the same Rose Quartz art with static motion policy in heavy chat', () => {
    const layer = renderLayer().children.find(x => x?.type === 'Artwork');
    expect(layer.props).toMatchObject({ theme, staticOnly: true, paused: true, dimness: 0.3 });
    const light = renderLayer({ heavyChat: false }).children.find(x => x?.type === 'Artwork');
    expect(light.props).toMatchObject({ staticOnly: false, paused: false });
  });
  it('renders custom photos and their dim overlay in heavy chat without touch interception', () => {
    const layers = renderLayer({ showWallpaperPhoto: true, activeTheme: null, wallpaperPhotoUri: 'data:image/jpeg;base64,AA==' }).children;
    expect(layers.find(x => x?.type === 'Artwork')).toBeUndefined();
    const wrapper = layers.find(x => x?.type === 'View');
    expect(wrapper.props.pointerEvents).toBe('none');
    expect(wrapper.children.find((x: any) => x?.type === 'Photo').props).toMatchObject({ uri: 'data:image/jpeg;base64,AA==', resizeMode: 'cover' });
    expect(wrapper.children.find((x: any) => x?.type === 'View').props.style[1].opacity).toBeCloseTo(0.195);
  });
  it('keeps clean mode and the pre-reveal loading shell free of wallpaper work', () => {
    for (const flags of [{ activeTheme: null, showWallpaperPhoto: false }, { wallpaperLayerReady: false }, { wallpaperLayerReady: false, activeTheme: null, showWallpaperPhoto: true }]) {
      expect(renderLayer(flags).children.filter(x => x && typeof x === 'object')).toHaveLength(0);
    }
    expect(screen).toContain("const headerBackground = wallpaperLayerReady && (showWallpaperPhoto || activeTheme) ? 'transparent' : wallpaperBaseColor");
  });
});
