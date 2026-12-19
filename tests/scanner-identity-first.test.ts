import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanScannerIdentity } from '../shared/scannerIdentity';

describe('scanner identity first', () => {
  it('shows exact packet name and a clean line without invented macros', () => {
    expect(cleanScannerIdentity({
      food_type: 'packet',
      food_name: 'Amul Protein Buttermilk',
      brand: 'Amul',
      description: 'A refreshing buttermilk choice.',
      confidence: 'high',
    })).toEqual({
      foodName: 'Amul Protein Buttermilk',
      description: 'A refreshing buttermilk choice.',
      foodType: 'packet',
      brand: 'Amul',
      confidence: 'high',
    });
    const cleaned = cleanScannerIdentity({
      food_name: 'Amul Protein Buttermilk',
      description: 'It has 15 g protein and 84 calories.',
      confidence: 'high',
    });
    expect(cleaned?.description).toContain('Loading the exact macros');
    expect(cleaned?.description).not.toContain('84');
  });

  it('rejects not food and unknown identity', () => {
    expect(cleanScannerIdentity({ food_type: 'not_food', food_name: 'Yellow Dal' })).toBeNull();
    expect(cleanScannerIdentity({ food_name: 'Unknown' })).toBeNull();
    expect(cleanScannerIdentity(null)).toBeNull();
  });

  it('stays on the loading screen while identity and macros update in place', () => {
    const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    const sheet = readFileSync('client/AiProcessing.tsx', 'utf8');
    const scanner = readFileSync('src/services/aiMealScanner.ts', 'utf8');
    const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
    expect(log).toContain('withFastIdentity');
    expect(log).toContain('stayOnScreen: true');
    expect(log).toContain('macroPreview: macroPreviewFromEstimate');
    expect(sheet).toContain('Loading the exact macros in the background.');
    expect(sheet).toContain('Continue to confirm');
    expect(sheet).toContain('!job.stayOnScreen && <FeedbackPressable');
    expect(scanner).toContain("oracleScannerRequest('/scanner/identity'");
    expect(server).toContain("url.pathname === '/scanner/identity'");
    expect(server).toContain("pollinationsVisionJson(SCANNER_IDENTITY_PROMPT, images, 'low', 220)");
    expect(server).toContain('scannerGate(req, res, user, ip, false)');
  });
});
