import React from 'react';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import LottiePlayer, { hasLottieNativeView } from '../client/LottiePlayer.web';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (node: React.ReactNode) => string;
};

describe('web Lottie fallback', () => {
  it('renders the chat search fallback without loading a native animation module', () => {
    const props = { source: {}, sourceKey: 'search', width: 24, height: 24 };
    expect(hasLottieNativeView()).toBe(false);
    expect(renderToStaticMarkup(React.createElement(LottiePlayer, {
      ...props, fallback: React.createElement('span', null, 'Search'),
    }))).toBe('<span>Search</span>');
    expect(renderToStaticMarkup(React.createElement(LottiePlayer, props))).toBe('');
  });
});
