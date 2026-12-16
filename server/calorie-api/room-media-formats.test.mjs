import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  detectRoomMediaFormat,
  isSafeSvg,
  roomDocumentPreview,
  validateRoomDocumentFile,
  zipEntries,
} from './room-media-formats.mjs';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipBuffer(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.from(text);
    const compressed = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    locals.push(local, nameBuffer, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + compressed.length;
  }
  const centralSize = centrals.reduce((sum, item) => sum + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

test('signature detection covers approved media families', () => {
  assert.equal(detectRoomMediaFormat(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg', 'photo.jpg', 'image')?.label, 'JPEG');
  assert.equal(detectRoomMediaFormat(Buffer.from('II*\0rest'), 'image/tiff', 'scan.tif', 'image')?.label, 'TIFF');
  assert.equal(detectRoomMediaFormat(Buffer.from('BM' + 'x'.repeat(40)), 'image/bmp', 'scan.bmp', 'image')?.label, 'BMP');
  assert.equal(detectRoomMediaFormat(Buffer.from('fLaCrest'), 'audio/flac', 'song.flac', 'audio')?.label, 'FLAC');
  assert.equal(detectRoomMediaFormat(Buffer.from('#!AMR\nrest'), 'audio/amr', 'voice.amr', 'audio')?.label, 'AMR');
  assert.equal(detectRoomMediaFormat(Buffer.from('%PDF-1.7'), 'application/pdf', 'plan.pdf', 'document')?.label, 'PDF');
  assert.equal(detectRoomMediaFormat(Buffer.from('MZ executable'), 'application/pdf', 'plan.pdf', 'document'), null);
  assert.equal(detectRoomMediaFormat(Buffer.from('plain text'), 'application/pdf', 'plan.pdf', 'document'), null);
});

test('safe svg rejects script and external references', () => {
  assert.equal(isSafeSvg(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>')), true);
  assert.equal(isSafeSvg(Buffer.from('<svg><script>alert(1)</script></svg>')), false);
  assert.equal(isSafeSvg(Buffer.from('<svg><image href="https://example.com/x.png"/></svg>')), false);
  assert.equal(isSafeSvg(Buffer.from('<svg onload="alert(1)"></svg>')), false);
});

test('docx package validation and safe text preview', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-media-format-'));
  const file = path.join(dir, 'plan.docx');
  const buffer = zipBuffer([
    ['[Content_Types].xml', '<Types/>'],
    ['word/document.xml', '<w:document><w:p><w:r><w:t>Protein plan</w:t></w:r></w:p><w:p><w:r><w:t>Drink water</w:t></w:r></w:p></w:document>'],
  ]);
  fs.writeFileSync(file, buffer);
  const format = detectRoomMediaFormat(buffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'plan.docx', 'document');
  assert.equal(format.label, 'DOCX');
  assert.equal(validateRoomDocumentFile(file, format).ok, true);
  const preview = roomDocumentPreview(file, format, 'plan.docx');
  assert.match(preview.text, /Protein plan/);
  assert.match(preview.text, /Drink water/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('zip preview lists entries without extracting them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-media-format-'));
  const file = path.join(dir, 'files.zip');
  const buffer = zipBuffer([['notes.txt', 'hello'], ['folder/plan.txt', 'protein']]);
  fs.writeFileSync(file, buffer);
  assert.equal(zipEntries(buffer).entries.length, 2);
  const format = detectRoomMediaFormat(buffer, 'application/zip', 'files.zip', 'document');
  const preview = roomDocumentPreview(file, format, 'files.zip');
  assert.deepEqual(preview.entries.map(entry => entry.name), ['notes.txt', 'folder/plan.txt']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('macro document package is rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-media-format-'));
  const file = path.join(dir, 'plan.docx');
  const buffer = zipBuffer([
    ['[Content_Types].xml', '<Types/>'],
    ['word/document.xml', '<w:document/>'],
    ['word/vbaProject.bin', 'macro'],
  ]);
  fs.writeFileSync(file, buffer);
  const format = detectRoomMediaFormat(buffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'plan.docx', 'document');
  assert.equal(validateRoomDocumentFile(file, format).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
