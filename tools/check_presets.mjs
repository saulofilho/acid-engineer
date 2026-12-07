// Render every factory preset with the WASM core and check its level:
// finite, not silent, not clipping. Pads and arps are also played as a held
// chord, since their sound is meant for the keys.
// Run after `make`: node tools/check_presets.mjs   (exit code 1 on a failure)
import {readFileSync} from "node:fs";

const SR = 48000;
const table = JSON.parse(readFileSync("docs/js/params.json", "utf8")).params;
const index = JSON.parse(readFileSync("docs/presets/index.json", "utf8"));
const wasm = readFileSync("docs/wasm/acid-engineer.wasm");

async function render(preset, mode){
  const {instance} = await WebAssembly.instantiate(wasm, {});
  const x = instance.exports;
  x._initialize?.();
  x.ae_init(SR);
  table.forEach((p, i) => {
    let v = preset.params[p.id] ?? p.default;
    x.ae_set_param(i, p.type === "choice" ? p.choices.indexOf(v) : v);
  });
  preset.pattern.forEach((s, i) => { x.ae_set_step(i, s.n, s.g, s.a, s.s); x.ae_set_step_x(i, s.p ?? 100, s.r ?? 1, s.m ?? 0); });
  const tempo = preset.params["seq.tempo"] ?? 128, secs = Math.min(8, 60 / tempo * 16 * 2);
  const total = Math.floor(SR * secs), L = new Float32Array(total), R = new Float32Array(total);
  if (mode === "seq") x.ae_play(); else [45, 49, 52, 57].forEach(m => x.ae_note_on(m));
  let t0 = 0;
  for (let pos = 0; pos < total; pos += 128){
    const n = Math.min(128, total - pos);
    const a = performance.now(); x.ae_process(n); t0 += performance.now() - a;
    L.set(new Float32Array(x.memory.buffer, x.ae_buffer(), n), pos);
    R.set(new Float32Array(x.memory.buffer, x.ae_buffer_r(), n), pos);
  }
  let peak = 0, sum = 0, finite = true;
  for (let i = 0; i < total; i++){
    if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) finite = false;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); sum += L[i] * L[i] + R[i] * R[i];
  }
  return {peak, rms: 10 * Math.log10(sum / (2 * total) + 1e-20), finite, cpu: t0 / (secs * 1000), voices: x.ae_voices()};
}

let failed = 0;
console.log("preset".padEnd(20), "mode ", "peak ", " rms dB", " cpu %");
for (const e of index){
  const preset = JSON.parse(readFileSync("docs/presets/" + e.file, "utf8"));
  const keys = e.tags.some(t => ["pad", "arp", "mpe"].includes(t));
  for (const mode of keys ? ["keys"] : ["seq"]){
    const r = await render(preset, mode);
    const ok = r.finite && r.peak < 1 && r.rms > -40;
    if (!ok) failed++;
    console.log(`${ok ? "" : "FAIL "}${e.name.padEnd(20)} ${mode.padEnd(4)} ${r.peak.toFixed(2)}  ${r.rms.toFixed(1).padStart(6)}  ${(100 * r.cpu).toFixed(1).padStart(5)}`);
  }
}
console.log(failed ? `\n${failed} preset(s) failed` : `\nall ${index.length} presets: finite, audible, below 0 dBFS`);
process.exit(failed ? 1 : 0);
