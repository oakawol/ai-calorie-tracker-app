import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const voiceNoise = readFileSync('server/calorie-api/voice-noise.mjs', 'utf8');

describe('social refresh and voice note quality', () => {
  it('refreshes rooms silently without an updating indicator', () => {
    expect(roomChat).not.toContain('UpdatingPill');
    expect(roomChat).not.toContain('updatingRooms');
    expect(roomChat).not.toContain('Updating…');
    expect(roomChat).toContain('const result = await listRooms();');
  });

  it('records crisp mono voice notes with Android voice processing', () => {
    expect(roomChat).toContain('sampleRate: 48000');
    expect(roomChat).toContain('numberOfChannels: 1');
    expect(roomChat).toContain('bitRate: 128000');
    expect(roomChat).toContain("audioSource: 'voice_communication'");
  });

  it('keeps cleaned voice notes at full speech bitrate', () => {
    expect(voiceNoise).toContain('highpass=f=65,arnndn=');
    expect(voiceNoise).toContain('highpass=f=65,afftdn=');
    expect(server).toContain("'-b:a', '128k', '-ac', '1', '-ar', '48000'");
    expect(server).toContain('equalizer=f=3500:t=q:w=1:g=1.5');
  });
});
