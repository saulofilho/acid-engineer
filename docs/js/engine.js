// Stand-in engine for phase 0: one mono acid voice made of Web Audio nodes.
//
// It implements the ENGINE INTERFACE that the UI talks to. In phase 1 the C++
// core, compiled to WASM and running in an AudioWorklet, implements the same
// interface and replaces this file; the UI does not change.
//
// Engine interface
//   ensure()               start or resume audio (must follow a user gesture)
//   setParam(id, value)    value in the parameter's own unit (see params.json)
//   getParam(id)
//   setPattern(steps)      16 steps of {n: 0..24 semitones over A1, g, a, s: 0|1}
//   noteOn(midi) / noteOff(midi)
//   play() / stop() / playing
//   poll()                 sequencer events that are now audible: [{i, acc}]
//   cutoffNow()            current filter cutoff in Hz (for the face)
//   cutoff2Now()           Filter 2's cutoff (phase 4; optional)
//   tableFrames(t)         a Promise of a table's 8 frames x 128 points, or null (phase 8; optional)
//   expression(m, kind, v) per-note bend (st) / pressure 0..1 / slide 0..1 (phase 9; optional, Web MIDI)
//   cpu()                  render time / audio time, smoothed (phase 9; optional)
//   modNow(i)              LFO 1, LFO 2 (-1..1), the mod envelope (0..1) of the last voice, LFO 3 (phase 5; optional)
//   scope(Float32Array)    fills the buffer with recent output; false if silent
//
// Only what the UI needs to be playable lives here. Real features go into the core.

const BASE_HZ = 55; // A1, step note 0

function driveCurve(d){
  const n=1024, c=new Float32Array(n), k=1+d*24, nm=Math.tanh(k);
  for (let i=0;i<n;i++){ const x=i/(n-1)*2-1; c[i]=Math.tanh(k*x)/nm; }
  return c;
}

export class StandInEngine {
  constructor(table){
    this.name = "stand-in (Web Audio)";
    this.table = new Map(table.map(p=>[p.id,p]));
    this.v = Object.fromEntries(table.map(p=>[p.id,p.default]));
    this.pattern = Array.from({length:16}, ()=>({n:0,g:0,a:0,s:0}));
    this.ctx = null; this.playing = false; this.queue = []; this.held = [];
    this.env = {t0:-1, peak:0, base:0, tau:.1};
    this.prevFreq = BASE_HZ; this.prevSlide = false; this.step = 0; this.next = 0; this.timer = 0;
  }

  async ensure(){
    if (!this.ctx){
      const c = this.ctx = new (window.AudioContext||window.webkitAudioContext)({latencyHint:"interactive"});
      this.osc = c.createOscillator(); this.osc.type = this._wave(); this.osc.frequency.value = BASE_HZ;
      this.filt = c.createBiquadFilter(); this.filt.type = "lowpass";
      this.filt.frequency.value = this.v["filter.cutoff"]; this.filt.Q.value = this.v["filter.res"];
      this.shaper = c.createWaveShaper(); this.shaper.curve = driveCurve(this.v["amp.drive"]); this.shaper.oversample = "4x";
      this.vca = c.createGain(); this.vca.gain.value = 0;
      this.master = c.createGain(); this.master.gain.value = this._vol();
      this.analyser = c.createAnalyser(); this.analyser.fftSize = 2048;
      this.osc.connect(this.filt).connect(this.shaper).connect(this.vca).connect(this.master).connect(this.analyser).connect(c.destination);
      this.osc.start();
    }
    if (this.ctx.state !== "running") await this.ctx.resume();
  }

  _wave(){ return this.v["osc.wave"]==="square" ? "square" : "sawtooth"; }
  _vol(){ return .5*this.v["amp.volume"]; }

  setParam(id, value){
    if (!this.table.has(id)) return;
    this.v[id] = value;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (id){
      case "osc.wave": this.osc.type = this._wave(); break;
      case "filter.res": this.filt.Q.setTargetAtTime(value, t, .01); break;
      case "amp.drive": this.shaper.curve = driveCurve(value); break;
      case "amp.volume": this.master.gain.setTargetAtTime(this._vol(), t, .02); break;
      case "filter.cutoff": if (!this.playing && !this.held.length) this.filt.frequency.setTargetAtTime(value, t, .02); break;
    }
  }
  getParam(id){ return this.v[id]; }
  setPattern(steps){ this.pattern = steps.map(s=>({...s})); }

  _hz(semisOverA1){ return BASE_HZ*Math.pow(2, (semisOverA1+this.v["osc.tune"])/12); }
  _midiHz(m){ return 440*Math.pow(2, (m-69+this.v["osc.tune"])/12); }

  // New note: pitch, amp and filter envelope. With glide > 0 it only slides the pitch (legato).
  _trigger(freq, t, acc, glide){
    if (glide > 0){
      this.osc.frequency.setValueAtTime(this.prevFreq, t);
      this.osc.frequency.exponentialRampToValueAtTime(freq, t+glide);
      this.prevFreq = freq; return null;
    }
    this.osc.frequency.setValueAtTime(freq, t);
    const g = this.vca.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime((.55+.45*acc)*this.v["osc.level"], t, .002);
    const base = this.v["filter.cutoff"], peak = Math.min(16000, base*Math.pow(2, this.v["filter.env"]*5+acc*1.6));
    const tau = Math.max(.02, this.v["filter.decay"]*(acc?.6:1))/3, f = this.filt.frequency;
    f.cancelScheduledValues(t); f.setValueAtTime(peak, t); f.setTargetAtTime(base, t, tau);
    this.prevFreq = freq;
    return {t0:t, peak, base, tau};
  }
  _release(t, cancel=false){ if (cancel) this.vca.gain.cancelScheduledValues(t); this.vca.gain.setTargetAtTime(0, t, .012); }

  async noteOn(midi){
    await this.ensure();
    const t = this.ctx.currentTime, legato = this.held.length > 0;
    this.held = this.held.filter(n=>n!==midi); this.held.push(midi);
    const env = this._trigger(this._midiHz(midi), t, 0, legato ? .06 : 0);
    if (env) this.env = env;
  }
  noteOff(midi){
    this.held = this.held.filter(n=>n!==midi);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.held.length) this._trigger(this._midiHz(this.held[this.held.length-1]), t, 0, .06);
    else if (!this.playing) this._release(t);
  }

  async play(){
    await this.ensure();
    if (this.playing) return;
    this.playing = true; this.step = 0; this.prevSlide = false; this.next = this.ctx.currentTime+.06;
    this._schedule(); this.timer = setInterval(()=>this._schedule(), 25);
  }
  stop(){
    if (!this.playing) return;
    this.playing = false; clearInterval(this.timer); this.queue.length = 0;
    this._release(this.ctx.currentTime, true);
  }
  _schedule(){
    while (this.next < this.ctx.currentTime+.12){
      const dur = 60/this.v["seq.tempo"]/4;
      this._step(this.step, this.next, dur);
      this.next += dur; this.step = (this.step+1)%16;
    }
  }
  _step(i, t, dur){
    const st = this.pattern[i];
    if (!st.g){ this._release(t, true); this.prevSlide = false; this.queue.push({i, t, acc:false}); return; }
    const acc = st.a ? this.v["amp.accent"] : 0;
    const env = this._trigger(this._hz(st.n), t, acc, this.prevSlide ? dur*.55 : 0);
    this.queue.push({i, t, acc:!!st.a, env});
    if (!st.s) this._release(t+dur*.62);
    this.prevSlide = !!st.s;
  }

  poll(){
    const out = [];
    if (!this.ctx) return out;
    const now = this.ctx.currentTime;
    while (this.queue.length && this.queue[0].t <= now){
      const q = this.queue.shift();
      if (q.env) this.env = q.env;
      out.push({i:q.i, acc:q.acc});
    }
    return out;
  }
  cutoffNow(){
    if (!this.ctx || this.env.t0 < 0) return this.v["filter.cutoff"];
    const {t0, peak, base, tau} = this.env, dt = this.ctx.currentTime-t0;
    if (!this.playing && !this.held.length && dt > tau*8) return this.v["filter.cutoff"];
    return base+(peak-base)*Math.exp(-Math.max(0, dt)/tau);
  }
  scope(buf){
    if (!this.analyser || (!this.playing && !this.held.length)) return false;
    this.analyser.getFloatTimeDomainData(buf); return true;
  }
}
