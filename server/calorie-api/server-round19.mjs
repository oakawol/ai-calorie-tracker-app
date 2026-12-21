// Round 19 server helpers. Pure functions and SQL strings so the
// rules can be tested without booting the server. server.mjs,
// room-media-formats.mjs and push.mjs wire them in.

// ------------------------------------------------------------------
// SVG <use> expansion cap.
//
// A tiny SVG can clone one group many times through nested <use>
// references: depth 7 with fanout 10 expands to ten million nodes
// for the preview rasteriser from a file of a few kilobytes. The
// canvas cap alone does not stop that. This counts the expanded
// node total: every element in the document plus, for every <use>,
// the full expanded size of the element it references. References
// must stay inside the document and cycles are refused.
export const SVG_USE_EXPANSION_MAX = 10000;

function decodeSvgEntities(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function svgAttribute(attrs, name) {
  // Any namespace prefix on the attribute still names the same
  // local attribute, so xlink:href and a:href both read as href.
  const prefix = name.includes(':') ? '' : '(?:[A-Za-z_][\\w.-]*:)?';
  const pattern = new RegExp(
    `(?:^|\\s)${prefix}${name.replace(':', '\\:')}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'\\\`=<>]+))`,
    'i',
  );
  const match = String(attrs || '').match(pattern);
  if (!match) return null;
  return decodeSvgEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

export function svgUseExpansionSafe(text, maxExpanded = SVG_USE_EXPANSION_MAX) {
  const clean = String(text || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '');
  const definitions = new Map();
  const documentUses = [];
  let elementCount = 0;
  const stack = [];
  const closeFrame = frame => {
    if (frame.id && !definitions.has(frame.id)) {
      definitions.set(frame.id, { base: frame.base, refs: frame.refs });
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.base += frame.base;
      parent.refs.push(...frame.refs);
    }
  };
  const tagPattern = /<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  for (const match of clean.matchAll(tagPattern)) {
    const [, closing, rawName, attrs, selfClosing] = match;
    // Compare local names only: a prefixed use clones exactly like
    // a plain use, and a prefixed closer closes its opener.
    const name = rawName.toLowerCase().split(':').pop();
    if (closing) {
      // Pop to the matching open tag. Unmatched closers are ignored
      // here; the XML parser downstream still sees the real file.
      for (let index = stack.length - 1; index >= 0; index -= 1) {
        if (stack[index].name !== name) continue;
        while (stack.length > index) closeFrame(stack.pop());
        break;
      }
      continue;
    }
    elementCount += 1;
    if (elementCount > maxExpanded) return false;
    const id = svgAttribute(attrs, 'id');
    const frame = { name, id: id || null, base: name === 'use' ? 0 : 1, refs: [] };
    if (name === 'use') {
      const href = svgAttribute(attrs, 'href') ?? svgAttribute(attrs, 'xlink:href');
      // A use with no reference renders nothing. A reference that
      // leaves the document can pull in outside content, so only
      // same document fragment references are allowed.
      if (href !== null && href !== '') {
        const target = href.trim().match(/^#([^\s]+)$/);
        if (!target) return false;
        frame.refs.push(target[1]);
        documentUses.push(target[1]);
        if (documentUses.length > maxExpanded) return false;
      }
    }
    if (selfClosing === '/' || /\/\s*$/.test(attrs)) closeFrame(frame);
    else stack.push(frame);
  }
  while (stack.length) closeFrame(stack.pop());

  const memo = new Map();
  const visiting = new Set();
  const expansion = id => {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return Number.POSITIVE_INFINITY;
    const definition = definitions.get(id);
    // A reference to a missing id renders nothing.
    if (!definition) return 0;
    visiting.add(id);
    let total = definition.base;
    for (const ref of definition.refs) {
      total += expansion(ref);
      if (total > maxExpanded) break;
    }
    visiting.delete(id);
    memo.set(id, total);
    return total;
  };
  let expanded = elementCount;
  for (const ref of documentUses) {
    expanded += expansion(ref);
    if (expanded > maxExpanded) return false;
  }
  return expanded <= maxExpanded;
}

// ------------------------------------------------------------------
// Scanner image copy. Every real scanner photo that reaches a model
// (Luna first, then every fallback) is one server made copy: longest
// side at most 768, WebP, quality 82. The client still sends its
// 1280 JPEG and the saved diary photo is never touched by this.
export const SCANNER_IMAGE_COPY = {
  maxSide: 768,
  mimeType: 'image/webp',
  quality: 82,
};

export function scannerImageCopyArgs(inputPath, outputPath) {
  const { maxSide, quality } = SCANNER_IMAGE_COPY;
  return [
    // Server ffmpeg 6.1 reads a value after autorotate, so the
    // bare flag swallowed the input flag and every scan failed
    // while newer local ffmpeg accepted it. Keep the value.
    '-y', '-v', 'error', '-autorotate', '1', '-i', inputPath,
    '-frames:v', '1',
    '-vf', `scale=w='min(${maxSide},iw)':h='min(${maxSide},ih)':force_original_aspect_ratio=decrease:flags=lanczos,format=yuva420p`,
    '-map_metadata', '-1',
    '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6',
    outputPath,
  ];
}

export function webpDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF'
    || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return {
      width: buffer.readUIntLE(24, 3) + 1,
      height: buffer.readUIntLE(27, 3) + 1,
    };
  }
  if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8 ') {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  }
  return null;
}

export function scannerCopyDimensionsSafe(buffer) {
  const dimensions = webpDimensions(buffer);
  return Boolean(dimensions
    && dimensions.width > 0 && dimensions.height > 0
    && Math.max(dimensions.width, dimensions.height) <= SCANNER_IMAGE_COPY.maxSide);
}

// Transcodes each image once and reuses that same copy for the
// first model attempt and every fallback. An image already marked
// as the scanner copy (identity rescue inside a photo scan) is not
// transcoded again. A failed or invalid copy throws: the original
// large photo is never sent to a model as a silent fallback.
export async function prepareScannerImageCopies(images, transcode) {
  const prepared = [];
  for (const image of images) {
    if (image.scannerCopy === true && image.mimeType === SCANNER_IMAGE_COPY.mimeType) {
      prepared.push(image);
      continue;
    }
    const copy = await transcode(image);
    const buffer = copy?.imageBase64
      ? Buffer.from(copy.imageBase64, 'base64')
      : copy?.buffer;
    if (!copy || copy.mimeType !== SCANNER_IMAGE_COPY.mimeType
      || !buffer?.length || !scannerCopyDimensionsSafe(buffer)) {
      const error = new Error('scanner image copy is not a valid 768 WebP');
      error.code = 'scanner_image_copy_failed';
      throw error;
    }
    prepared.push({
      ...image,
      mimeType: SCANNER_IMAGE_COPY.mimeType,
      imageBase64: copy.imageBase64 || buffer.toString('base64'),
      scannerCopy: true,
    });
  }
  return prepared;
}

// ------------------------------------------------------------------
// Weekly unsubscribe. The form action is a relative query only, so
// it posts back to the exact public path the email link opened
// (behind the calorie-api prefix) instead of a bare server path.
export function unsubscribeFormAction(userId, token) {
  return `?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(token)}`;
}

// ------------------------------------------------------------------
// Delete for me. A deduped retry for a message the viewer hid
// returns only its id and room, never the full content again.
export function hiddenMessageStub(roomId, messageId) {
  return { id: messageId, roomId, hidden: true };
}

export function dedupedMessageBody(roomId, row, hidden, serialized) {
  if (hidden) {
    return { message: hiddenMessageStub(roomId, row.id), deduped: true, hidden: true };
  }
  return { message: serialized, deduped: true };
}

// ------------------------------------------------------------------
// Push fanout batching helpers.
export function groupRowsByUser(rows) {
  const grouped = new Map();
  for (const row of rows || []) {
    if (!row?.user_id) continue;
    let list = grouped.get(row.user_id);
    if (!list) { list = []; grouped.set(row.user_id, list); }
    list.push(row);
  }
  return grouped;
}

// Users with an iOS route that will actually deliver, computed from
// the one batched token read and the one pushConfigured call.
export function deliverableIosUserIds(tokensByUser, configured) {
  const deliverable = new Set();
  for (const [userId, rows] of tokensByUser || []) {
    const ok = (rows || []).some(row => row.platform === 'ios'
      && ((configured?.iosDirect && row.token_type === 'native')
        || (configured?.expoFallback && row.token_type !== 'native')));
    if (ok) deliverable.add(userId);
  }
  return deliverable;
}

// ------------------------------------------------------------------
// Secret unread count. Exact up to the cap; the scan stops at 1000
// rows so a huge secret backlog never counts without bound. The
// displayed badge caps far below this.
export const SECRET_UNREAD_CAP = 1000;
export const SECRET_UNREAD_SQL = `SELECT COUNT(*) AS count FROM (
    SELECT 1 FROM room_messages
    JOIN room_members ON room_members.room_id = room_messages.room_id AND room_members.user_id = ?
    JOIN rooms ON rooms.id = room_messages.room_id
    WHERE COALESCE(rooms.secret, 0) = 1 AND room_messages.user_id != ? AND room_messages.deleted = 0 AND room_messages.rowid > room_members.last_read_seq
      AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
    LIMIT ${SECRET_UNREAD_CAP}
  )`;

// ------------------------------------------------------------------
// Room summary aggregate. One query replaces the separate image
// count, large album and first unread reads. Every predicate is the
// same as before, including the delete for me exclusion, so secret
// and hidden summaries keep their exact shape. The bare id and
// created_at columns ride the MIN(rowid) row in SQLite.
//
// The large album scan only runs while the capped image count is
// under 50. At 50 the summary is already a large album, so the
// GROUP BY album scan over every image in the room would be pure
// waste. SQLite CASE short circuits, so the ELSE subquery never
// runs once the count reaches 50, and large_album reads 1 exactly
// as the summary OR with image_count >= 50 produced before.
export const ROOM_SUMMARY_AGGREGATE_SQL = `WITH image_totals AS MATERIALIZED (
    SELECT COUNT(*) AS image_count FROM (
      SELECT 1 FROM room_messages
      WHERE room_id = ? AND kind = 'image' AND deleted = 0
        AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
      LIMIT 50
    )
  )
  SELECT
    (SELECT image_count FROM image_totals) AS image_count,
    CASE WHEN (SELECT image_count FROM image_totals) >= 50 THEN 1
      ELSE EXISTS (SELECT 1 FROM room_messages
        WHERE room_id = ? AND kind = 'image' AND deleted = 0 AND album_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)
        GROUP BY user_id, album_id
        HAVING COUNT(*) >= 10
        LIMIT 1)
    END AS large_album,
    MIN(rowid) AS first_unread_seq,
    id AS first_unread_id,
    created_at AS first_unread_at
  FROM room_messages
  WHERE room_id = ? AND user_id != ? AND rowid > ? AND deleted = 0
    AND NOT EXISTS (SELECT 1 FROM room_message_hidden WHERE room_message_hidden.room_id = room_messages.room_id AND room_message_hidden.message_id = room_messages.id AND room_message_hidden.user_id = ?)`;
