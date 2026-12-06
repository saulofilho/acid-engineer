// CPU cost of the WASM core in Node (V8, the same engine as Chrome's AudioWorklet), for the paper.
//   node tools/paper_bench.mjs  ->  JSON on stdout (make paper-measure writes build/paper/bench-wasm.json)
// Real-time factor = seconds of audio per second of wall time, rendered in 128-sample blocks as the
// AudioWorklet does; 1..16 poly voices at each oversampling factor, and each Osc B engine at 16 voices.
import {readFileSync} from "node:fs";

const SR = 48000;
const ids = JSON.parse(readFileSync("docs/js/params.json", "utf8")).params.map(p => p.id);
const {instance} = await WebAssembly.instantiate(readFileSync("docs/wasm/acid-engineer.wasm"), {});
const x = instance.exports;
x._initialize?.();
const set = (id, v) => x.ae_set_param(ids.indexOf(id), v);

function speed(voices, engine, os) {
  x.ae_init(SR);
  set("voice.mode", 1); set("amp.sustain", 1); set("filter.oversample", os);
  if (engine >= 0) { set("oscb.engine", engine); set("oscb.level", .5); }
  for (let v = 0; v < voices; v++) x.ae_note_on(40 + 3 * v);
  for (let i = 0; i < 40; i++) x.ae_process(128);
  const n = SR * 4, t0 = process.hrtime.bigint();
  for (let p = 0; p < n; p += 128) x.ae_process(128);
  const wall = Number(process.hrtime.bigint() - t0) / 1e9;
  return +(n / SR / wall).toFixed(2);
}

speed(16, -1, 0);  // warm up the JIT
const counts = [1, 2, 4, 8, 16];
const out = {voices: counts, cpu_wasm: {}, cpu_wasm_engines_16v_1x: {}};
["1x", "2x", "4x"].forEach((name, o) => { out.cpu_wasm[name] = counts.map(c => speed(c, -1, o)); });
["none", "wavetable", "harmonic", "granular", "modal", "sample"].forEach((name, k) => {
  out.cpu_wasm_engines_16v_1x[name] = speed(16, k - 1, 0);
});
out.node = process.version;
console.log(JSON.stringify(out, null, 1));
