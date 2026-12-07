// AudioWorklet that runs the ACID ENGINEER C++ core (standalone WASM).
// Main thread -> worklet: {type:"init", bytes} first, then param / step / note / play / stop,
// and {type:"sound", data} (a loaded file; empty data clears it), answered with {type:"soundInfo"}.
// Worklet -> main thread, about 45 times a second: {type:"tele", fc, voices, steps:[{i,acc,t}], scope}.
const TELE_BLOCKS = 8;   // 8 x 128 samples between telemetry messages
const SCOPE = 1024;

// performance.now() where the worklet scope has it, else Date.now() (coarse, but summed over ~20 ms).
const clock = globalThis.performance?.now ? () => globalThis.performance.now() : () => Date.now();

class AcidEngineProcessor extends AudioWorkletProcessor {
  constructor(){
    super();
    this.x = null; this.pending = []; this.blocks = 0; this.steps = []; this.busy = 0; this.span = 0;
    this.lastCount = 0; this.ring = new Float32Array(SCOPE*2); this.ringPos = 0; this.active = false;
    this.port.onmessage = e => this.x ? this.handle(e.data) : this.queue(e.data);
  }
  async queue(msg){
    if (msg.type !== "init"){ this.pending.push(msg); return; }
    const module = await WebAssembly.compile(msg.bytes);
    // The module needs no imports today; stub any that appear later.
    const imports = {};
    for (const imp of WebAssembly.Module.imports(module)){
      (imports[imp.module] ||= {})[imp.name] = imp.kind === "function" ? () => 0 : undefined;
    }
    const inst = await WebAssembly.instantiate(module, imports);
    this.x = inst.exports;
    this.x._initialize?.();
    this.x.ae_init(sampleRate);
    this.lastCount = this.x.ae_step_count();
    this.pending.forEach(m => this.handle(m)); this.pending = [];
    this.port.postMessage({type:"ready"});
  }
  handle(m){
    const x = this.x;
    switch (m.type){
      case "param": x.ae_set_param(m.i, m.v); break;
      case "table": {  // phase 8: the 8 frames of a table, 128 points each, for the 3D view
        const out = new Float32Array(8*128);
        let ok = !!x.ae_table_frame;
        for (let f = 0; f < 8 && ok; f++){
          const p = x.ae_table_frame(m.t, f); if (!p){ ok = false; break; }
          const fr = new Float32Array(x.memory.buffer, p, 1024);
          for (let i = 0; i < 128; i++) out[f*128+i] = fr[i*8];
        }
        this.port.postMessage({type:"table", t:m.t, data: ok ? out : null});
        break;
      }
      case "step": x.ae_set_step(m.i, m.n, m.g, m.a, m.s); x.ae_set_step_x?.(m.i, m.p ?? 100, m.r ?? 1, m.m ?? 0); break;
      case "expr": x.ae_note_expr?.(m.m, m.k, m.v); break;  // phase 9: per-note bend / pressure / slide
      case "note": m.on ? x.ae_note_on(m.m) : x.ae_note_off(m.m); this.active = true; break;
      case "play": x.ae_play(); this.active = true; break;
      case "stop": x.ae_stop(); break;
      case "sound": {
        // The core builds the Sound between two process() calls, so one buffer is enough.
        const n = Math.min(m.data.length, x.ae_sound_max());
        new Float32Array(x.memory.buffer, x.ae_sound_data(), n).set(m.data.subarray(0, n));
        x.ae_sound_build(n);
        this.port.postMessage({type:"soundInfo", id:m.id, info:{hz:x.ae_sound_hz(), root:x.ae_sound_root(), cut:x.ae_sound_cut(), cycles:x.ae_sound_cycles()}});
        break;
      }
    }
  }
  process(_inputs, outputs){
    const out = outputs[0];
    if (!this.x || !out.length) return true;
    const n = out[0].length, x = this.x;
    const t0 = clock();
    x.ae_process(n);
    this.busy += clock() - t0; this.span += n;  // phase 9: CPU = render time / audio time
    const buf = new Float32Array(x.memory.buffer, x.ae_buffer(), n);
    // phase 7: stereo after the effects (older builds give the left channel only)
    const bufR = x.ae_buffer_r ? new Float32Array(x.memory.buffer, x.ae_buffer_r(), n) : buf;
    out[0].set(buf);
    for (let c = 1; c < out.length; c++) out[c].set(bufR);
    for (let i = 0; i < n; i++){ this.ring[this.ringPos] = buf[i]; this.ringPos = (this.ringPos+1) % this.ring.length; }
    const count = x.ae_step_count();
    if (count !== this.lastCount){ this.lastCount = count; this.steps.push({i:x.ae_last_step(), acc:!!x.ae_last_accent(), t:currentTime}); }
    if (++this.blocks >= TELE_BLOCKS){
      this.blocks = 0;
      const scope = new Float32Array(SCOPE*2);
      scope.set(this.ring.subarray(this.ringPos)); scope.set(this.ring.subarray(0, this.ringPos), this.ring.length-this.ringPos);
      this.port.postMessage({type:"tele", fc:x.ae_cutoff(), fc2:x.ae_cutoff2?.() ?? 0, mod:x.ae_mod ? [x.ae_mod(0), x.ae_mod(1), x.ae_mod(2), x.ae_mod(3)] : null, voices:x.ae_voices?.() ?? 0, cpu: this.busy / (this.span / sampleRate * 1000), steps:this.steps, scope}, [scope.buffer]);
      this.steps = []; this.busy = 0; this.span = 0;
    }
    return true;
  }
}
registerProcessor("acid-engineer", AcidEngineProcessor);
