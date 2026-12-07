// Data for the paper's phase 8 figure, taken from the WASM core the site runs:
//   tables:  the eight frames of each built-in wavetable, 128 points each, as /play/ draws them
//   spectra: what the spectrum view shows for a held A2 (110 Hz) with the cutoff
//            closed and open: one 1024-sample block, Hann window, dB re a full-scale sine
// Run: node tools/paper_visuals.mjs > build/paper/visuals.json
import {readFileSync} from "node:fs";

const SR = 48000, N = 1024;
const table = JSON.parse(readFileSync("docs/js/params.json", "utf8")).params;
const wasm = readFileSync("docs/wasm/acid-engineer.wasm");

async function core(params = {}){
  const {instance} = await WebAssembly.instantiate(wasm, {});
  const x = instance.exports;
  x._initialize?.(); x.ae_init(SR);
  table.forEach((p, i) => { const v = params[p.id] ?? p.default; x.ae_set_param(i, p.type === "choice" ? p.choices.indexOf(v) : v); });
  return x;
}

// The same radix-2 FFT as docs/js/play.js.
function fft(re, im){
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++){ let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j){ [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1){
    const a = -2*Math.PI/len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len){ let cr = 1, ci = 0;
      for (let k = 0; k < len/2; k++){ const p = i+k, q = p+len/2, tr = re[q]*cr - im[q]*ci, ti = re[q]*ci + im[q]*cr;
        re[q] = re[p]-tr; im[q] = im[p]-ti; re[p] += tr; im[p] += ti; const nr = cr*wr - ci*wi; ci = cr*wi + ci*wr; cr = nr; } }
  }
}

const out = {tables: {}, spectra: {}, n: N, rate: SR};
const x0 = await core();
["acid", "vowel", "fold", "sync"].forEach((name, t) => {
  const frames = [];
  for (let f = 0; f < 8; f++){
    const fr = new Float32Array(x0.memory.buffer, x0.ae_table_frame(t, f), 1024);
    frames.push(Array.from({length: 128}, (_, i) => +fr[i*8].toFixed(4)));
  }
  out.tables[name] = frames;
});

for (const cutoff of [200, 2000]){
  const x = await core({"filter.cutoff": cutoff, "filter.env": 0, "filter.res": 6, "amp.drive": 0});
  x.ae_note_on(45);
  const total = 128 * 188, buf = new Float32Array(total);
  for (let pos = 0; pos < total; pos += 128){ x.ae_process(128); buf.set(new Float32Array(x.memory.buffer, x.ae_buffer(), 128), pos); }
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let i = 0; i < N; i++) re[i] = buf[total - N + i] * (.5 - .5*Math.cos(2*Math.PI*i/(N-1)));
  fft(re, im);
  const db = [];
  for (let k = 1; k < N/2; k++) db.push(+(20*Math.log10(Math.hypot(re[k], im[k])/(N/4) + 1e-9)).toFixed(2));
  out.spectra[cutoff] = db;
}
console.log(JSON.stringify(out));
