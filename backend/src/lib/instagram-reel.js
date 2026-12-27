// Reads the MP4 box directory and sample descriptions without decoding user media.
function boxes(bytes, start, end) {
  const result = [];
  while (start < end) {
    if (result.length >= 20_000) throw new Error('Too many MP4 boxes');
    if (end - start < 8) throw new Error('Incomplete MP4 box');
    const size32 = bytes.readUInt32BE(start);
    const header = size32 === 1 ? 16 : 8;
    if (end - start < header) throw new Error('Incomplete MP4 box');
    const size = size32 === 1 ? Number(bytes.readBigUInt64BE(start + 8)) : size32 || end - start;
    if (size < header || size > end - start) throw new Error('Invalid MP4 box size');
    result.push({ type: bytes.toString('ascii', start + 4, start + 8), start, data: start + header, end: start + size });
    start += size;
  }
  return result;
}

export function inspectInstagramReel(bytes) {
  const top = boxes(bytes, 0, bytes.length);
  const movie = top.find(({ type }) => type === 'moov');
  const media = top.find(({ type }) => type === 'mdat');
  if (!movie || !media || media.data === media.end) throw new Error('Missing MP4 media');
  const children = (box) => box ? boxes(bytes, box.data, box.end) : [];
  const child = (box, type) => children(box).find((item) => item.type === type);
  const header = child(movie, 'mvhd');
  if (!header) throw new Error('Missing MP4 timing');
  const wide = bytes[header.data] === 1;
  if (header.end - header.data < (wide ? 32 : 20)) throw new Error('Incomplete MP4 timing');
  const timescale = bytes.readUInt32BE(header.data + (wide ? 20 : 12));
  const duration = wide ? Number(bytes.readBigUInt64BE(header.data + 24)) : bytes.readUInt32BE(header.data + 16);
  const tracks = children(movie).filter(({ type }) => type === 'trak').map((track) => {
    const mdia = child(track, 'mdia');
    const handler = child(mdia, 'hdlr');
    const description = child(child(child(mdia, 'minf'), 'stbl'), 'stsd');
    if (!handler || handler.end - handler.data < 12 || !description || description.end - description.data < 8) return null;
    const kind = bytes.toString('ascii', handler.data + 8, handler.data + 12);
    const samples = boxes(bytes, description.data + 8, description.end);
    const width = kind === 'vide' && samples[0]?.end - samples[0]?.data >= 28 ? bytes.readUInt16BE(samples[0].data + 24) : null;
    return { kind, codecs: samples.map(({ type }) => type), width };
  }).filter(Boolean);
  return { duration: timescale ? duration / timescale : null, fastStart: movie.start < media.start, tracks };
}

export function instagramReelProblem(media) {
  let details;
  try {
    details = inspectInstagramReel(media);
  } catch {
    return 'This MP4 could not be read. Export it again as an MP4 with H.264 video.';
  }
  if (details.duration === null || details.duration < 3 || details.duration > 900) return 'Instagram Reels must be between 3 seconds and 15 minutes long.';
  if (!details.fastStart) return 'Export the Reel with Fast Start or Web Optimized enabled, then upload it again.';
  const video = details.tracks.find(({ kind }) => kind === 'vide');
  if (!video?.codecs.length || video.codecs.some((codec) => !['avc1', 'avc3', 'hvc1', 'hev1'].includes(codec))) {
    return 'Instagram Reels need H.264 or HEVC video. Export the MP4 again.';
  }
  if (video.width > 1920) return 'Instagram Reels need a video width of 1,920 pixels or less.';
  if (details.tracks.some(({ kind, codecs }) => kind === 'soun' && (!codecs.length || codecs.some((codec) => codec !== 'mp4a')))) {
    return 'Export the Instagram Reel with AAC audio, or remove the audio track.';
  }
  return null;
}

export class ReelPreparationError extends Error {}

export function readReelSource(media) {
  let details;
  try {
    details = inspectInstagramReel(media);
  } catch {
    throw new ReelPreparationError('This MP4 is damaged or unreadable. Upload another copy of the video.');
  }
  if (details.duration === null || details.duration < 3 || details.duration > 900) {
    throw new ReelPreparationError('Instagram Reels must be between 3 seconds and 15 minutes long.');
  }
  if (!details.tracks.some(({ kind, codecs }) => kind === 'vide' && codecs.length)) {
    throw new ReelPreparationError('This MP4 does not contain a readable video track.');
  }
  return details;
}
