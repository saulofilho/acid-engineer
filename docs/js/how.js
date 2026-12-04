// /how/ — How it works. Each section has a small demo: a drawing made from the same
// formulas as core/engine.cpp, a control or two, and a Listen button played by the core.
import {C, f1, lpDb, ladderDb, faceInner, poster, LOCKUP, mount, stepAnims, flip, grain, skinFor, reduceMotion} from "./art.js";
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
    const face = `<g transform="translate(330 128) scale(.34)">${faceInner({fc:900,q:10,mood:s.d>.6?"drive":"idle"}).replace(/(class="skin"[^>]*?fill=")[^"]*/, "$1"+skinFor(s.d))}</g>`;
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
