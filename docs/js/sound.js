// Phase 3b: loading a sound file for Osc B.
// The page decodes the file (any format the browser reads: WAV, AIFF, FLAC,
// MP3, OGG) to mono at 44.1 kHz, keeps at most 6 seconds, and stores it as
// 16-bit PCM in base64 so a preset can carry it. The core analyses it
// (pitch, cycles) when it arrives: see buildSound() in core/engines.cpp.
export const SOUND_RATE = 44100, SOUND_MAX = 6*SOUND_RATE;
export const isAudio = f => /^audio\//.test(f.type) || /\.(wav|wave|aif|aiff|flac|mp3|ogg|oga|m4a)$/i.test(f.name);

/** File or ArrayBuffer -> {data: Float32Array (mono, 44.1 kHz, <= 6 s), seconds: length before trimming}. */
export async function decodeSound(file){
  const bytes = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Ctx(1, 1, SOUND_RATE);
  // decodeAudioData resamples to the context's rate.
  const buf = await new Promise((ok, fail) => { const p = ctx.decodeAudioData(bytes, ok, fail); p?.catch?.(fail); });
  const n = Math.min(buf.length, SOUND_MAX), data = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++){
    const ch = buf.getChannelData(c);
    for (let i = 0; i < n; i++) data[i] += ch[i]/buf.numberOfChannels;
  }
  return {data, seconds: buf.length/SOUND_RATE};
}

/** Float32 -> base64 of little-endian 16-bit PCM, and back. The round trip is
 *  what the engine plays, so a saved preset sounds the same when it is loaded. */
export function toB64(f){
  const i16 = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) i16[i] = Math.max(-32768, Math.min(32767, Math.round(f[i]*32767)));
  const u8 = new Uint8Array(i16.buffer);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i+0x8000));
  return btoa(s);
}
export function fromB64(b64){
  const s = atob(b64), n = s.length >> 1, out = new Float32Array(Math.min(n, SOUND_MAX));
  for (let i = 0; i < out.length; i++){ let v = s.charCodeAt(2*i) | (s.charCodeAt(2*i+1) << 8); if (v > 32767) v -= 65536; out[i] = v/32767; }
  return out;
}

const NOTE = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
export function noteOf(hz){
  const m = Math.round(69 + 12*Math.log2(hz/440));
  return NOTE[((m%12)+12)%12] + (Math.floor(m/12)-1);
}
/** The core's analysis in words. info: {hz, root, cut, cycles} (cut: 1 single, 2 frames, 3 pitch, 4 guess). */
export function describe(info, seconds){
  const len = seconds.toFixed(seconds < 1 ? 2 : 1)+" s"+(seconds > SOUND_MAX/SOUND_RATE ? " (first 6 s)" : "");
  const pitch = info.hz > 0 ? `${noteOf(info.hz)}, ${info.hz.toFixed(1)} Hz` : "no clear pitch, root C3";
  const cut = {1:"one cycle", 2:`a wavetable file, ${info.cycles} frames`, 3:`cut at the pitch, ${info.cycles} cycles`, 4:`cut at C3, ${info.cycles} cycles`}[info.cut] || "";
  return `${len} · ${pitch} · ${cut}`;
}

/** Min/max per column, so a long file still reads at a glance. */
export function drawWave(cv, data, fg, bg){
  const g = cv.getContext("2d"), W = cv.width, H = cv.height;
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = fg; g.globalAlpha = .35; g.beginPath(); g.moveTo(0, H/2); g.lineTo(W, H/2); g.stroke(); g.globalAlpha = 1;
  if (!data?.length) return;
  g.fillStyle = fg;
  let pk = 1e-6; for (let i = 0; i < data.length; i++) pk = Math.max(pk, Math.abs(data[i]));
  const per = data.length/W, k = H*.46/pk;
  for (let x = 0; x < W; x++){
    let lo = 1, hi = -1;
    for (let i = Math.floor(x*per), e = Math.min(data.length, Math.floor((x+1)*per)+1); i < e; i++){ const v = data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (hi < lo) continue;
    const y0 = H/2 - hi*k, y1 = H/2 - lo*k;
    g.fillRect(x, y0, 1, Math.max(1, y1-y0));
  }
}
