import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

describe('biomarkers section removal', () => {
  it('removes the Progress entry while preserving stored data support', () => {
    const progress = read('client/screens/ProgressScreen.tsx');
    const store = read('src/store.tsx');
    const types = read('shared/types.ts');

    expect(progress).not.toContain('Biomarkers');
    expect(progress).not.toContain('Biomarker name');
    expect(progress).not.toContain('Add biomarker');
    expect(progress).not.toContain('biomarkerName');
    expect(progress).not.toContain('biomarkerValue');
    expect(progress).toContain('>Body</Text>');
    expect(progress).toContain('>Photos</Text>');
    expect(store).toContain('biomarkers');
    expect(types).toContain('BiomarkerLog');
  });
});
