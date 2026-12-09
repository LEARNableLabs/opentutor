/**
 * The playing time of an Ogg/Opus recording, counted from the packets themselves (#25).
 * A sender states the duration, and the file's own timestamps (granule positions) can be
 * written to claim anything. Ogg framing: RFC 3533. Opus packets: RFC 6716 §3.1, RFC 7845.
 */

const RATE = 48_000;

// Samples in one packet: the first byte names the frame size and how many frames follow.
function samples(packet) {
  if (!packet.length) return 0;
  const config = packet[0] >> 3;
  let frame;
  if (config < 12) frame = [480, 960, 1920, 2880][config % 4];
  else if (config < 16) frame = [480, 960][config % 2];
  else frame = [120, 240, 480, 960][config % 4];
  const code = packet[0] & 3;
  if (code < 3) return frame * (code ? 2 : 1);
  return packet.length > 1 ? frame * (packet[1] & 63) : 0;
}

/** Seconds of audio, or null unless the whole file is well-formed Ogg holding only Opus. */
export function opusSeconds(file) {
  const streams = new Map(); // serial → { packets, open: the start of an unfinished packet }
  let total = 0;
  for (let at = 0; at < file.length;) {
    if (file.toString('latin1', at, at + 4) !== 'OggS' || at + 27 > file.length) return null;
    const flags = file[at + 5];
    const serial = file.readUInt32LE(at + 14);
    let start = at + 27 + file[at + 26];
    const lacing = file.subarray(at + 27, start);
    at = lacing.reduce((end, length) => end + length, start);
    if (at > file.length) return null; // also catches a cut-off segment table

    if (flags & 2) {
      if (streams.get(serial)?.open) return null;
      streams.set(serial, { packets: 0, open: null });
    }
    const stream = streams.get(serial);
    if (!stream || Boolean(flags & 1) !== Boolean(stream.open)) return null;

    for (const length of lacing) {
      // Eight bytes name a header; a packet that spans segments has them all in its first.
      stream.open ??= file.subarray(start, start + Math.min(length, 8));
      start += length;
      if (length === 255) continue;
      const header = ['OpusHead', 'OpusTags'][stream.packets];
      if (!header) total += samples(stream.open);
      else if (stream.open.toString('latin1') !== header) return null;
      stream.packets += 1;
      stream.open = null;
    }
  }
  if ([...streams.values()].some((stream) => stream.open)) return null;
  return total ? total / RATE : null;
}
