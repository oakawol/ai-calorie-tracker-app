// Chunked native encoding for byte arrays already in memory.
// Each chunk length is a multiple of three so padding only
// appears at the very end and output matches one whole encode.
// Small binary pieces keep the call stack and string churn low
// on large chat media instead of one manual per byte loop.
const BASE64_CHUNK_BYTES = 24576;
const BINARY_PIECE_BYTES = 8192;

export function bytesToBase64(bytes: Uint8Array): string {
  if (!bytes.length) return '';
  const parts: string[] = [];
  for (let start = 0; start < bytes.length; start += BASE64_CHUNK_BYTES) {
    const chunk = bytes.subarray(start, Math.min(bytes.length, start + BASE64_CHUNK_BYTES));
    let binary = '';
    for (let index = 0; index < chunk.length; index += BINARY_PIECE_BYTES) {
      binary += String.fromCharCode(...chunk.subarray(index, index + BINARY_PIECE_BYTES));
    }
    parts.push(btoa(binary));
  }
  return parts.join('');
}
