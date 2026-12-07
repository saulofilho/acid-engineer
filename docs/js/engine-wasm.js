// The ACID ENGINEER C++ core in the browser: WASM inside an AudioWorklet.
// Implements the same engine interface as the phase 0 stand-in (engine.js),
// so the UI does not know which one it talks to.
const base = new URL("..", import.meta.url);

export class WasmEngine {
  static supported(){ return typeof AudioWorkletNode === "function" && typeof WebAssembly === "object"; }

  constructor(table){
    this.name = "C++ core (WebAssembly)";
    this.table = table;
    this.index = new Map(table.map((p,i)=>[p.id,i]));
    this.v = Object.fromEntries(table.map(p=>[p.id,p.default]));
    this.pattern = Array.from({length:16}, ()=>({n:0,g:0,a:0,s:0}));
    this.ctx = null; this.node = null; this.playing = false; this.held = new Set();
    this.events = []; this.fc = this.v["filter.cutoff"]; this.scopeBuf = null; this.starting = null;
    this.sound = null; this.soundId = 0; this.onSoundInfo = null;
  }

  ensure(){ return this.starting ||= this._start(); }
  async _start(){
    const ctx = this.ctx = new (window.AudioContext||window.webkitAudioContext)({latencyHint:"interactive"});
    const [bytes] = await Promise.all([
      fetch(new URL("wasm/acid-engineer.wasm", base)).then(r=>{ if (!r.ok) throw new Error("wasm "+r.status); return r.arrayBuffer(); }),
      ctx.audioWorklet.addModule(new URL("js/worklet.js", base)),
    ]);
    this.node = new AudioWorkletNode(ctx, "acid-engineer", {numberOfInputs:0, outputChannelCount:[2]});
    this.node.port.onmessage = e => {
      const m = e.data;
      if (m.type === "tele"){ this.fc = m.fc; this.fc2 = m.fc2; this.mod = m.mod; this.nVoices = m.voices; if (isFinite(m.cpu)) this.cpuNow = this.cpuNow == null ? m.cpu : this.cpuNow + .1*(m.cpu - this.cpuNow); this.scopeBuf = m.scope; this.events.push(...m.steps); }
      else if (m.type === "soundInfo" && m.id === this.soundId) this.onSoundInfo?.(m.info);
      else if (m.type === "table"){ const r = this.tableWait?.[m.t]; if (r){ delete this.tableWait[m.t]; r(m.data); } }
    };
    this.node.port.postMessage({type:"init", bytes}, [bytes]);
    this.table.forEach(p => this._sendParam(p.id));
    this._sendPattern();
    if (this.sound) this._sendSound();
    this.node.connect(ctx.destination);
    if (ctx.state !== "running") await ctx.resume();
  }
  _post(m){ this.node?.port.postMessage(m); }
  /** Phase 8: a table's 8 frames x 128 points (Float32Array), or null (no core yet, or no sound for "file"). */
  tableFrames(t){
    if (!this.node) return Promise.resolve(null);
    this.tableWait ||= {};
    return new Promise(ok => { this.tableWait[t] = ok; this._post({type:"table", t}); setTimeout(() => { if (this.tableWait[t] === ok){ delete this.tableWait[t]; ok(null); } }, 1000); });
  }
  _sendParam(id){
    const p = this.table[this.index.get(id)], v = this.v[id];
    this._post({type:"param", i:this.index.get(id), v: p.type==="choice" ? p.choices.indexOf(v) : v});
  }
  _sendPattern(){ this.pattern.forEach((s,i) => this._post({type:"step", i, n:s.n, g:s.g, a:s.a, s:s.s, p:s.p ?? 100, r:s.r ?? 1, m:s.m ?? 0})); }

  /** A loaded file (Float32Array, mono, 44.1 kHz) or null. The analysis arrives in onSoundInfo(info). */
  loadSound(data){ this.sound = data; this.soundId++; if (this.node) this._sendSound(); }
  _sendSound(){ const d = this.sound || new Float32Array(0); this._post({type:"sound", id:this.soundId, data:d.slice()}); }

  setParam(id, value){ if (!this.index.has(id)) return; this.v[id] = value; this._sendParam(id); }
  getParam(id){ return this.v[id]; }
  setPattern(steps){ this.pattern = steps.map(s=>({...s})); this._sendPattern(); }

  async noteOn(midi){ await this.ensure(); this.held.add(midi); this._post({type:"note", on:true, m:midi}); }
  noteOff(midi){ this.held.delete(midi); this._post({type:"note", on:false, m:midi}); }
  expression(midi, kind, value){ this._post({type:"expr", m:midi, k:kind, v:value}); }  // phase 9: 0 bend st, 1 pressure, 2 slide
  cpu(){ return this.cpuNow ?? 0; }
  async play(){ await this.ensure(); if (this.playing) return; this.playing = true; this._post({type:"play"}); }
  stop(){ if (!this.playing) return; this.playing = false; this._post({type:"stop"}); this.events.length = 0; }

  poll(){
    if (!this.ctx) return [];
    const now = this.ctx.currentTime, out = [];
    while (this.events.length && this.events[0].t <= now) out.push(this.events.shift());
    return out;
  }
  cutoffNow(){ return this.fc; }
  cutoff2Now(){ return this.fc2 || this.v["filter2.cutoff"]; }
  modNow(i){ return this.mod?.[i] ?? 0; }
  voices(){ return this.nVoices || 0; }
  scope(buf){
    if (!this.scopeBuf || (!this.playing && !this.held.size)) return false;
    buf.set(this.scopeBuf.subarray(0, Math.min(buf.length, this.scopeBuf.length)));
    return true;
  }
}
