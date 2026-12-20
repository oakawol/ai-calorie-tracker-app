import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOM_MEDIA_LIMITS } from '../shared/roomMediaFormats';

const server = readFileSync('server/calorie-api/server.mjs', 'utf8');
const videoModal = readFileSync('client/RoomVideoModal.tsx', 'utf8');
const waveform = readFileSync('client/WaveformScrub.tsx', 'utf8');
const chatCamera = readFileSync('client/ChatCamera.tsx', 'utf8');
const imageActions = readFileSync('src/lib/roomImageActions.ts', 'utf8');
const roomChat = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');

describe('round 16 chat media', () => {
  it('shows the full video frame without cropping', () => {
    expect(videoModal).toContain('contentFit="contain"');
    expect(videoModal).not.toContain('contentFit="cover"');
  });

  it('swaps probe dimensions for EXIF and display matrix rotation', () => {
    expect(server).toContain('stream_side_data=rotation');
    expect(server).toContain('frame_side_data=rotation');
    expect(server).toContain("'-read_intervals', '%+#1'");
    expect(server).toContain('const swapped = rotation === 90;');
    expect(server).toContain('width: swapped ? rawHeight : rawWidth');
    expect(server).toContain('height: swapped ? rawWidth : rawHeight');
  });

  it('sends reply media shape for the quote thumbnail', () => {
    expect(server).toContain('media_name, mime_type, media_width, media_height, media_original_mime, media_original_bytes');
    expect(server).toContain('originalMimeType: replyDeleted ? undefined');
    expect(server).toContain('width: replyDeleted ? undefined : target.media_width || undefined');
    expect(server).toContain('height: replyDeleted ? undefined : target.media_height || undefined');
  });

  it('stretches waveform bars across the real row width', () => {
    expect(waveform).toContain("justifyContent: 'space-between'");
    expect(waveform).toContain('flexGrow: 1');
    expect(waveform).toContain('flexShrink: 1');
    expect(waveform).toContain('flexBasis: 0');
    expect(waveform).toContain('maxWidth: 3');
    expect(waveform).not.toContain('width: 2.5');
  });

  it('validates camera and gallery metadata before preview', () => {
    expect(ROOM_MEDIA_LIMITS.image).toBe(25 * 1024 * 1024);
    expect(ROOM_MEDIA_LIMITS.video).toBe(500 * 1024 * 1024);
    expect(chatCamera).toContain('chatCameraPhotoProblem');
    expect(chatCamera).toContain('chatCameraVideoProblem');
    expect(chatCamera).toContain('larger than 25 MB');
    expect(chatCamera).toContain('larger than 500 MB');
    expect(chatCamera).toContain('longer than 10 minutes');
    expect(chatCamera).toContain('selectionLimit: 1');
    expect(chatCamera).toContain('allowsMultipleSelection: false');
    expect(chatCamera).toContain('UIImagePickerPreferredAssetRepresentationMode.Current');
  });

  it('passes dimensions size mime and a correct extension with the original', () => {
    expect(chatCamera).toContain('export type ChatCameraMediaMeta');
    expect(chatCamera).toContain('correctChatCameraFileName');
    expect(chatCamera).toContain('width: cleanDimension(asset.width)');
    expect(chatCamera).toContain('height: cleanDimension(asset.height)');
    expect(chatCamera).toContain('fileSize: preview.fileSize');
    expect(chatCamera).toContain('fileName: preview.fileName');
    expect(chatCamera).toContain('roomImageMimeType(asset.mimeType, asset.fileName || asset.uri)');
    expect(chatCamera).toContain('uri: preview.uri');
    expect(chatCamera).not.toContain('uri: preview.displayUri,');
  });

  it('never shares plain text in place of an Android photo file', () => {
    expect(imageActions).toContain('You need the latest app update to share this photo as a file.');
    expect(imageActions).not.toContain("message: 'Oakawol chat photo'");
    expect(imageActions).toContain('await Share.share({ url: fileUri })');
  });

  it('keeps the viewer preview under the crossfading original', () => {
    expect(roomChat).toContain('fullImage.thumbUri');
    expect(roomChat).toContain('fullImage.previewUri');
    expect(roomChat).toContain('opacity: fullImageOriginalOpacity');
  });

  it('keeps one ready photo action handler for the menu wiring', () => {
    expect(roomChat).toContain("const runImageAction = (input: RoomMessage, action: 'save' | 'share' | 'copy')");
  });
});
