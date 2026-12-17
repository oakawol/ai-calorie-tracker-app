import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('windows lint resolver', () => {
  it('uses explicit react native export conditions and main fields', () => {
    const config = read('eslint.config.js');
    expect(config).toContain("'import/resolver'");
    expect(config).toContain('conditionNames: resolverConditions');
    expect(config).toContain('conditions: resolverConditions');
    expect(config).toContain("'react-native'");
    expect(config).toContain("mainFields: ['react-native', 'types', 'typings', 'module', 'main']");
    expect(config).toContain("moduleDirectory: ['node_modules']");
    expect(config).toContain('alwaysTryTypes: true');
  });

  it('keeps unresolved import checking enabled', () => {
    const config = read('eslint.config.js');
    expect(config).not.toContain("'import/no-unresolved': 'off'");
    expect(config).not.toContain('"import/no-unresolved": "off"');
    expect(config).not.toContain("'import/no-unresolved': 0");
  });
});
