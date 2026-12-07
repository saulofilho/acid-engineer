// Equivalence test: render Squelch and each Osc B engine with the WASM core and
// compare them with the native renders in out/ (run `make test` first).
// Bit-identical output is not expected; audible differences must be zero.
import {readFileSync} from "node:fs";

const SR = 48000;
const squelch = [[0,1,1,0],[0,1,0,0],[12,1,0,1],[0,1,0,0],[3,1,0,0],[0,0,0,0],[15,1,1,0],[10,1,0,1],
                 [12,1,0,0],[7,1,0,0],[0,0,0,0],[0,1,1,0],[5,1,0,1],[3,1,0,0],[12,1,1,0],[10,1,0,0]];

const {instance} = await WebAssembly.instantiate(readFileSync("docs/wasm/acid-engineer.wasm"), {});
const x = instance.exports;
x._initialize?.();
x.ae_init(SR);
squelch.forEach(([n,g,a,s], i) => x.ae_set_step(i, n, g, a, s));
x.ae_process(1024); x.ae_process(1024); x.ae_process(1024); x.ae_process(1024); // the native test renders 4096 silent samples first
x.ae_play();
const total = Math.floor(SR*60/128*16), wasm = new Float32Array(total);
for (let pos = 0; pos < total; pos += 128){
  const n = Math.min(128, total-pos);
  x.ae_process(n);
  wasm.set(new Float32Array(x.memory.buffer, x.ae_buffer(), n), pos);
}

let failed = 0;
function compare(name, path, wasm, minSnr = 90){
  const wav = readFileSync(path);
  const native = new Int16Array(wav.buffer, wav.byteOffset+44, (wav.length-44)/2);
  let errSum = 0, sigSum = 0, maxErr = 0;
  for (let i = 0; i < wasm.length; i++){
    const q = Math.round(Math.max(-1, Math.min(1, wasm[i]))*32767)/32767, nv = native[i]/32767, e = q-nv;
    errSum += e*e; sigSum += nv*nv; maxErr = Math.max(maxErr, Math.abs(e));
  }
  const snr = 10*Math.log10(sigSum/Math.max(errSum, 1e-20));
  const ok = snr > minSnr || maxErr <= 2.5/32767;  // 2 LSB: a decaying tail lowers the SNR, not the audible error
  if (!ok) failed++;
  console.log(`${ok?"ok:  ":"FAIL:"} ${name}: WASM vs native, max error ${maxErr.toExponential(2)}, SNR ${snr === Infinity ? "inf" : snr.toFixed(1)+" dB"}`);
}
compare("squelch", "out/squelch.wav", wasm);

// Each Osc B engine alone, as the native test's alone(): Osc A off, filter open.
// Morph stays at its default, so it does not glide: a gliding Start moves the
// sample engine's read point, and libm's last bit would show up there.
const ids = JSON.parse(readFileSync("docs/js/params.json", "utf8")).params.map(p=>p.id);
const set = (id, v) => x.ae_set_param(ids.indexOf(id), v);
["wavetable", "harmonic", "granular", "modal", "sample"].forEach((name, en) => {
  x.ae_init(SR);
  set("osc.level", 0); set("oscb.level", 1); set("oscb.engine", en);
  set("oscb.morph", .5); set("oscb.shape", name === "modal" ? .6 : .3); set("oscb.tune", 0);
  set("filter.cutoff", 12000); set("filter.res", 0); set("filter.env", 0); set("amp.drive", 0); set("amp.sustain", 1);
  x.ae_process(64);
  x.ae_note_on(45);
  const n = SR/2, out = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k); out.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); }
  compare(name, `out/oscb-${name}.wav`, out);
});

// A loaded file (the native test's 98 Hz tone) through granular and the file wavetable.
const src = readFileSync("out/sound-src.f32"), f32 = new Float32Array(src.buffer, src.byteOffset, src.length/4);
function withFile(name, engine, source, table, morph, shape){
  x.ae_init(SR);
  new Float32Array(x.memory.buffer, x.ae_sound_data(), f32.length).set(f32);
  x.ae_sound_build(f32.length);
  set("osc.level", 0); set("oscb.level", 1); set("oscb.engine", engine); set("oscb.source", source); set("oscb.table", table);
  set("oscb.morph", morph); set("oscb.shape", shape);
  set("filter.cutoff", 12000); set("filter.res", 0); set("filter.env", 0); set("amp.drive", 0); set("amp.sustain", 1);
  x.ae_process(64);
  x.ae_note_on(43);
  const n = 24000, out = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k); out.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); }
  compare(name, `out/oscb-${name}.wav`, out);
}
withFile("granular-file", 2, 1, 0, .5, .3);
withFile("wavetable-file", 0, 0, 4, .5, 0);
console.log(`      file analysis in WASM: ${x.ae_sound_hz().toFixed(2)} Hz, cut ${x.ae_sound_cut()}, ${x.ae_sound_cycles()} cycles`);
x.ae_sound_build(0);

// Phase 4: Squelch through a ladder, then a comb Filter 2 in series, 2x oversampled.
{
  x.ae_init(SR);
  squelch.forEach(([n,g,a,s], i) => x.ae_set_step(i, n, g, a, s));
  set("filter2.type", 7); set("filter2.cutoff", 330); set("filter2.res", 18); set("filter.model", 1); set("filter.oversample", 1);
  x.ae_process(64); x.ae_play();
  const n = SR*2, out = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k); out.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); }
  compare("filters", "out/filters.wav", out);
}

// Phase 5a: Squelch with a triangle LFO on the cutoff and a random LFO on the pitch.
{
  x.ae_init(SR);
  squelch.forEach(([n,g,a,s], i) => x.ae_set_step(i, n, g, a, s));
  set("mod.dest", 0); set("mod.shape", 1); set("mod.rate", .5); set("mod.depth", .6);
  set("mod2.dest", 4); set("mod2.shape", 4); set("mod2.rate", 8); set("mod2.depth", .1);
  set("menv.dest", 1); set("menv.amount", .8); set("menv.decay", .2);
  x.ae_process(64); x.ae_play();
  const n = SR*2, out = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k); out.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); }
  // A pitch LFO adds last-bit rounding differences (arm64 fuses multiply-adds,
  // WASM does not) into the oscillator phase, so this case drifts slowly: 80 dB.
  compare("lfo", "out/lfo.wav", out, 80);
}
// Phase 5c: macro 2 -> res, LFO 3 -> cutoff, env -> morph through the matrix.
{
  x.ae_init(SR);
  squelch.forEach(([n,g,a,s], i) => x.ae_set_step(i, n, g, a, s));
  set("macro.2", .6); set("mx.1.src", 6); set("mx.1.dest", 1); set("mx.1.amount", .5);
  set("mod3.shape", 1); set("mod3.rate", 1); set("mx.2.src", 3); set("mx.2.dest", 0); set("mx.2.amount", .4);
  set("mx.3.src", 4); set("mx.3.dest", 3); set("mx.3.amount", .6); set("oscb.level", .4);
  x.ae_process(64); x.ae_play();
  const n = SR*2, out = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k); out.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); }
  compare("matrix", "out/matrix.wav", out);
}
// Phase 6: swing, probability, ratchets and the step value through the matrix.
{
  x.ae_init(SR);
  squelch.forEach(([n,g,a,s], i) => { x.ae_set_step(i, n, g, a, s); x.ae_set_step_x(i, i % 3 ? 100 : 60, i % 8 === 6 ? 3 : 1, (i % 4)/3); });
  set("seq.tempo", 126); set("seq.swing", .2); set("filter.cutoff", 420); set("filter.res", 16); set("filter.env", .6);
  set("amp.drive", 0); set("amp.release", .005);
  set("mx.1.src", 9); set("mx.1.dest", 1); set("mx.1.amount", -.5);
  x.ae_process(64); x.ae_play();
  const n = SR*2, out = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k); out.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); }
  compare("seq", "out/seq.wav", out);
}
// Phase 7: drive and chorus inserts with a delay send; then the reverb. Both channels.
for (const [name, setup] of [
  ["fx", () => { set("ins1.type", 1); set("ins1.a", .5); set("ins2.type", 2); set("ins2.mix", .5); set("send.type", 1); set("send.level", .4); }],
  ["reverb", () => { set("send.type", 0); set("send.level", .5); set("send.b", .6); }]]){
  x.ae_init(SR);
  squelch.forEach(([n,g,a,s], i) => x.ae_set_step(i, n, g, a, s));
  setup();
  x.ae_process(64); x.ae_play();
  const n = SR*2, L = new Float32Array(n), R = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128){ const k = Math.min(128, n-pos); x.ae_process(k);
    L.set(new Float32Array(x.memory.buffer, x.ae_buffer(), k), pos); R.set(new Float32Array(x.memory.buffer, x.ae_buffer_r(), k), pos); }
  compare(name+" L", `out/${name}-l.wav`, L); compare(name+" R", `out/${name}-r.wav`, R);
}
process.exit(failed ? 1 : 0);
