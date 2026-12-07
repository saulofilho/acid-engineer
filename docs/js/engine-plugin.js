// The ACID ENGINEER core inside the plugin: the page runs in JUCE's WebView and
// talks to the AudioProcessor through window.__JUCE__.backend events.
// Same engine interface as engine.js and engine-wasm.js.
//   page -> plugin: event "ae" {type: param | step | note | play | stop | name | hello | sound}
//   plugin -> page: event "tele" {fc, fc2, voices, steps:[{i,acc}], scope:[...], params?:{changed}}
//                   event "state" {name, params, pattern, playing, sound?:{name, data, info}}
//                   event "soundInfo" {hz, root, cut, cycles}, after a sound is built
// A loaded sound travels as base64 16-bit PCM (sound.js) and is saved with the host's state.
export class PluginEngine {
  static supported(){ return !!(window.__JUCE__ && window.__JUCE__.backend); }

  constructor(table){
    this.name = "C++ core (plugin)";
    this.table = table;
    this.byId = new Map(table.map(p=>[p.id,p]));
    this.v = Object.fromEntries(table.map(p=>[p.id,p.default]));
    this.playing = false; this.held = new Set(); this.events = []; this.fc = this.v["filter.cutoff"];
    this.scopeBuf = null; this.onHostParam = null; this.onHostState = null;
    this.soundB64 = ""; this.soundInfo = null; this.onSoundInfo = null;
    this.backend = window.__JUCE__.backend;
    this.backend.addEventListener("tele", m => {
      this.fc = m.fc; this.fc2 = m.fc2; this.mod = m.mod; this.nVoices = m.voices || 0; if (isFinite(m.cpu)) this.cpuNow = this.cpuNow == null ? m.cpu : this.cpuNow + .1*(m.cpu - this.cpuNow);
      if (m.steps) this.events.push(...m.steps);
      if (m.scope) this.scopeBuf = m.scope;
      if (m.params && this.onHostParam) for (const [id,v] of Object.entries(m.params)) this.onHostParam(id, this._fromHost(id, v));
    });
    this.backend.addEventListener("state", s => this.onHostState?.(this._stateFromHost(s)));
    this.backend.addEventListener("soundInfo", info => { this.soundInfo = info; this.onSoundInfo?.(info); });
    this.backend.addEventListener("table", m => { const r = this.tableWait?.[m.t]; if (r){ delete this.tableWait[m.t]; r(m.data ? Float32Array.from(m.data) : null); } });
  }
  _send(m){ this.backend.emitEvent("ae", m); }
  tableFrames(t){  // phase 8: as in engine-wasm.js
    this.tableWait ||= {};
    return new Promise(ok => { this.tableWait[t] = ok; this._send({type:"table", t}); setTimeout(() => { if (this.tableWait[t] === ok){ delete this.tableWait[t]; ok(null); } }, 1000); });
  }
  _fromHost(id, v){ const p = this.byId.get(id); return p?.type==="choice" ? p.choices[Math.round(v)] ?? p.default : v; }
  _stateFromHost(s){
    const params = {};
    for (const [id,v] of Object.entries(s.params || {})) params[id] = this._fromHost(id, v);
    this.playing = !!s.playing;
    // The plugin already holds this sound: remember it, so loading the state does not send it back.
    this.soundB64 = s.sound?.data || ""; this.soundInfo = s.sound?.info || null;
    return {...s, params};
  }
  /** Ask the plugin for its saved state; resolves with a preset object, or null. */
  hostState(){
    return new Promise(resolve => {
      const prev = this.onHostState, t = setTimeout(()=>{ this.onHostState = prev; resolve(null); }, 800);
      this.onHostState = s => { clearTimeout(t); this.onHostState = prev; resolve(s); };
      this._send({type:"hello"});
    });
  }

  ensure(){ return Promise.resolve(); }
  setParam(id, value){
    const p = this.byId.get(id); if (!p) return;
    this.v[id] = value;
    this._send({type:"param", id, v: p.type==="choice" ? p.choices.indexOf(value) : value});
  }
  getParam(id){ return this.v[id]; }
  setPattern(steps){ steps.forEach((s,i) => this._send({type:"step", i, n:s.n, g:s.g, a:s.a, s:s.s, p:s.p ?? 100, r:s.r ?? 1, m:s.m ?? 0})); }
  /** data: Float32Array (unused here), b64: the same sound as sound.js stores it; null clears. */
  loadSound(_data, b64, name){
    if ((b64 || "") === this.soundB64){ if (this.soundInfo) queueMicrotask(()=>this.onSoundInfo?.(this.soundInfo)); return; }
    this.soundB64 = b64 || ""; this.soundInfo = null;
    this._send({type:"sound", name: name || "", data: this.soundB64});
  }
  setName(name){ this._send({type:"name", name}); }
  async noteOn(midi){ this.held.add(midi); this._send({type:"note", on:true, m:midi}); }
  noteOff(midi){ this.held.delete(midi); this._send({type:"note", on:false, m:midi}); }
  cpu(){ return this.cpuNow ?? 0; }  // phase 9: the host's MIDI reaches the core directly, so no expression() here
  async play(){ this.playing = true; this._send({type:"play"}); }
  stop(){ this.playing = false; this._send({type:"stop"}); this.events.length = 0; }
  poll(){ const out = this.events; this.events = []; return out; }
  cutoffNow(){ return this.fc; }
  cutoff2Now(){ return this.fc2 || this.v["filter2.cutoff"]; }
  modNow(i){ return this.mod?.[i] ?? 0; }
  voices(){ return this.nVoices || 0; }
  scope(buf){
    if (!this.scopeBuf) return false;
    const n = Math.min(buf.length, this.scopeBuf.length);
    for (let i = 0; i < n; i++) buf[i] = this.scopeBuf[i];
    return true;
  }
}
