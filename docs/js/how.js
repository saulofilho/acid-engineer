// /how/ — How it works. Each section has a small demo: a drawing made from the same
// formulas as core/engine.cpp, a control or two, and a Listen button played by the core.
import {C, f1, lpDb, ladderDb, filterDb, chainDb, formantPos, faceInner, poster, LOCKUP, mount, stepAnims, flip, grain, skinFor, reduceMotion, rng32 as rng} from "./art.js";
import {StandInEngine} from "./engine.js";
import {WasmEngine} from "./engine-wasm.js";

grain();
const $ = s => document.querySelector(s);
const table = (await (await fetch("../js/params.json")).json()).params;
const DEF = Object.fromEntries(table.map(p=>[p.id,p.default]));
const engine = WasmEngine.supported() ? new WasmEngine(table) : new StandInEngine(table);
$("#engineName").textContent = engine.name;
$("#brand").innerHTML = `<svg viewBox="-8 -8 676 336" aria-hidden="true">${LOCKUP}</svg>`;
const strip = mount($("#strip"), poster({W:1600,H:120,min:60,U:20,seed:311,label:"Patchwork strip"}));

// Table of contents from the section heads.
$("#toc").innerHTML = [...document.querySelectorAll(".hsec")].map(s =>
  `<li><a href="#${s.id}">${s.querySelector(".no").textContent} ${s.querySelector("h2").textContent}</a></li>`).join("");

/* ---------- the core's numbers (core/engine.cpp) ---------- */
const A1 = 55, STEP = bpm => 60/bpm/4;
const envPeak = (base, env, acc) => Math.min(16000, base*2**(env*5 + acc*1.6));
const envTau = (decay, acc) => Math.max(.02, decay*(acc>0 ? .6 : 1))/3;
const driveK = d => 1 + d*24;
const shape = (x, d) => { const k = driveK(d); return Math.tanh(k*x)/Math.tanh(k); };
const wave = (w, ph) => w==="square" ? (ph<.5 ? 1 : -1) : 1 - 2*ph;          // naive shapes for drawing
const harm = (w, n) => w==="square" ? (n%2 ? 1/n : 0) : 1/n;                    // harmonic amplitudes

/* ---------- small SVG helpers ---------- */
const W = 420, H = 220;
const svg = (body, h=H, label="") => `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${label}">${body}</svg>`;
const path = (pts, col, w=4, extra="") => `<path d="${pts.map((p,i)=>(i?"L":"M")+f1(p[0])+" "+f1(p[1])).join("")}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
const logX = (f, x0, x1, lo=30, hi=16000) => x0 + (x1-x0)*Math.log(f/lo)/Math.log(hi/lo);
const fmtHz = v => v>=1000 ? (v/1000).toFixed(2)+" kHz" : Math.round(v)+" Hz";
const freqAxis = (y, x0=10, x1=W-10) => [100,1000,10000].map(f =>
  `<line x1="${f1(logX(f,x0,x1))}" y1="${y}" x2="${f1(logX(f,x0,x1))}" y2="${y+6}" stroke="${C.ink}" stroke-width="2"/><text x="${f1(logX(f,x0,x1))}" y="${y+18}" text-anchor="middle" class="ax">${f>=1000?f/1000+"k":f}</text>`).join("");

/* ---------- one demo = controls + drawing + Listen ---------- */
let playingDemo = null, stopTimer = 0;
function stopAll(){
  clearTimeout(stopTimer); clearTimeout(noteT); chordT.forEach(clearTimeout);
  engine.stop(); for (const m of [...engine.held]) engine.noteOff(m); for (const m of CHORD) engine.noteOff(m);
  if (playingDemo){ playingDemo.btn.textContent = "Listen"; playingDemo.btn.setAttribute("aria-pressed","false"); playingDemo = null; }
}
function apply(params){ for (const [id,v] of Object.entries({...DEF, ...params})) engine.setParam(id, v); }

function demo(name, {controls, draw, params, listen, tour}){
  const card = document.querySelector(`[data-demo="${name}"]`);
  const st = {};
  card.innerHTML = `<div class="dctl"></div><div class="dart"></div>
    <div class="dbtn"><button type="button" class="btn" aria-pressed="false">Listen</button><a class="btn wh" href="../play/?tour=${tour}">Try it in Play</a></div>`;
  const ctl = card.querySelector(".dctl"), art = card.querySelector(".dart"), btn = card.querySelector(".dbtn button");
  const me = {btn, st};
  const redraw = () => { art.innerHTML = draw(st); if (playingDemo===me) apply(params(st)); };
  for (const c of controls){
    st[c.id] = c.value;
    if (c.choices){
      const g = document.createElement("div"); g.className = "seg"; g.setAttribute("role","group"); g.setAttribute("aria-label", c.label);
      g.innerHTML = c.choices.map(v=>`<button type="button" data-v="${v}" aria-pressed="${v===c.value}">${v}</button>`).join("");
      g.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return;
        st[c.id] = b.dataset.v; g.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed", String(x===b))); redraw(); });
      ctl.append(g);
    } else {
      const l = document.createElement("label"); l.className = "rng";
      const show = v => c.fmt ? c.fmt(v) : (+v).toFixed(2);
      // Log controls move over 0..1000 and map to min..max exponentially.
      const toV = x => c.log ? c.min*Math.pow(c.max/c.min, x/1000) : +x;
      const toX = v => c.log ? 1000*Math.log(v/c.min)/Math.log(c.max/c.min) : v;
      l.innerHTML = c.log
        ? `<span>${c.label}</span><input type="range" min="0" max="1000" step="1" value="${f1(toX(c.value))}"><output>${show(c.value)}</output>`
        : `<span>${c.label}</span><input type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}"><output>${show(c.value)}</output>`;
      const inp = l.querySelector("input"), out = l.querySelector("output");
      inp.addEventListener("input", () => { st[c.id] = toV(+inp.value); out.textContent = show(st[c.id]); redraw(); });
      ctl.append(l);
    }
  }
  btn.addEventListener("click", async () => {
    if (playingDemo===me){ stopAll(); return; }
    stopAll(); playingDemo = me; btn.textContent = "Stop"; btn.setAttribute("aria-pressed","true");
    apply(params(st));
    const secs = await listen(st);
    stopTimer = setTimeout(stopAll, secs*1000);
  });
  me.draw = redraw; redraw();
  return me;
}
// One held note (A1), released after `len` seconds.
let noteT = 0;
const note = (len=.9) => async () => { await engine.noteOn(45); clearTimeout(noteT); noteT = setTimeout(()=>engine.noteOff(45), len*1000); return len + .6; };
const loopFor = (steps, bpm, loops) => async () => { engine.setPattern(steps); await engine.play(); return loops*16*STEP(bpm); };

/* ---------- 01 oscillator ---------- */
demo("osc", {
  tour: "wave",
  controls: [{id:"w", label:"Wave", choices:["saw","square"], value:"saw"}],
  params: s => ({"osc.wave":s.w, "filter.cutoff":3000, "filter.res":0, "filter.env":0, "amp.drive":0}),
  listen: note(1.1),
  draw: s => {
    const pts = []; for (let i=0;i<=400;i++){ const t=i/400*2.5, ph=t%1; pts.push([10+i, 60 - 40*wave(s.w, ph)]); }
    let bars = ""; const bw = 400/16;
    for (let n=1;n<=16;n++){ const a = harm(s.w,n), h = a*66; bars += `<rect x="${f1(10+(n-1)*bw+3)}" y="${f1(205-h)}" width="${f1(bw-6)}" height="${f1(h)}" fill="${n===1?C.pink:C.violet}" stroke="${C.ink}" stroke-width="2"/>`; }
    return svg(`<rect width="${W}" height="112" fill="${C.ink}"/>${path(pts, C.yellow, 4)}
      <text x="10" y="128" class="ax">HARMONICS 1–16 (×55 Hz)</text>${bars}<line x1="10" y1="205" x2="410" y2="205" stroke="${C.ink}" stroke-width="3"/>`,
      H, `${s.w} wave and its first 16 harmonics`);
  },
});

/* ---------- 02 filter ---------- */
const fDemo = demo("filter", {
  tour: "cutoff-down",
  controls: [
    {id:"fc", label:"Cutoff", min:60, max:3000, step:1, value:420, fmt:fmtHz},
    {id:"q", label:"Res", min:0, max:24, step:.1, value:16, fmt:v=>(+v).toFixed(1)+" dB"},
  ],
  params: s => ({"osc.wave":"saw", "filter.cutoff":s.fc, "filter.res":s.q, "filter.env":0, "amp.drive":0}),
  listen: note(1.1),
  draw: s => {
    const x0=10, x1=300, y0=20, dbY = db => y0 + (24-Math.max(-48,Math.min(24,db)))*2.4;   // +24..−48 dB
    const pts=[]; for (let i=0;i<=200;i++){ const f = 30*Math.pow(16000/30, i/200); pts.push([logX(f,x0,x1), dbY(lpDb(f,s.fc,s.q))]); }
    let bars=""; for (let n=1; n*A1<16000 && n<=200; n++){ const f=n*A1, a=20*Math.log10(1/n)+lpDb(f,s.fc,s.q);
      if (a>-48) bars += `<line x1="${f1(logX(f,x0,x1))}" y1="${f1(dbY(-48))}" x2="${f1(logX(f,x0,x1))}" y2="${f1(dbY(a))}" stroke="${C.violet}" stroke-width="2"/>`; }
    const face = `<g transform="translate(312 52) scale(.42)">${faceInner({fc:s.fc, q:s.q})}</g>`;
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${f1(dbY(-48)-y0)}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <line x1="${x0}" y1="${f1(dbY(0))}" x2="${x1}" y2="${f1(dbY(0))}" stroke="${C.ink}" stroke-opacity=".3" stroke-width="2" stroke-dasharray="4 4"/>
      ${bars}${path(pts, C.ink, 4)}
      <line x1="${f1(logX(s.fc,x0,x1))}" y1="${y0}" x2="${f1(logX(s.fc,x0,x1))}" y2="${f1(dbY(-48))}" stroke="${C.pink}" stroke-width="3"/>
      ${freqAxis(f1(dbY(-48)), x0, x1)}<text x="${x0}" y="14" class="ax">LEVEL (dB) · FREQUENCY (Hz)</text>${face}`,
      H, `Lowpass response at ${fmtHz(s.fc)} with ${(+s.q).toFixed(1)} dB resonance`);
  },
});

/* ---------- 03 envelope ---------- */
demo("env", {
  tour: "env",
  controls: [
    {id:"env", label:"Env mod", min:0, max:1, step:.01, value:.6},
    {id:"decay", label:"Decay", min:.05, max:1.2, step:.01, value:.28, fmt:v=>(+v).toFixed(2)+" s"},
  ],
  params: s => ({"osc.wave":"saw", "filter.cutoff":300, "filter.res":16, "filter.env":s.env, "filter.decay":s.decay, "amp.drive":0}),
  listen: s => loopFor(Array.from({length:16},(_,i)=>({n:[0,0,12,0][i%4], g:i%2?0:1, a:0, s:0})), 128, 1)(),
  draw: s => {
    const base=300, x0=10, x1=410, y0=16, y1=190, T=1, yF = f => y1 - (y1-y0)*Math.log(f/60)/Math.log(16000/60);
    const pk = envPeak(base, s.env, 0), tau = envTau(s.decay, 0), pts=[];
    for (let i=0;i<=200;i++){ const t=i/200*T; pts.push([x0+(x1-x0)*t/T, yF(base+(pk-base)*Math.exp(-t/tau))]); }
    const xt = x0+(x1-x0)*Math.min(1,tau)/T;
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <line x1="${x0}" y1="${f1(yF(base))}" x2="${x1}" y2="${f1(yF(base))}" stroke="${C.ink}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="4 4"/>
      <line x1="${f1(xt)}" y1="${y0}" x2="${f1(xt)}" y2="${y1}" stroke="${C.pink}" stroke-width="3"/>
      ${path(pts, C.violet, 5)}
      <text x="${x0+6}" y="${f1(Math.max(y0+14, yF(pk)-6))}" class="ax">PEAK ${fmtHz(pk)}</text>
      <text x="${x1-6}" y="${f1(yF(base)-6)}" text-anchor="end" class="ax">CUTOFF 300 Hz</text>
      <text x="${f1(xt+6)}" y="${y1-8}" class="ax">τ ${(tau*1000).toFixed(0)} ms</text>
      <text x="${x0}" y="208" class="ax">0 s</text><text x="${x1}" y="208" text-anchor="end" class="ax">1 s</text>`,
      H, `Cutoff over one second: up to ${fmtHz(pk)}, falling with a time constant of ${(tau*1000).toFixed(0)} ms`);
  },
});

/* ---------- 04 drive ---------- */
demo("drive", {
  tour: "drive",
  controls: [{id:"d", label:"Drive", min:0, max:1, step:.01, value:.3}],
  params: s => ({"osc.wave":"saw", "filter.cutoff":700, "filter.res":14, "filter.env":.3, "amp.drive":s.d}),
  listen: note(1.1),
  draw: s => {
    const curve=[]; for (let i=0;i<=100;i++){ const x=-1+2*i/100; curve.push([10+i*1.6, 105-90*shape(x,s.d)]); }
    const sine=[], clip=[]; for (let i=0;i<=220;i++){ const ph=i/220*2, x=.9*Math.sin(2*Math.PI*ph); sine.push([190+i, 105-80*x]); clip.push([190+i, 105-80*shape(x,s.d)]); }
    const face = `<g transform="translate(330 128) scale(.34)">${faceInner({fc:900,q:10,mood:s.d>.6?"drive":"idle",skin:skinFor(s.d)})}</g>`;
    return svg(`<rect x="10" y="15" width="160" height="180" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <line x1="10" y1="105" x2="170" y2="105" stroke="${C.ink}" stroke-opacity=".3" stroke-width="2"/><line x1="90" y1="15" x2="90" y2="195" stroke="${C.ink}" stroke-opacity=".3" stroke-width="2"/>
      ${path(curve, C.violet, 5)}<text x="10" y="212" class="ax">IN → OUT, k = ${driveK(s.d).toFixed(1)}</text>
      <rect x="190" y="15" width="220" height="180" fill="${C.ink}"/>${path(sine, C.paper, 2, 'stroke-opacity=".4"')}${path(clip, C.yellow, 4)}
      ${face}`,
      H, `Soft clipper with k = ${driveK(s.d).toFixed(1)}`);
  },
});

/* ---------- 05 accent and slide ---------- */
const AS_NOTES = [0,0,12,0,3,0,12,7];
const asSteps = st => (st.acc ||= [1,0,0,0,1,0,0,0], st.sld ||= [0,0,1,0,0,0,0,0], AS_NOTES).map((n,i)=>({n, g:1, a:st.acc[i]?1:0, s:st.sld[i]?1:0}));
const accDemo = demo("accent", {
  tour: "accent",
  controls: [],
  params: () => ({"osc.wave":"saw", "filter.cutoff":300, "filter.res":17, "filter.env":.55, "filter.decay":.3, "amp.drive":.3}),
  listen: st => loopFor([...asSteps(st), ...asSteps(st)], 120, 2)(),
  draw: st => {
    const bpm=120, sp=STEP(bpm), N=8, x0=10, x1=410, xs = t => x0+(x1-x0)*t/(N*sp);
    const yF = f => 120 - 100*Math.log(f/60)/Math.log(16000/60), yP = n => 175 - n*2.4;
    const steps = asSteps(st), cut=[], pitch=[]; let base=300, pk=base, tau=.1, t0=0, t0g=0, prevSlide=false, from=steps[0].n, to=from, gl=0;
    for (let i=0;i<=N*40;i++){
      const t = i/(N*40)*N*sp, k = Math.min(N-1, Math.floor(i/40)), s = steps[k];
      if (i%40===0 && i<N*40){   // a new step: retrigger, or glide when the step before has slide
        const acc = s.a ? DEF["amp.accent"] : 0;
        if (prevSlide && k>0){ from=to; to=s.n; gl=sp*.55; t0g=t; }
        else { pk=envPeak(base,.55,acc); tau=envTau(.3,acc); t0=t; from=to=s.n; gl=0; }
        prevSlide = !!s.s;
      }
      const dt=t-t0; cut.push([xs(t), yF(base+(pk-base)*Math.exp(-dt/tau))]);
      const g = gl ? Math.min(1,(t-t0g)/gl) : 1; pitch.push([xs(t), yP(from+(to-from)*g)]);
    }
    let cells="";
    for (let i=0;i<N;i++){
      const x = xs(i*sp);
      cells += `<rect x="${f1(x)}" y="186" width="${f1(xs(sp)-x0-4)}" height="14" fill="${steps[i].a?C.pink:C.paper}" stroke="${C.ink}" stroke-width="2"/>`
             + (steps[i].s ? `<rect x="${f1(x)}" y="202" width="${f1(xs(sp)-x0-4)}" height="10" fill="${C.orange}" stroke="${C.ink}" stroke-width="2"/>` : "");
    }
    return svg(`<rect x="${x0}" y="12" width="${x1-x0}" height="112" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${path(cut, C.violet, 4)}
      <text x="${x0+6}" y="26" class="ax">FILTER CUTOFF</text>
      <rect x="${x0}" y="128" width="${x1-x0}" height="56" fill="${C.ink}"/>${path(pitch, C.yellow, 4)}
      <text x="${x0+6}" y="142" class="ax" style="fill:${C.paper}">PITCH</text>${cells}`, 216,
      "Eight steps: filter cutoff and pitch over time, with the accented and slid steps marked");
  },
});
// Accent / slide toggles: one row of 8 per switch.
{
  const st = accDemo.st;
  const ctl = document.querySelector('[data-demo="accent"] .dctl');
  for (const [k,lab,cls] of [["acc","Acc","a"],["sld","Sld","s"]]){
    const row = document.createElement("div"); row.className = "half dsteps"; row.setAttribute("role","group"); row.setAttribute("aria-label", lab);
    row.innerHTML = `<span class="mono">${lab}</span>` + st[k].map((v,i)=>`<button type="button" class="tg ${cls}" aria-label="Step ${i+1} ${lab==="Acc"?"accent":"slide"}" aria-pressed="${!!v}">${i+1}</button>`).join("");
    row.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const i = [...row.querySelectorAll("button")].indexOf(b);
      st[k][i] = st[k][i] ? 0 : 1; b.setAttribute("aria-pressed", String(!!st[k][i])); accDemo.draw();
      if (playingDemo===accDemo) engine.setPattern([...asSteps(st), ...asSteps(st)]); });
    ctl.append(row);
  }
  accDemo.draw();
}

/* ---------- 06 sequencer ---------- */
const squelch = await (await fetch("../presets/squelch.json")).json();
let seqNow = -1;
const seqDemo = demo("seq", {
  tour: "play",
  controls: [{id:"bpm", label:"Tempo", min:60, max:180, step:1, value:128, fmt:v=>Math.round(v)+" bpm"}],
  params: s => ({...squelch.params, "seq.tempo":s.bpm}),
  listen: s => loopFor(squelch.pattern, s.bpm, 2)(),
  draw: s => {
    const cx=110, cy=110, R=86; let ring="";
    squelch.pattern.forEach((p,i) => {
      const a = (i/16)*2*Math.PI - Math.PI/2, x=cx+R*Math.cos(a), y=cy+R*Math.sin(a), r = 14;
      const fill = i===seqNow ? C.yellow : !p.g ? C.ink : p.a ? C.pink : C.sky;
      ring += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${fill}" stroke="${C.ink}" stroke-width="3"/>`
            + (p.s ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r+5}" fill="none" stroke="${C.orange}" stroke-width="4"/>` : "");
    });
    const sp = STEP(s.bpm);
    return svg(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${C.ink}" stroke-width="3" stroke-dasharray="3 6"/>${ring}
      <text x="${cx}" y="${cy-4}" text-anchor="middle" class="big">${Math.round(s.bpm)}</text><text x="${cx}" y="${cy+16}" text-anchor="middle" class="ax">BPM</text>
      <g class="ax" transform="translate(230 40)">
        <text y="0">ONE STEP</text><text y="22" class="big">${(sp*1000).toFixed(0)} ms</text>
        <text y="56">ONE LOOP</text><text y="78" class="big">${(16*sp).toFixed(2)} s</text>
        <rect y="104" width="14" height="14" fill="${C.sky}" stroke="${C.ink}" stroke-width="2"/><text x="20" y="116">NOTE</text>
        <rect x="80" y="104" width="14" height="14" fill="${C.pink}" stroke="${C.ink}" stroke-width="2"/><text x="100" y="116">ACCENT</text>
        <rect y="126" width="14" height="14" fill="${C.ink}"/><text x="20" y="138">REST</text>
        <circle cx="87" cy="133" r="7" fill="none" stroke="${C.orange}" stroke-width="3"/><text x="100" y="138">SLIDE</text>
      </g>`, H, `The Squelch pattern as a ring of 16 steps at ${Math.round(s.bpm)} bpm`);
  },
});

/* ---------- 07 ladder ---------- */
demo("ladder", {
  tour: "model",
  controls: [
    {id:"fc", label:"Cutoff", min:60, max:3000, step:1, value:600, fmt:fmtHz, log:true},
    {id:"q", label:"Res", min:0, max:24, step:.1, value:20, fmt:v=>(+v).toFixed(1)+" dB"},
  ],
  params: s => ({"osc.wave":"saw", "filter.model":"ladder", "filter.cutoff":s.fc, "filter.res":s.q, "filter.env":0, "amp.drive":.1}),
  listen: note(1.4),
  draw: s => {
    const x0=10, x1=300, y0=20, dbY = db => y0 + (24-Math.max(-60,Math.min(24,db)))*2;   // +24..−60 dB
    const curve = fn => { const pts=[]; for (let i=0;i<=200;i++){ const f = 30*Math.pow(16000/30, i/200); pts.push([logX(f,x0,x1), dbY(fn(f))]); } return pts; };
    const face = `<g transform="translate(312 52) scale(.42)">${faceInner({fc:s.fc, q:s.q, model:"ladder"})}</g>`;
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${f1(dbY(-60)-y0)}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <line x1="${x0}" y1="${f1(dbY(0))}" x2="${x1}" y2="${f1(dbY(0))}" stroke="${C.ink}" stroke-opacity=".3" stroke-width="2" stroke-dasharray="4 4"/>
      ${path(curve(f=>lpDb(f,s.fc,s.q)), C.ink, 3, 'stroke-opacity=".45" stroke-dasharray="6 5"')}
      ${path(curve(f=>ladderDb(f,s.fc,s.q)), C.violet, 5)}
      <line x1="${f1(logX(s.fc,x0,x1))}" y1="${y0}" x2="${f1(logX(s.fc,x0,x1))}" y2="${f1(dbY(-60))}" stroke="${C.pink}" stroke-width="3"/>
      ${freqAxis(f1(dbY(-60)), x0, x1)}<text x="${x0}" y="14" class="ax">LADDER (SOLID) · 2-POLE (DASHED)</text>${face}`,
      H, `Ladder and 2-pole responses at ${fmtHz(s.fc)} with ${(+s.q).toFixed(1)} dB resonance`);
  },
});

/* ---------- 08 ADSR ---------- */
const HOLD = 1;   // the demo note is held for one second
function adsrAt(t, s){
  const A = s.a, tauD = s.d/3, tauR = s.r/3;
  const held = u => u < A ? u/A : s.s + (1-s.s)*Math.exp(-(u-A)/tauD);
  return t <= HOLD ? held(t) : held(HOLD)*Math.exp(-(t-HOLD)/tauR);
}
demo("adsr", {
  tour: "attack",
  controls: [
    {id:"a", label:"Attack", min:.001, max:2, value:.003, log:true, fmt:v=>v<.1?(v*1000).toFixed(0)+" ms":v.toFixed(2)+" s"},
    {id:"d", label:"Decay", min:.01, max:2, value:.3, log:true, fmt:v=>v<.1?(v*1000).toFixed(0)+" ms":v.toFixed(2)+" s"},
    {id:"s", label:"Sustain", min:0, max:1, step:.01, value:1},
    {id:"r", label:"Release", min:.005, max:3, value:.036, log:true, fmt:v=>v<.1?(v*1000).toFixed(0)+" ms":v.toFixed(2)+" s"},
  ],
  params: s => ({"osc.wave":"saw", "filter.cutoff":900, "filter.res":8, "filter.env":.2, "amp.drive":.1,
                 "amp.attack":s.a, "amp.decay":s.d, "amp.sustain":s.s, "amp.release":s.r}),
  listen: async s => { await engine.noteOn(45); clearTimeout(noteT); noteT = setTimeout(()=>engine.noteOff(45), HOLD*1000); return HOLD + Math.min(3, s.r) + .3; },
  draw: s => {
    const T = 2.5, x0=10, x1=410, y0=24, y1=180, xs = t => x0+(x1-x0)*t/T, ys = v => y1-(y1-y0)*v;
    const pts=[]; for (let i=0;i<=300;i++){ const t=i/300*T; pts.push([xs(t), ys(adsrAt(t,s))]); }
    const fill = `M${x0} ${y1}` + pts.map(p=>"L"+f1(p[0])+" "+f1(p[1])).join("") + `L${x1} ${y1}Z`;
    const mark = (t, lab) => `<line x1="${f1(xs(t))}" y1="${y0}" x2="${f1(xs(t))}" y2="${y1}" stroke="${C.pink}" stroke-width="3"/><text x="${f1(xs(t)+5)}" y="${y0+12}" class="ax">${lab}</text>`;
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <path d="${fill}" fill="${C.yellow}" fill-opacity=".55"/>${path(pts, C.violet, 5)}
      <line x1="${x0}" y1="${f1(ys(s.s))}" x2="${x1}" y2="${f1(ys(s.s))}" stroke="${C.ink}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="4 4"/>
      ${mark(0,"KEY DOWN")}${mark(HOLD,"KEY UP")}
      <text x="${x0}" y="16" class="ax">AMP LEVEL · ONE NOTE HELD 1 S</text>
      <text x="${x0}" y="198" class="ax">0 s</text><text x="${x1}" y="198" text-anchor="end" class="ax">${T} s</text>`,
      H, `Amp envelope: attack ${s.a.toFixed(3)} s, decay ${s.d.toFixed(2)} s, sustain ${(+s.s).toFixed(2)}, release ${s.r.toFixed(2)} s`);
  },
});

/* ---------- 09 voices ---------- */
const CHORD = [45, 48, 52], NOTE = ["A","A#","B","C","C#","D","D#","E","F","F#","G","G#"];
const nn = m => NOTE[(m-33)%12] + (Math.floor((m-21)/12));
let chordT = [];
demo("voices", {
  tour: "poly",
  controls: [{id:"mode", label:"Voices", choices:["mono","poly"], value:"poly"}],
  params: s => ({"osc.wave":"saw", "voice.mode":s.mode, "filter.cutoff":700, "filter.res":10, "filter.env":.3, "amp.drive":.15, "amp.release":.3}),
  listen: async () => {
    chordT.forEach(clearTimeout);
    await engine.noteOn(CHORD[0]);
    chordT = [setTimeout(()=>engine.noteOn(CHORD[1]), 200), setTimeout(()=>engine.noteOn(CHORD[2]), 400),
              setTimeout(()=>CHORD.forEach(m=>engine.noteOff(m)), 1600)];
    return 2.1;
  },
  draw: s => {
    const poly = s.mode==="poly", x0=10, w=400/16;
    let slots = "";
    for (let i=0;i<16;i++){
      const used = poly ? (i>=1 && i<=3) : i===0, x = x0+i*w;
      const lab = i===0 ? (poly ? "SEQ" : nn(CHORD[2])) : (used ? nn(CHORD[i-1]) : "");
      slots += `<rect x="${f1(x+2)}" y="120" width="${f1(w-4)}" height="56" fill="${used ? C.yellow : i===0 ? C.sky : C.paper}" stroke="${C.ink}" stroke-width="3"/>
        <text x="${f1(x+w/2)}" y="153" text-anchor="middle" class="ax" style="font-size:${i===0&&poly?8:10}px">${lab}</text>`;
    }
    const keys = CHORD.map((m,i)=>`<rect x="${70+i*100}" y="26" width="80" height="44" fill="${C.pink}" stroke="${C.ink}" stroke-width="3"/><text x="${110+i*100}" y="54" text-anchor="middle" class="ax" style="font-size:14px">${nn(m)}</text>`).join("");
    const wires = poly ? CHORD.map((m,i)=>`<path d="M${110+i*100} 70C${110+i*100} 100 ${f1(x0+(i+1.5)*w)} 96 ${f1(x0+(i+1.5)*w)} 118" fill="none" stroke="${C.ink}" stroke-width="3"/>`).join("")
                       : CHORD.map((m,i)=>`<path d="M${110+i*100} 70C${110+i*100} 100 ${f1(x0+.5*w)} 96 ${f1(x0+.5*w)} 118" fill="none" stroke="${C.ink}" stroke-width="3" ${i<2?'stroke-dasharray="4 5" stroke-opacity=".4"':""}/>`).join("");
    return svg(`<text x="${x0}" y="16" class="ax">THREE KEYS HELD</text>${keys}${wires}${slots}
      <text x="${x0}" y="198" class="ax">${poly ? "POLY: ONE VOICE PER KEY (VOICE 1 STAYS WITH THE SEQUENCER)" : "MONO: ONE VOICE, THE LAST KEY WINS"}</text>`,
      H, poly ? "Poly: each of three keys gets its own voice" : "Mono: three keys share one voice, the last one sounds");
  },
});

/* ---------- phase 3: the Osc B engines (core/engines.cpp) ---------- */
// Osc B alone through an open filter, so the engine is what you hear.
const soloB = (extra) => ({"osc.level":0, "oscb.level":.9, "filter.cutoff":7000, "filter.res":0, "filter.env":0, "amp.drive":0, ...extra});
const frac = x => x - Math.floor(x);
// Single cycles of the four tables, before band-limiting (t = frame position 0..1).
const VOWELS = [[730,1090],[530,1840],[270,2290],[570,840],[300,870]];
function vowelAt(p){ const a = Math.min(3, Math.floor(p)), t = p-a; return [VOWELS[a][0]+(VOWELS[a+1][0]-VOWELS[a][0])*t, VOWELS[a][1]+(VOWELS[a+1][1]-VOWELS[a][1])*t]; }
function formantGain(n, f0, f1, f2){ const f=n*f0, d1=(f-f1)/(.35*f1+60), d2=(f-f2)/(.18*f2+80); return (Math.exp(-d1*d1)+.7*Math.exp(-d2*d2)+.04)/Math.sqrt(n); }
function tableCycle(table, t, N=256){
  const out = new Float64Array(N);
  if (table==="vowel"){ const [f1v,f2v] = vowelAt(t*4); for (let n=1;n<=60;n++){ const a=formantGain(n,110,f1v,f2v); for (let i=0;i<N;i++) out[i]+=a*Math.sin(2*Math.PI*n*i/N); } }
  else for (let i=0;i<N;i++){
    const x=i/N;
    if (table==="acid"){ const saw=1-2*x; out[i] = t<.5 ? saw+((x<.5?1:-1)-saw)*2*t : (x < .5-(t-.5)*.8 ? 1 : -1); }
    else if (table==="fold") out[i] = Math.sin(Math.PI/2*Math.sin(2*Math.PI*x)*(1+7*t));
    else { const s=x*(1+6*t); out[i] = 1-2*frac(s); }
  }
  return out;
}
// Keep harmonics 1..maxH (a DFT, as the core's FFT mipmaps do), then scale to peak 1.
function bandlimit(x, maxH){
  const N=x.length, y=new Float64Array(N);
  for (let n=1;n<=maxH;n++){ let re=0, im=0; for (let i=0;i<N;i++){ re+=x[i]*Math.cos(2*Math.PI*n*i/N); im+=x[i]*Math.sin(2*Math.PI*n*i/N); }
    for (let i=0;i<N;i++) y[i]+=2/N*(re*Math.cos(2*Math.PI*n*i/N)+im*Math.sin(2*Math.PI*n*i/N)); }
  let pk=1e-9; for (const v of y) pk=Math.max(pk,Math.abs(v)); return y.map(v=>v/pk);
}
const MIX = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t);
const cyclePts = (y, x0, x1, yc, amp) => [...y, y[0]].map((v,i)=>[x0+(x1-x0)*i/y.length, yc-v*amp]);
const levelFor = hz => { let L=0; while (L<9 && (512>>L)*hz >= 24000) L++; return L; };

/* ---------- 10 wavetable ---------- */
demo("wavetable", {
  tour: "wavetable",
  controls: [{id:"table", label:"Table", choices:["acid","vowel","fold","sync"], value:"acid"},
             {id:"m", label:"Morph", min:0, max:1, step:.01, value:.3}],
  params: s => soloB({"oscb.engine":"wavetable", "oscb.table":s.table, "oscb.morph":s.m, "oscb.shape":0}),
  listen: note(1.4),
  draw: s => {
    const F=8, frames=[]; for (let f=0;f<F;f++) frames.push(tableCycle(s.table, f/(F-1), 128));
    let stack="";
    for (let f=F-1; f>=0; f--){ const dx=f*12, dy=-f*13; stack += path(cyclePts(frames[f], 12+dx, 128+dx, 170+dy, 24), C.ink, 2, 'stroke-opacity=".35"'); }
    const pos=s.m*(F-1), f0=Math.floor(Math.min(pos,F-2)), cur=MIX(frames[f0], frames[f0+1], pos-f0);
    stack += path(cyclePts(cur, 12+pos*12, 128+pos*12, 170-pos*13, 24), C.violet, 4);
    const full=tableCycle(s.table, s.m, 256);
    const mip = [["A1",55],["A5",880],["A7",3520]].map(([lab,hz],k)=>{
      const maxH = 512>>levelFor(hz), x0 = 236, y = 46+k*62;
      return `<rect x="${x0}" y="${y-20}" width="174" height="40" fill="${C.paper}" stroke="${C.ink}" stroke-width="2"/>${path(cyclePts(bandlimit(full, Math.min(maxH,64)), x0+5, x0+169, y, 15), C.ink, 2.5)}
        <text x="${x0}" y="${y+32}" class="ax">${lab} · ${maxH} HARMONICS</text>`; }).join("");
    return svg(`<text x="10" y="16" class="ax">8 FRAMES, MORPH BETWEEN</text>${stack}<text x="236" y="14" class="ax">MIPMAPS</text>${mip}`,
      H, `Wavetable ${s.table}: eight frames, morph at ${(+s.m).toFixed(2)}, and the band-limited copies for three notes`);
  },
});

/* ---------- 11 harmonic ---------- */
const partials = (bright, stretch, f0=110, max=48) => {
  const tilt=-18+18*bright, B=.004*stretch*stretch, out=[];
  for (let n=1;n<=max;n++){ const r=n*Math.sqrt(1+B*n*n); if (r*f0 >= 21600) break; out.push({n, r, a:Math.pow(n, tilt/6.0206)}); }
  return out;
};
demo("harmonic", {
  tour: "harmonic",
  controls: [{id:"b", label:"Bright", min:0, max:1, step:.01, value:.6}, {id:"st", label:"Stretch", min:0, max:1, step:.01, value:0}],
  params: s => soloB({"oscb.engine":"harmonic", "oscb.morph":s.b, "oscb.shape":s.st}),
  listen: note(1.4),
  draw: s => {
    const ps = partials(s.b, s.st, 110), x0=14, x1=406, R=16, xs = r => x0+(x1-x0)*(r-.5)/R;
    let grid="", bars="";
    for (let n=1;n<=R;n++) grid += `<line x1="${f1(xs(n))}" y1="24" x2="${f1(xs(n))}" y2="112" stroke="${C.ink}" stroke-opacity=".25" stroke-dasharray="3 4"/>`;
    for (const p of ps) if (p.r < R+.5) bars += `<rect x="${f1(xs(p.r)-5)}" y="${f1(112-86*p.a)}" width="10" height="${f1(86*p.a)}" fill="${p.n===1?C.pink:C.violet}" stroke="${C.ink}" stroke-width="2"/>`;
    const N=300, y=new Float64Array(N); let pk=1e-9;
    for (let i=0;i<N;i++){ for (const p of ps) y[i]+=p.a*Math.sin(2*Math.PI*p.r*2*i/N); pk=Math.max(pk,Math.abs(y[i])); }
    const pts=[...y].map((v,i)=>[x0+(x1-x0)*i/(N-1), 170-v/pk*34]);
    return svg(`<rect x="10" y="20" width="400" height="96" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${grid}${bars}
      <text x="10" y="14" class="ax">PARTIALS 1–16 · DASHES: WHOLE MULTIPLES</text>
      <rect x="10" y="132" width="400" height="76" fill="${C.ink}"/>${path(pts, C.yellow, 3)}<text x="16" y="146" class="ax" style="fill:${C.paper}">THE SUM, TWO CYCLES</text>`,
      H, `Harmonic: ${ps.length} partials, bright ${(+s.b).toFixed(2)}, stretch ${(+s.st).toFixed(2)}`);
  },
});

/* ---------- 12 granular ---------- */
demo("granular", {
  tour: "granular",
  controls: [{id:"p", label:"Position", min:0, max:1, step:.01, value:.2}, {id:"g", label:"Grain", min:0, max:1, step:.01, value:.3}],
  params: s => soloB({"oscb.engine":"granular", "oscb.morph":s.p, "oscb.shape":s.g}),
  listen: note(1.8),
  draw: s => {
    const x0=10, x1=410, xs = sec => x0+(x1-x0)*sec/2, len = .025+.2*s.g, at = s.p*.97*2;
    let src="";
    for (let i=0;i<5;i++) src += `<rect x="${f1(xs(i*.4))}" y="26" width="${f1(xs(.4)-x0)}" height="60" fill="${[C.yellow,C.sky,C.pink,C.orange,C.green][i]}" stroke="${C.ink}" stroke-width="2"/><text x="${f1(xs(i*.4+.2))}" y="64" text-anchor="middle" class="big">${"aeiou"[i]}</text>`;
    let grains=""; const r = rng(7);
    for (let k=0;k<7;k++){ const c = at + (r()-.5)*.06 + len/2, w = xs(len)-x0, cx = xs(c), y = 150 - (k%3)*14;
      const pts=[]; for (let i=0;i<=30;i++){ const u=i/30; pts.push([cx-w/2+w*u, y - 30*Math.sin(Math.PI*u)**2]); }
      grains += path(pts, C.violet, 3); }
    return svg(`<text x="10" y="16" class="ax">THE SOURCE: 2 S OF A, E, I, O, U AT 110 HZ</text>${src}
      <line x1="${f1(xs(at))}" y1="20" x2="${f1(xs(at))}" y2="160" stroke="${C.pink}" stroke-width="3"/>${grains}
      <text x="10" y="186" class="ax">GRAINS: ${Math.round(len*1000)} MS EACH · 35 PER SECOND · ~${Math.max(1,Math.round(35*len))} AT ONCE</text>
      <text x="10" y="204" class="ax">EACH GRAIN IS READ FASTER OR SLOWER TO LAND ON YOUR NOTE</text>`,
      H, `Granular: grains of ${Math.round(len*1000)} ms from ${(at).toFixed(2)} s into the source`);
  },
});

/* ---------- 13 modal ---------- */
const MEMBRANE = [1,1.594,2.136,2.296,2.653,2.918,3.156,3.501,3.6,3.652,4.06,4.154,4.601,4.832,4.903,5.131];
const modeRatio = (i, m) => { const st=i+1, b=i===0?4.73:(i+1.5)*Math.PI, bar=(b/4.73)**2, mem=MEMBRANE[i];
  return m<.5 ? Math.exp(Math.log(st)+(Math.log(bar)-Math.log(st))*m*2) : Math.exp(Math.log(bar)+(Math.log(mem)-Math.log(bar))*(m-.5)*2); };
const MODAL_STEPS = [0,7,12,7,3,7,10,7,0,7,12,15,12,10,7,3].map((n,i)=>({n, g:1, a:i%4===0?1:0, s:0}));
demo("modal", {
  tour: "modal",
  controls: [{id:"m", label:"Material", min:0, max:1, step:.01, value:.5}, {id:"d", label:"Decay", min:0, max:1, step:.01, value:.5}],
  params: s => soloB({"oscb.engine":"modal", "oscb.morph":s.m, "oscb.shape":s.d, "seq.tempo":112, "amp.release":.6}),
  listen: loopFor(MODAL_STEPS, 112, 1),
  draw: s => {
    const x0=10, x1=250, R=8, xs = r => x0+(x1-x0)*(r-.6)/(R-.6), t60 = .12*30**s.d;
    let bars="";
    for (let i=0;i<16;i++){ const r=modeRatio(i,s.m); if (r>R) break; const g=(i+1)**-.7*Math.abs(Math.sin(Math.PI*(i+1)*.3));
      bars += `<rect x="${f1(xs(r)-4)}" y="${f1(150-110*g)}" width="8" height="${f1(110*g)}" fill="${i===0?C.pink:C.violet}" stroke="${C.ink}" stroke-width="2"/>`; }
    const T = 4, ex0=270, ex1=410, ts = t => ex0+(ex1-ex0)*t/T;
    let curves="";
    [0,2,4].forEach((i,k)=>{ const r=modeRatio(i,s.m), tt=t60/(1+.45*(r-1)), pts=[]; for (let j=0;j<=60;j++){ const t=j/60*T; pts.push([ts(t), 150-110*Math.exp(-6.9*t/tt)]); }
      curves += path(pts, [C.pink,C.violet,C.sky][k], 3); });
    const mat = s.m<.25 ? "STRING" : s.m<.75 ? "BAR" : "MEMBRANE";
    return svg(`<rect x="10" y="30" width="240" height="122" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${bars}
      <text x="10" y="18" class="ax">MODES (×F0) · ${mat}</text>
      <rect x="270" y="30" width="140" height="122" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${curves}
      <text x="270" y="18" class="ax">RING-OUT, 0–4 S</text>
      <text x="10" y="176" class="ax">FUNDAMENTAL RINGS ${t60.toFixed(2)} S (TO −60 DB)</text>
      <text x="10" y="196" class="ax">HIGH MODES DIE SOONER · ACCENTS STRIKE HARDER</text>`,
      H, `Modal: ${mat.toLowerCase()} modes, the fundamental rings ${t60.toFixed(2)} seconds`);
  },
});

/* ---------- 14 sample: pitch detection and cycles (buildSound in core/engines.cpp) ---------- */
// The demo sound: a plucked tone, as the native tests use, made here and loaded into the core.
const SR44 = 44100;
function pluck(hz, secs=1.2){
  const n = Math.round(secs*SR44), x = new Float32Array(n);
  for (let i=0;i<n;i++){ const t=i/SR44; let v=0; for (let h=1;h<=5;h++) v+=Math.sin(2*Math.PI*hz*h*t)/h; x[i] = .5*v*Math.min(1,t/.005)*Math.exp(-t*1.4); }
  return x;
}
// YIN's cumulative-mean-normalised difference, d'(tau), over one window after the attack.
function yin(x, at, W=1024, maxLag=1200){
  const d = new Float64Array(maxLag+1); d[0]=1; let run=0;
  for (let tau=1; tau<=maxLag; tau++){ let s=0; for (let i=0;i<W;i++){ const v=x[at+i]-x[at+i+tau]; s+=v*v; } run+=s; d[tau] = run>0 ? s*tau/run : 1; }
  let found = 0;
  for (let tau=Math.floor(SR44/1000); tau<maxLag; tau++) if (d[tau] < .15){ while (tau+1<maxLag && d[tau+1]<d[tau]) tau++; found = tau; break; }
  return {d, found};
}
const PLUCKS = {G1:49, G2:98, D3:146.83, A3:220};
let pluckLoaded = "";
demo("sample", {
  tour: "sample",
  controls: [{id:"tone", label:"Sound", choices:Object.keys(PLUCKS), value:"G2"},
             {id:"lp", label:"Loop", min:0, max:1, step:.01, value:0}],
  params: s => soloB({"oscb.engine":"sample", "oscb.source":"file", "oscb.morph":0, "oscb.shape":s.lp, "filter.cutoff":9000}),
  listen: async s => {
    // The same path as Play: the page hands the core a sound; the core analyses it.
    if (pluckLoaded !== s.tone){ engine.loadSound?.(pluck(PLUCKS[s.tone])); pluckLoaded = s.tone; }
    return note(1.4)();
  },
  draw: s => {
    if (playingDemo && pluckLoaded !== s.tone && playingDemo.st === s){ engine.loadSound?.(pluck(PLUCKS[s.tone])); pluckLoaded = s.tone; }
    const x = pluck(PLUCKS[s.tone]), at = Math.round(.06*SR44), {d, found} = yin(x, at);
    // top: the sound, with the eight cut cycles and the loop window
    const x0=10, x1=410, n=x.length, xs = i => x0+(x1-x0)*i/n;
    const cols=200, wave=[]; for (let c=0;c<cols;c++){ let lo=0, hi=0; for (let i=Math.floor(c*n/cols); i<Math.floor((c+1)*n/cols); i++){ lo=Math.min(lo,x[i]); hi=Math.max(hi,x[i]); }
      wave.push(`<rect x="${f1(x0+(x1-x0)*c/cols)}" y="${f1(52-hi*40)}" width="2" height="${f1(Math.max(1,(hi-lo)*40))}" fill="${C.ink}"/>`); }
    const period = found ? found : SR44/130.81, onset = 0;
    const span = n-onset-period-2, cuts = [...Array(8)].map((_,f)=>onset+span*f/7);
    const marks = cuts.map(c=>`<rect x="${f1(xs(c))}" y="10" width="${f1(Math.max(2, xs(c+period)-xs(c)))}" height="84" fill="${C.pink}" opacity=".55"/>`).join("");
    const L = s.lp > .001 ? Math.min(n-1, Math.floor(SR44*2*Math.pow(.005, s.lp))) : 0;
    const loop = L ? `<rect x="${x0}" y="96" width="${f1(xs(L)-x0)}" height="6" fill="${C.violet}"/><text x="${f1(Math.min(xs(L)+6, 330))}" y="104" class="ax">LOOP ${L/SR44 < .1 ? Math.round(L/SR44*1000)+" MS" : (L/SR44).toFixed(2)+" S"}</text>` : `<text x="${x0}" y="106" class="ax">ONE-SHOT: PLAYS TO THE END</text>`;
    // bottom left: d'(tau)
    const bx0=10, bx1=250, by0=134, by1=210, lagMax=Math.min(1200, Math.max(500, Math.round((found||400)*2.4))), bxs = t => bx0+(bx1-bx0)*t/lagMax, bys = v => by1-(by1-by0)*Math.min(1.6,v)/1.6;
    const curve = [...Array(121)].map((_,k)=>{ const t=Math.round(k*lagMax/120); return [bxs(t), bys(d[Math.max(1,t)])]; });
    const hz = found ? SR44/found : 0;
    // bottom right: one cut cycle
    const cx0=270, cx1=410, cy=172, cyc=[]; const c0 = cuts[3];
    for (let i=0;i<=64;i++){ const p=c0+period*i/64, i0=Math.floor(p); cyc.push([cx0+(cx1-cx0)*i/64, cy - (x[i0]+(x[i0+1]-x[i0])*(p-i0))*32]); }
    return svg(`<rect x="10" y="10" width="400" height="84" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${marks}${wave.join("")}${loop}
      <rect x="${bx0}" y="${by0}" width="${bx1-bx0}" height="${by1-by0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="2"/>
      <line x1="${bx0}" y1="${f1(bys(.15))}" x2="${bx1}" y2="${f1(bys(.15))}" stroke="${C.ink}" stroke-dasharray="4 4"/>
      ${path(curve, C.violet, 2.5)}${found ? `<line x1="${f1(bxs(found))}" y1="${by0}" x2="${f1(bxs(found))}" y2="${by1}" stroke="${C.pink}" stroke-width="3"/>` : ""}
      <text x="${bx0}" y="${by0-6}" class="ax">${found ? `LAG ${found} → ${hz.toFixed(1)} HZ` : "NO DIP: NO PITCH"}</text>
      <rect x="${cx0}" y="${by0}" width="${cx1-cx0}" height="${by1-by0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="2"/>${path(cyc, C.ink, 2.5)}
      <text x="${cx0}" y="${by0-6}" class="ax">ONE CUT CYCLE</text>`,
      H, `Sample: a ${s.tone} pluck, its pitch found at ${hz.toFixed(1)} Hz, eight cycles cut from it`);
  },
});

/* ---------- phase 4: filters (core/filters.cpp) ---------- */
const respBox = (x0, x1, y0, y1, curves, fc, label) => {
  const dbY = db => y0 + (24-Math.max(-48,Math.min(24,db)))*(y1-y0)/72;
  const curve = fn => { const pts=[]; for (let i=0;i<=220;i++){ const f = 30*Math.pow(16000/30, i/220); pts.push([logX(f,x0,x1), dbY(fn(f))]); } return pts; };
  return `<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
    <line x1="${x0}" y1="${f1(dbY(0))}" x2="${x1}" y2="${f1(dbY(0))}" stroke="${C.ink}" stroke-opacity=".3" stroke-width="2" stroke-dasharray="4 4"/>
    ${curves.map(([fn,col,w,extra])=>path(curve(fn), col, w, extra||"")).join("")}
    ${fc ? `<line x1="${f1(logX(fc,x0,x1))}" y1="${y0}" x2="${f1(logX(fc,x0,x1))}" y2="${y1}" stroke="${C.pink}" stroke-width="3"/>` : ""}
    ${freqAxis(y1, x0, x1)}<text x="${x0}" y="${y0-6}" class="ax">${label}</text>`;
};
const SVF_OUT = ["lp","hp","bp","notch"];
demo("svf", {
  tour: "svf",
  controls: [{id:"out", label:"Output", choices:SVF_OUT, value:"bp"},
             {id:"q", label:"Res", min:0, max:24, step:.1, value:12, fmt:v=>(+v).toFixed(1)+" dB"}],
  params: s => ({"filter.model":s.out, "filter.res":s.q, "filter.cutoff":500, "filter.env":.7, "filter.decay":.4, "amp.drive":.15}),
  listen: s => loopFor(squelch.pattern, 128, 1)(),
  draw: s => {
    const fc = 1000;
    const curves = SVF_OUT.map(o => [f=>filterDb(f, fc, s.q, o), o===s.out ? C.violet : C.ink, o===s.out ? 5 : 2, o===s.out ? "" : 'stroke-opacity=".3"']);
    const face = `<g transform="translate(318 62) scale(.4)">${faceInner({fc:900, q:s.q, model:s.out})}</g>`;
    return svg(respBox(10, 300, 24, 190, curves, fc, `${s.out.toUpperCase()} (BOLD) · THE OTHER THREE OUTPUTS (FAINT)`) + face,
      H, `State-variable ${s.out} at 1 kHz with ${(+s.q).toFixed(1)} dB resonance`);
  },
});
const VOWEL = "aeiou";
demo("combformant", {
  tour: "comb",
  controls: [{id:"t", label:"Type", choices:["comb","formant"], value:"comb"},
             {id:"fc", label:"Cutoff", min:60, max:3000, step:1, value:220, fmt:fmtHz, log:true}],
  params: s => ({"filter.model":s.t, "filter.cutoff":s.fc, "filter.res":s.t==="comb" ? 21 : 14, "filter.env":s.t==="comb" ? .15 : .5, "filter.decay":.5, "amp.drive":.1}),
  listen: s => loopFor(squelch.pattern, 120, 1)(),
  draw: s => {
    const res = s.t==="comb" ? 21 : 14;
    let extra = "";
    if (s.t==="formant"){
      const p = formantPos(s.fc), a = Math.min(4, Math.round(p));
      extra = `<text x="360" y="120" text-anchor="middle" class="big" style="font-size:72px">${VOWEL[a]}</text><text x="360" y="150" text-anchor="middle" class="ax">VOWEL ${p.toFixed(1)} / 4</text>`;
    } else {
      extra = `<text x="360" y="104" text-anchor="middle" class="big" style="font-size:30px">${fmtHz(s.fc)}</text><text x="360" y="128" text-anchor="middle" class="ax">RINGS AT THE CUTOFF</text><text x="360" y="146" text-anchor="middle" class="ax">AND ITS MULTIPLES</text>`;
    }
    return svg(respBox(10, 300, 24, 190, [[f=>filterDb(f, s.fc, res, s.t), C.violet, 3.5]], s.t==="comb" ? s.fc : 0, s.t==="comb" ? "COMB: TEETH AT EVERY MULTIPLE" : "FORMANT: THREE BANDS OF A VOWEL") + extra,
      H, s.t==="comb" ? `Comb filter tuned to ${fmtHz(s.fc)}` : `Formant filter on the vowel ${VOWEL[Math.min(4, Math.round(formantPos(s.fc)))]}`);
  },
});
demo("routing", {
  tour: "oversample",
  controls: [{id:"r", label:"Routing", choices:["series","parallel","morph"], value:"series"},
             {id:"os", label:"Oversample", choices:["1x","4x"], value:"1x"}],
  params: s => ({"filter.model":"lp", "filter.cutoff":2400, "filter.res":6, "filter.env":.2,
    "filter2.type":"bp", "filter2.cutoff":900, "filter2.res":10, "filter2.routing":s.r, "filter2.morph":.5,
    "filter.oversample":s.os, "amp.drive":1, "osc.wave":"saw"}),
  listen: async s => { await engine.noteOn(88); clearTimeout(noteT); noteT = setTimeout(()=>engine.noteOff(88), 1400); return 2; },
  draw: s => {
    const f2 = {model:"bp", fc:900, res:10, routing:s.r, morph:.5};
    const top = respBox(10, 410, 22, 84, [
      [f=>filterDb(f, 2400, 6, "lp"), C.ink, 2, 'stroke-opacity=".35" stroke-dasharray="5 4"'],
      [f=>filterDb(f, 900, 10, "bp"), C.ink, 2, 'stroke-opacity=".35" stroke-dasharray="2 4"'],
      [f=>chainDb(f, 2400, 6, "lp", f2), C.violet, 4]], 0, `LP 2.4 KHZ + BP 900 HZ, ${s.r.toUpperCase()} (SOLID)`);
    // A hard-driven E6 (1318.5 Hz): harmonics (ink) and what folds back above 24 kHz (red).
    const f0 = 1318.5, fs = 48000, x0 = 10, x1 = 410, yb = 206, xs = f => x0 + (x1-x0)*f/24000;
    const factor = s.os==="4x" ? 4 : 1;
    let lines = "";
    for (let k = 1; k <= 140; k += 2){
      const f = k*f0, a = 1/k;
      if (f < fs/2){ lines += `<line x1="${f1(xs(f))}" y1="${yb}" x2="${f1(xs(f))}" y2="${f1(yb - 66*Math.pow(a,.5))}" stroke="${C.ink}" stroke-width="3"/>`; continue; }
      // Above Nyquist: at 1x it folds straight back; at 4x it is filtered away unless it is above 4x Nyquist too.
      let att = 1;
      if (factor > 1) att = f < fs*factor/2 ? .02 : .005;
      const m = ((f % fs) + fs) % fs, fa = m > fs/2 ? fs - m : m, h = 66*Math.pow(a*att,.5);
      if (h > 1) lines += `<line x1="${f1(xs(fa))}" y1="${yb}" x2="${f1(xs(fa))}" y2="${f1(yb-h)}" stroke="${C.red}" stroke-width="2.5"/>`;
    }
    return svg(`${top}<rect x="${x0}" y="128" width="${x1-x0}" height="${yb-128}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${lines}
      <text x="${x0}" y="122" class="ax">DRIVEN E6 AT ${s.os.toUpperCase()}: HARMONICS · <tspan style="fill:${C.red}">FOLDED BACK</tspan> · 0–24 KHZ</text>`,
      H, `Two filters in ${s.r}, and the spectrum of a driven note at ${s.os}`);
  },
});

/* ---------- phase 5: modulation (Engine::stepLfos, Voice::updateFilter) ---------- */
const LFO_SHAPES = ["sine","triangle","saw","square","random"];
const lfoAt = (sh, ph, seed) => sh==="triangle" ? (ph<.5 ? 4*ph-1 : 3-4*ph) : sh==="saw" ? 1-2*ph : sh==="square" ? (ph<.5?1:-1)
  : sh==="random" ? (rng(seed)()*2-1) : Math.sin(2*Math.PI*ph);
demo("lfo", {
  tour: "lfo",
  controls: [{id:"sh", label:"Shape", choices:LFO_SHAPES, value:"sine"},
             {id:"r", label:"Rate", min:.1, max:8, step:.01, value:1, log:true, fmt:v=>(+v).toFixed(2)+" Hz"},
             {id:"d", label:"Depth", min:0, max:1, step:.01, value:.5, fmt:v=>(+v).toFixed(2)}],
  params: s => ({"mod.shape":s.sh, "mod.rate":s.r, "mod.depth":s.d, "mod.dest":"cutoff", "filter.cutoff":600, "filter.res":14, "filter.env":.2}),
  listen: s => loopFor(squelch.pattern, 128, 2)(),
  draw: s => {
    // Two seconds of the LFO turning the cutoff (log axis, 50 Hz .. 16 kHz).
    const x0 = 10, x1 = 410, y0 = 14, y1 = 190, T = 2, base = 600;
    const yOf = f => y1 - (y1-y0)*Math.log(f/50)/Math.log(16000/50);
    const pts = [];
    for (let i = 0; i <= 400; i++){
      const t = i/400*T, cyc = t*s.r, ph = cyc - Math.floor(cyc);
      pts.push([x0 + (x1-x0)*i/400, yOf(Math.min(16000, base*2**(3*s.d*lfoAt(s.sh, ph, Math.floor(cyc)+7))))]);
    }
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <line x1="${x0}" y1="${f1(yOf(base))}" x2="${x1}" y2="${f1(yOf(base))}" stroke="${C.ink}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="5 4"/>
      ${path(pts, C.pink, 4)}<text x="${x0}" y="208" class="ax">CUTOFF OVER 2 S · DASHED: THE KNOB, 600 HZ</text>`,
      H, `A ${s.sh} LFO at ${(+s.r).toFixed(2)} Hz moving the cutoff`);
  },
});
demo("menv", {
  tour: "menv",
  controls: [{id:"a", label:"Attack", min:.001, max:1, value:.05, log:true, fmt:v=>v<.1?(v*1000).toFixed(0)+" ms":(+v).toFixed(2)+" s"},
             {id:"dc", label:"Decay", min:.02, max:2, value:.4, log:true, fmt:v=>v<.1?(v*1000).toFixed(0)+" ms":(+v).toFixed(2)+" s"},
             {id:"amt", label:"Amount", min:-1, max:1, step:.01, value:.8, fmt:v=>(+v).toFixed(2)}],
  params: s => ({"menv.attack":s.a, "menv.decay":s.dc, "menv.amount":s.amt, "menv.dest":"cutoff", "filter.cutoff":500, "filter.res":12, "filter.env":0, "voice.mode":"poly"}),
  listen: async () => {
    chordT.forEach(clearTimeout);
    await engine.noteOn(CHORD[0]);
    chordT = [setTimeout(()=>engine.noteOn(CHORD[1]), 300), setTimeout(()=>engine.noteOn(CHORD[2]), 600),
              setTimeout(()=>CHORD.forEach(m=>engine.noteOff(m)), 1800)];
    return 2.3;
  },
  draw: s => {
    // Three notes of a chord started 0.3 s apart: each voice's envelope from its own start.
    const x0 = 10, x1 = 410, y0 = 14, y1 = 180, T = 2;
    const env = t => t < 0 ? 0 : t < s.a ? t/s.a : Math.exp(-(t-s.a)*3/s.dc);
    const ym = y => (y0+y1)/2 - (y1-y0)/2*y;
    const cols = [C.pink, C.violet, C.orange];
    let lines = "";
    [0, .3, .6].forEach((t0, k) => {
      const pts = []; for (let i = 0; i <= 300; i++){ const t = i/300*T; pts.push([x0+(x1-x0)*i/300, ym(s.amt*env(t-t0))]); }
      lines += path(pts, cols[k], 4) + `<line x1="${f1(x0+(x1-x0)*t0/T)}" y1="${y1}" x2="${f1(x0+(x1-x0)*t0/T)}" y2="${y1+8}" stroke="${C.ink}" stroke-width="3"/>`;
    });
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>
      <line x1="${x0}" y1="${f1(ym(0))}" x2="${x1}" y2="${f1(ym(0))}" stroke="${C.ink}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="5 4"/>
      ${lines}<text x="${x0}" y="206" class="ax">3 NOTES, 0.3 S APART · TICKS: NOTE STARTS</text>`,
      H, `Mod envelopes of three notes, attack ${(+s.a).toFixed(3)} s, decay ${(+s.dc).toFixed(2)} s`);
  },
});

demo("macros", {
  tour: "macro",
  controls: [{id:"m", label:"Macro 1", min:0, max:1, step:.01, value:.3, fmt:v=>(+v).toFixed(2)}],
  params: s => ({"macro.1":s.m, "mx.1.src":"macro1", "mx.1.dest":"cutoff", "mx.1.amount":.8, "mx.2.src":"macro1", "mx.2.dest":"res", "mx.2.amount":-.6,
    "filter.cutoff":300, "filter.res":18, "filter.env":.2}),
  listen: s => loopFor(squelch.pattern, 128, 1)(),
  draw: s => {
    // Two routes from one knob: cutoff x 2^(3 * 0.8 * m), res + 12 * (-0.6) * m.
    const fc = 300*2**(3*.8*s.m), q = Math.max(0, 18 - 12*.6*s.m);
    const x0 = 10, x1 = 300, y0 = 24, y1 = 190, dbY = db => y0 + (24-Math.max(-48,Math.min(24,db)))*(y1-y0)/72;
    const pts = []; for (let i=0;i<=220;i++){ const f = 30*Math.pow(16000/30, i/220); pts.push([logX(f,x0,x1), dbY(filterDb(f, fc, q, "2-pole"))]); }
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${path(pts, C.violet, 4)}${freqAxis(y1, x0, x1)}
      <text x="${x0}" y="${y0-6}" class="ax">ONE KNOB, TWO ROUTES</text>
      <text x="318" y="70" class="ax">→ CUTOFF +0.8</text><text x="318" y="90" class="big" style="font-size:22px">${fmtHz(fc)}</text>
      <text x="318" y="130" class="ax">→ RES −0.6</text><text x="318" y="150" class="big" style="font-size:22px">${q.toFixed(1)} dB</text>`,
      H, `Macro 1 at ${(+s.m).toFixed(2)}: cutoff ${fmtHz(fc)}, resonance ${q.toFixed(1)} dB`);
  },
});

/* ---------- phase 6: the sequencer (Engine::startStep) ---------- */
demo("generative", {
  tour: "chance",
  controls: [{id:"sw", label:"Swing", min:0, max:.5, step:.01, value:.2, fmt:v=>(+v).toFixed(2)},
             {id:"p", label:"Chance", min:0, max:100, step:5, value:60, fmt:v=>v+" %"},
             {id:"r", label:"Ratchet", choices:["1","2","3","4"], value:"3"}],
  params: s => ({"seq.swing":s.sw, "filter.cutoff":500, "filter.res":14, "filter.env":.5}),
  listen: s => loopFor(squelch.pattern.map((st, i) => ({...st, p: i % 2 ? s.p : 100, r: i % 4 === 2 ? +s.r : 1})), 120, 2)(),
  draw: s => {
    // Two bars: odd steps get the chance (rolled here with the core's generator and seed), step 3, 7, 11, 15 ratchet.
    const x0 = 10, x1 = 410, bar = (x1-x0)/2, stepW = bar/16;
    let seed = 12345 >>> 0, out = "";
    const roll = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 8) % 100; };
    for (let b = 0; b < 2; b++){
      let t = x0 + b*bar;
      for (let i = 0; i < 16; i++){
        const len = stepW * (i % 2 === 0 ? 1 + +s.sw : 1 - +s.sw), st = squelch.pattern[i];
        let on = !!st.g;
        if (on && i % 2) on = roll() < +s.p;
        const y = 150 - (st.n||0)*3.6, r = i % 4 === 2 ? +s.r : 1;
        if (on) for (let k = 0; k < r; k++) out += `<rect x="${f1(t + k*len/r)}" y="${f1(y)}" width="${f1(Math.max(2, len/r*.6))}" height="12" fill="${i%2 ? C.pink : C.violet}" stroke="${C.ink}" stroke-width="1.5"/>`;
        else if (st.g) out += `<rect x="${f1(t)}" y="${f1(y)}" width="${f1(len*.6)}" height="12" fill="none" stroke="${C.ink}" stroke-opacity=".35" stroke-width="1.5" stroke-dasharray="3 2"/>`;
        out += `<line x1="${f1(t)}" y1="172" x2="${f1(t)}" y2="${i%4?178:184}" stroke="${C.ink}" stroke-width="2"/>`;
        t += len;
      }
    }
    return svg(`<rect x="${x0}" y="14" width="${x1-x0}" height="176" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${out}
      <line x1="${x0+bar}" y1="14" x2="${x0+bar}" y2="190" stroke="${C.ink}" stroke-width="3"/>
      <text x="${x0}" y="208" class="ax">TWO BARS · PINK: CHANCE · DASHED: ROLLED OUT</text>`,
      H, `Two bars of Squelch with swing ${(+s.sw).toFixed(2)}, chance ${s.p} % on odd steps, ratchet ${s.r}`);
  },
});

/* ---------- phase 7: effects (core/fx.cpp) ---------- */
demo("reverb", {
  tour: "reverb",
  controls: [{id:"sz", label:"Size", min:0, max:1, step:.01, value:.6, fmt:v=>(+v).toFixed(2)},
             {id:"dc", label:"Decay", min:0, max:1, step:.01, value:.5, fmt:v=>(.3*Math.pow(40,+v)).toFixed(1)+" s"}],
  params: s => ({"send.type":"reverb", "send.level":.6, "send.a":s.sz, "send.b":s.dc, "send.tone":.6, "amp.release":.05}),
  listen: note(.25),
  draw: s => {
    // The first reflections of the eight lines, then their echoes: a time line of arrivals and the RT60 slope.
    const ms = [31.3,37.1,41.9,43.7,47.3,53.9,59.3,67.1], size = .3+.7*s.sz, rt = .3*Math.pow(40, +s.dc), T = 1.2;
    const x0 = 10, x1 = 410, y0 = 14, y1 = 180, xs = t => x0 + (x1-x0)*t/T, ydb = db => y0 + (y1-y0)*Math.min(1, -db/60);
    let lines = "", r = rng(5);
    for (let k = 1; k <= 6; k++) ms.forEach((m, i) => {
      const t = k*m*size/1000 * (1 + (r()-.5)*.25*(k-1)); if (t > T) return;
      const db = -60*t/rt - 3*(k-1);
      lines += `<line x1="${f1(xs(t))}" y1="${y1}" x2="${f1(xs(t))}" y2="${f1(ydb(db))}" stroke="${i%2 ? C.pink : C.violet}" stroke-width="2"/>`;
    });
    const slope = `<line x1="${xs(0)}" y1="${y0}" x2="${f1(xs(Math.min(T, rt)))}" y2="${f1(ydb(-60*Math.min(T, rt)/rt))}" stroke="${C.ink}" stroke-width="3" stroke-dasharray="6 4"/>`;
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${lines}${slope}
      <text x="${x0}" y="200" class="ax">ARRIVALS OVER 1.2 S · DASHED: −60 DB AT RT60 = ${rt.toFixed(1)} S</text>`,
      H, `Reflections of the eight lines at size ${(+s.sz).toFixed(2)}, decay ${rt.toFixed(1)} s`);
  },
});

/* ---------- phase 8: the spectrum view (docs/js/play.js, fft) ---------- */
function fftMag(x){
  // In-place radix-2 FFT of a real block; returns |X[k]| for k < N/2, the same maths as the play page.
  const N = x.length, re = Float64Array.from(x), im = new Float64Array(N);
  for (let i = 1, j = 0; i < N; i++){ let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j){ [re[i], re[j]] = [re[j], re[i]]; } }
  for (let len = 2; len <= N; len <<= 1){
    const a = -2*Math.PI/len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < N; i += len){ let cr = 1, ci = 0;
      for (let k = 0; k < len/2; k++){
        const p = i+k, q = p+len/2, tr = re[q]*cr - im[q]*ci, ti = re[q]*ci + im[q]*cr;
        re[q] = re[p]-tr; im[q] = im[p]-ti; re[p] += tr; im[p] += ti;
        const n = cr*wr - ci*wi; ci = cr*wi + ci*wr; cr = n;
      } } }
  return Array.from({length:N/2}, (_, k) => Math.hypot(re[k], im[k]));
}
demo("spectrum", {
  tour: "spectrum",
  controls: [{id:"w", label:"Window", choices:["none","hann"], value:"hann"},
             {id:"n", label:"Size", choices:["256","1024","4096"], value:"4096"}],
  params: () => ({"filter.cutoff":16000, "filter.res":0, "filter.env":0, "oscb.level":0, "amp.release":.05}),
  listen: note(.9),
  draw: s => {
    // A band-limited saw at 110 Hz (note 45), cut into one block, windowed or not, then the FFT.
    const N = +s.n, sr = 48000, f0 = 110, x = new Float64Array(N);
    for (let i = 0; i < N; i++){
      let v = 0; for (let h = 1; h*f0 < 16000; h++) v += Math.sin(2*Math.PI*h*f0*i/sr)/h;
      x[i] = v * (s.w === "hann" ? .5 - .5*Math.cos(2*Math.PI*i/(N-1)) : 1);
    }
    const mag = fftMag(x), peak = Math.max(...mag), x0 = 10, x1 = 410, y0 = 14, y1 = 180;
    const ydb = m => y0 + (y1-y0)*Math.min(1, -20*Math.log10(Math.max(1e-9, m/peak))/90);
    const pts = []; for (let k = 1; k < N/2; k++){ const f = k*sr/N; if (f >= 30 && f <= 16000) pts.push([logX(f, x0, x1), ydb(mag[k])]); }
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${path(pts, C.pink, 2)}${freqAxis(y1, x0, x1)}
      <text x="${x0}" y="${y0-4+220-14}" class="ax">${N} POINTS · BIN ${(sr/N).toFixed(1)} HZ · ${s.w === "hann" ? "HANN WINDOW" : "NO WINDOW: LEAKAGE"} · 90 DB</text>`,
      H, `Spectrum of a 110 Hz saw, ${N}-point FFT, window ${s.w}`);
  },
});

/* ---------- phase 9: expression per note (MPE) ---------- */
demo("mpe", {
  tour: "mpe",
  controls: [{id:"md", label:"MIDI", choices:["normal","mpe"], value:"mpe"},
             {id:"b", label:"Bend", min:-12, max:12, step:1, value:7, fmt:v=>(v>0?"+":"")+v+" st"}],
  params: () => ({"voice.mode":"poly", "filter.cutoff":1400, "filter.res":4, "filter.env":0, "amp.attack":.02, "amp.release":.3}),
  listen: async s => {
    // A held A-major chord; after half a second the top note (E) bends, alone in MPE, with the others in normal mode.
    const notes = [45, 49, 52];
    for (const m of notes) await engine.noteOn(m);
    chordT.push(setTimeout(() => {
      for (const m of (s.md === "mpe" ? [52] : notes)) engine.expression?.(m, 0, s.md === "mpe" ? +s.b : Math.max(-2, Math.min(2, +s.b)));
    }, 500));
    chordT.push(setTimeout(() => notes.forEach(m => engine.noteOff(m)), 1800));
    return 2.3;
  },
  draw: s => {
    // Pitch of the three notes over two seconds; the bend starts at 0.5 s and glides over 0.3 s.
    const mpe = s.md === "mpe", amt = mpe ? +s.b : Math.max(-2, Math.min(2, +s.b));
    const x0 = 40, x1 = 410, y0 = 14, y1 = 180, T = 2;
    const lo = Math.min(45, mpe ? 52 + amt : 45 + amt) - 2, hi = Math.max(52, 52 + amt) + 2;
    const xs = t => x0 + (x1-x0)*t/T, ys = m => y1 - (y1-y0)*(m-lo)/(hi-lo);
    const cols = [C.violet, C.sky, C.pink];
    let lines = "";
    [45, 49, 52].forEach((m, i) => {
      const bends = mpe ? i === 2 : true, pts = [];
      for (let k = 0; k <= 80; k++){ const t = T*k/80, g = Math.min(1, Math.max(0, (t-.5)/.3)); pts.push([xs(t), ys(m + (bends ? amt*g : 0))]); }
      lines += path(pts, cols[i], 4) + `<text x="4" y="${f1(ys(m)+4)}" class="ax">${["A","C#","E"][i]}</text>`;
    });
    return svg(`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="${C.paper}" stroke="${C.ink}" stroke-width="3"/>${lines}
      <line x1="${xs(.5)}" y1="${y0}" x2="${xs(.5)}" y2="${y1}" stroke="${C.ink}" stroke-width="2" stroke-dasharray="4 3"/>
      <text x="${x0}" y="200" class="ax">${mpe ? "MPE: ONLY THE E BENDS, " + (amt>0?"+":"") + amt + " ST" : "NORMAL: ONE WHEEL BENDS ALL, ±2 ST (" + (amt>0?"+":"") + amt + ")"}</text>`,
      H, mpe ? `Three notes; only the top one bends by ${amt} semitones` : `Three notes all bending by ${amt} semitones`);
  },
});

/* ---------- frame loop: playing step + patchwork ---------- */
let last = performance.now(), beats = 0;
function frame(t){
  const dt = Math.min(.1,(t-last)/1000); last = t;
  beats += engine.playing ? dt*(engine.getParam("seq.tempo"))/60 : (reduceMotion ? 0 : dt*.18);
  for (const q of engine.poll()){
    if (playingDemo===seqDemo){ seqNow = q.i; seqDemo.draw(); }
    if (q.acc) flip(strip, 3); else if (q.i%4===0) flip(strip, 1);
  }
  if (!engine.playing && seqNow>=0){ seqNow = -1; seqDemo.draw(); }
  stepAnims(beats);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
addEventListener("keydown", e => { if (e.key==="Escape") stopAll(); });
