// /play/ — the single ACID ENGINEER UI, talking to the engine interface.
// Phase 1: the C++ core in WASM (engine-wasm.js); add ?engine=standin for the phase 0 stand-in.
import {C, f1, mouthD, faceInner, makeTile, poster, LOCKUP, bind, mount, stepAnims, flip, grain, skinFor, paintSkin, faceHit, reduceMotion} from "./art.js";
import {StandInEngine} from "./engine.js";
import {WasmEngine} from "./engine-wasm.js";
import {PluginEngine} from "./engine-plugin.js";
import {startTour, savedStep, tourIndex} from "./tour.js";
import {decodeSound, toB64, fromB64, describe, drawWave, isAudio} from "./sound.js";

grain();
const $ = s => document.querySelector(s);
const STORE = "acid-engineer/state";
const table = (await (await fetch("../js/params.json")).json()).params;
const P = new Map(table.map(p=>[p.id,p]));
const wantStandIn = new URLSearchParams(location.search).get("engine") === "standin";
const inPlugin = PluginEngine.supported();
const engine = inPlugin ? new PluginEngine(table)
  : !wantStandIn && WasmEngine.supported() ? new WasmEngine(table) : new StandInEngine(table);
if (inPlugin) document.documentElement.classList.add("in-plugin");
// Parameters up to this PLAN phase are played by the engine; later ones stay greyed out.
const LIVE = engine instanceof StandInEngine ? 0 : 9;
document.getElementById("engineName").textContent = engine.name;
const state = {v: Object.fromEntries(table.map(p=>[p.id,p.default])), pattern: emptyPattern(), name: "Untitled"};

/* ---------- chrome: brand + patchwork strip ---------- */
$("#brand").innerHTML = `<svg viewBox="-8 -8 676 336" aria-hidden="true">${LOCKUP}</svg>`;
const stripTiles = mount($("#strip"), poster({W:1600,H:120,min:60,U:20,seed:128,label:"Patchwork strip"}));

/* ---------- value helpers ---------- */
const clamp01 = n => Math.min(1, Math.max(0, n));
const toNorm = (p,v) => p.curve==="log" ? Math.log(v/p.min)/Math.log(p.max/p.min) : (v-p.min)/(p.max-p.min);
function fromNorm(p,n){ n=clamp01(n); let v = p.curve==="log" ? p.min*Math.pow(p.max/p.min,n) : p.min+n*(p.max-p.min); if (p.step) v=Math.round(v/p.step)*p.step; return v; }
function fmt(p,v){
  switch (p.unit){
    case "Hz": return v>=1000 ? (v/1000).toFixed(2)+" kHz" : (v<10 ? v.toFixed(2) : Math.round(v))+" Hz";
    case "dB": return v.toFixed(1)+" dB";
    case "s": return v<.1 ? Math.round(v*1000)+" ms" : v.toFixed(2)+" s";
    case "st": return (v>0?"+":"")+Math.round(v)+" st";
    case "bpm": return Math.round(v)+" bpm";
    default: return v.toFixed(2);
  }
}

/* ---------- controls ---------- */
const views = new Map(); // id -> {update(v)}
const KCOL = [C.yellow, C.pink, C.sky, C.orange, C.green];
function arcD(n){
  if (n < .004) return "";
  const a0=-135, a1=-135+270*n, r=42, pt=a=>[50+r*Math.cos((a-90)*Math.PI/180), 52+r*Math.sin((a-90)*Math.PI/180)];
  const [x0,y0]=pt(a0), [x1,y1]=pt(a1);
  return `M${f1(x0)} ${f1(y0)}A${r} ${r} 0 ${a1-a0>180?1:0} 1 ${f1(x1)} ${f1(y1)}`;
}
// Phase 5b: the ring outside a knob shows where modulation has taken it right now.
function ringD(n0, n1){
  if (n1 < n0) [n0, n1] = [n1, n0];
  n0 = clamp01(n0); n1 = clamp01(n1);
  if (n1 - n0 < .006) return "";
  const r=48, pt=a=>[50+r*Math.cos((a-90)*Math.PI/180), 52+r*Math.sin((a-90)*Math.PI/180)];
  const a0=-135+270*n0, a1=-135+270*n1, [x0,y0]=pt(a0), [x1,y1]=pt(a1);
  return `M${f1(x0)} ${f1(y0)}A${r} ${r} 0 ${a1-a0>180?1:0} 1 ${f1(x1)} ${f1(y1)}`;
}
// Destination -> the knob it moves, and the core's offset at full depth (see Engine::stepLfos).
const MOD_KNOB = {cutoff:["filter.cutoff", (v,m)=>v*2**(3*m)], res:["filter.res", (v,m)=>v+12*m], cutoff2:["filter2.cutoff", (v,m)=>v*2**(3*m)],
  morph:["oscb.morph", (v,m)=>v+.5*m], pitch:["osc.tune", (v,m)=>v+12*m], amp:["amp.volume", (v,m)=>v*m]};
let curStep = 0;  // the sequencer's step now, for the matrix source "step"
// Phase 8: each modulation source has its colour, on its chip and on the rings it draws.
const SRC_COL = {lfo1:C.pink, lfo2:C.sky, lfo3:C.green, env:C.orange, macro1:C.yellow, macro2:C.yellow, macro3:C.yellow, macro4:C.yellow, step:C.violet};
let morphNow = null;  // Osc B morph with modulation, for the 3D table view
function drawRings(){
  // Mirrors Engine::stepLfos and Voice::updateFilter: offsets per destination, and a gain for amp.
  // The ring takes the colour of the source that moves its knob the most.
  const v = state.v, sum = {}, dom = {};
  const mark = (d, mag, src) => { if (!dom[d] || mag > dom[d].mag) dom[d] = {mag, src}; };
  const add = (d, m, src) => { sum[d] = (sum[d] ?? 0) + m; mark(d, Math.abs(m), src); };
  const amp = (u, a, src) => { const g = a > 0 ? 1 - a*(1-u) : 1 + a*u; sum.amp = (sum.amp ?? 1) * g; mark("amp", Math.abs(1-g), src); };
  const lfo = k => engine.modNow?.(k===3 ? 3 : k-1) ?? 0, env = engine.modNow?.(2) ?? 0;
  for (const [k, pre] of [[1,"mod"],[2,"mod2"]]){
    const d = v[pre+".depth"]; if (!(d > 0)) continue;
    const x = lfo(k), dest = v[pre+".dest"];
    if (dest==="amp") amp(.5+.5*x, d, "lfo"+k); else add(dest, x*d, "lfo"+k);
  }
  const envTo = {}; envTo[v["menv.dest"]] = +v["menv.amount"] || 0;
  for (const i of MX){
    const src = v[`mx.${i}.src`], a = +v[`mx.${i}.amount`], dest = v[`mx.${i}.dest`];
    if (!src || src==="off" || !a) continue;
    if (src==="env"){ envTo[dest] = (envTo[dest] ?? 0) + a; continue; }
    const uni = src.startsWith("macro") || src==="step";
    const u = src==="step" ? +(state.pattern[curStep]?.m ?? 0) : uni ? +v["macro."+src.slice(5)] : .5+.5*lfo(+src.slice(3)), x = uni ? u : 2*u-1;
    if (dest==="amp") amp(u, a, src); else add(dest, a*x, src);
  }
  for (const [dest, a] of Object.entries(envTo)){
    if (!a) continue;
    if (dest==="amp"){ const g = Math.max(0, 1 + a*env - Math.max(0, a)); sum.amp = (sum.amp ?? 1) * g; mark("amp", Math.abs(1-g), "env"); }
    else add(dest, a*env, "env");
  }
  morphNow = "morph" in sum ? Math.min(1, Math.max(0, v["oscb.morph"] + .5*sum.morph)) : v["oscb.morph"];
  for (const [dest, [id, apply]] of Object.entries(MOD_KNOB)){
    const view = views.get(id); if (!view?.ring) continue;
    const p = P.get(id), base = v[id];
    if (!(dest in sum)){ view.ring(0, 0); continue; }
    view.ring(toNorm(p, base), toNorm(p, apply(base, sum[dest])), SRC_COL[dom[dest]?.src] || C.pink);
  }
}
function knob(p, i){
  const live = p.phase<=LIVE, el = document.createElement("div");
  el.className = "knob"+(live?"":" off"); el.dataset.param = p.id;
  el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="${arcD(1)}" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="7" stroke-linecap="round"/>
    <path class="val" fill="none" stroke="${C.violet}" stroke-width="7" stroke-linecap="round"/>
    <path class="modr" fill="none" stroke="${C.pink}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="53" cy="56" r="28" fill="${C.ink}"/><circle cx="50" cy="52" r="28" fill="${KCOL[i%KCOL.length]}" stroke="${C.ink}" stroke-width="5"/>
    <circle cx="50" cy="52" r="14" fill="${C.paper}" stroke="${C.ink}" stroke-width="4"/>
    <g class="ptr"><path d="M50 52V31" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/></g></svg>
    <span class="kl">${p.label}</span><output></output>`;
  el.setAttribute("role","slider"); el.setAttribute("aria-label", p.label);
  el.setAttribute("aria-valuemin", p.min); el.setAttribute("aria-valuemax", p.max);
  if (live) el.tabIndex = 0; else { el.setAttribute("aria-disabled","true"); el.title = `Arrives in phase ${p.phase}`; }
  const val=el.querySelector(".val"), ptr=el.querySelector(".ptr"), out=el.querySelector("output");
  const modr = el.querySelector(".modr");
  views.set(p.id, {ring(n0, n1, col){ modr.setAttribute("d", ringD(n0, n1)); if (col) modr.setAttribute("stroke", col); }, update(v){
    const n = clamp01(toNorm(p,v));
    val.setAttribute("d", arcD(n)); ptr.setAttribute("transform", `rotate(${f1(-135+270*n)} 50 52)`);
    out.textContent = fmt(p,v); el.setAttribute("aria-valuenow", v); el.setAttribute("aria-valuetext", fmt(p,v));
  }});
  if (!live) return el;
  const nudge = d => set(p.id, fromNorm(p, toNorm(p, state.v[p.id]) + d));
  let drag = null;
  el.addEventListener("pointerdown", e => { e.preventDefault(); el.focus(); el.setPointerCapture(e.pointerId); drag = {y:e.clientY, n:toNorm(p,state.v[p.id])}; });
  el.addEventListener("pointermove", e => { if (!drag) return; set(p.id, fromNorm(p, drag.n + (drag.y-e.clientY)/(e.shiftKey?700:180))); });
  const end = () => { drag = null; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  el.addEventListener("dblclick", () => set(p.id, p.default));
  el.addEventListener("wheel", e => { e.preventDefault(); nudge((e.deltaY<0?1:-1)*(e.shiftKey?.005:.02)); }, {passive:false});
  el.addEventListener("keydown", e => {
    const small = p.step ? p.step/(p.max-p.min) : (e.shiftKey ? .002 : .01);
    const map = {ArrowUp:small, ArrowRight:small, ArrowDown:-small, ArrowLeft:-small, PageUp:.1, PageDown:-.1};
    if (e.key in map){ e.preventDefault(); nudge(map[e.key]); }
    else if (e.key==="Home"){ e.preventDefault(); set(p.id, p.min); }
    else if (e.key==="End"){ e.preventDefault(); set(p.id, p.max); }
  });
  return el;
}
function choice(p){
  const el = document.createElement("div");
  el.className = "seg"; el.dataset.param = p.id; el.setAttribute("role","group"); el.setAttribute("aria-label", p.label);
  const off = p.phase>LIVE ? ` disabled title="Arrives in phase ${p.phase}"` : "";
  el.innerHTML = `<span class="kl">${p.label}</span><div>${p.choices.map(c=>`<button type="button" data-v="${c}"${off}>${c}</button>`).join("")}</div>`;
  const btns = [...el.querySelectorAll("button")];
  btns.forEach(b => b.addEventListener("click", () => set(p.id, b.dataset.v)));
  views.set(p.id, {update(v){ btns.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v===v))); }});
  return el;
}

/* ---------- the rack ---------- */
const MODULES = [
  {id:"osc",    title:"Osc A",  kind:"saw",     pair:["red","yellow"]},
  {id:"filter", title:"Filter", kind:"rings",   pair:["violet","pink"], face:true},
  {id:"filter2",title:"Filter 2", kind:"check", pair:["pink","sky"]},
  {id:"oscb",   title:"Osc B",  kind:"sine",    pair:["blue","sky"]},
  {id:"amp",    title:"Amp",    kind:"tri",     pair:["green","yellow"], scope:true},
  {id:"mod",    title:"Mod",    kind:"sq",      pair:["orange","violet"]},
  {id:"macro",  title:"Macros", kind:"saw",     pair:["yellow","violet"]},
  {id:"ins1",   title:"Insert 1", kind:"stripes", pair:["pink","yellow"]},
  {id:"ins2",   title:"Insert 2", kind:"check",   pair:["red","sky"]},
  {id:"send",   title:"Send",   kind:"rings",   pair:["blue","pink"]},
  {id:"mpe",    title:"Expression", kind:"sine",  pair:["green","pink"]},
];
function moduleHead(el, kind, pair, seed){
  const t = makeTile({x:0,y:0,w:420,h:44}, kind, pair, "sky", seed);
  el.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 420 44" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${t.svg}</svg>`);
  bind(el, [t]);
}
let ki = 0;
MODULES.forEach((m, mi) => {
  const ps = table.filter(p=>p.module===m.id), top = Math.max(...ps.map(p=>p.phase)), phase = top>LIVE ? top : 0;
  const sec = document.createElement("section");
  sec.className = "mod"+(phase?" later":""); sec.setAttribute("aria-label", m.title);
  sec.innerHTML = `<div class="mh"><h2>${m.title}</h2><span class="tag${phase?"":" live"}">${phase?`Phase ${phase}`:"Live"}</span></div><div class="mb"></div>`;
  moduleHead(sec.querySelector(".mh"), m.kind, m.pair, 40+mi);
  const body = sec.querySelector(".mb");
  if (m.face) body.insertAdjacentHTML("beforeend", `<div class="screen" aria-hidden="true"><svg viewBox="0 0 240 240">${faceInner({live:true})}</svg></div>`);
  ps.forEach(p => body.appendChild(p.type==="choice" ? choice(p) : knob(p, ki++)));
  if (m.scope) body.insertAdjacentHTML("beforeend", `<canvas class="scope" id="scope" width="600" height="140" aria-hidden="true"></canvas>`);
  $("#rack").appendChild(sec);
});

/* ---------- Osc B sound (phase 3b): a loaded file ---------- */
// One file per patch. The core makes it the "file" wavetable (eight cycles cut
// from it) and the "file" source of granular and sample. It travels inside presets.
const sound = {name:"", b64:"", data:null, seconds:0, info:null};
const slot = document.createElement("div");
slot.className = "sound"; slot.dataset.param = "oscb.sound";
slot.innerHTML = `<canvas width="600" height="96" aria-hidden="true"></canvas>
  <div class="sinfo"><b class="sname">No sound loaded</b><span class="mono sdesc"></span></div>
  <div class="sbtn"><button type="button" class="btn sload">Load sound</button><button type="button" class="btn wh sclear" hidden>Clear</button></div>
  <input type="file" accept="audio/*,.wav,.wave,.aif,.aiff,.flac,.mp3,.ogg" hidden>`;
document.querySelector('section[aria-label="Osc B"] .mb').appendChild(slot);
const sCv = slot.querySelector("canvas"), sInput = slot.querySelector("input");
const SOUND_HINT = "Drop a sound file here or load one. It becomes the file table of wavetable and the file source of granular and sample.";
function showSound(){
  slot.querySelector(".sname").textContent = sound.data ? sound.name : "No sound loaded";
  slot.querySelector(".sdesc").textContent = !sound.data ? SOUND_HINT : sound.info ? describe(sound.info, sound.seconds)
    : engine.ctx === null ? `${sound.seconds.toFixed(1)} s · the core analyses it when the audio starts` : "Analysing…";
  slot.querySelector(".sclear").hidden = !sound.data;
  drawWave(sCv, sound.data, C.sky, C.ink);
}
engine.onSoundInfo = info => { sound.info = info; showSound(); };
/** Give the engine a sound: from a file (data), from a preset (b64), or none. */
function setSound(name, b64){
  sound.name = name || "sound"; sound.b64 = b64 || ""; sound.info = null;
  sound.data = b64 ? fromB64(b64) : null;  // what the engine plays: the 16-bit round trip
  sound.seconds = sound.data ? sound.data.length/44100 : 0;
  engine.loadSound?.(sound.data, sound.b64, sound.name);
  showSound();
}
async function loadSoundFile(f){
  if (!engine.loadSound){ status("Sound files need the C++ core."); return; }
  status(`Reading ${f.name}…`);
  try {
    const {data, seconds} = await decodeSound(f);
    if (!data.length) throw new Error("no audio in it");
    setSound(f.name.replace(/\.[^.]+$/, "").slice(0, 40), toB64(data));
    sound.seconds = seconds;
    showSound(); persist();
    status(`Loaded ${f.name} into Osc B.${seconds > 6 ? " Only the first 6 seconds are kept." : ""}`);
  } catch (err){ status(`Could not read ${f.name} as audio (${err?.message || err}).`); }
}
slot.querySelector(".sload").addEventListener("click", () => sInput.click());
sInput.addEventListener("change", e => { if (e.target.files[0]) loadSoundFile(e.target.files[0]); e.target.value = ""; });
slot.querySelector(".sclear").addEventListener("click", () => { setSound("", ""); persist(); status("Cleared the sound: the file table and source fall back to the built-in ones."); });
// Only the engines that use a file show the slot.
const soundEngines = ["wavetable", "granular", "sample"];
const soundUI = v => { slot.hidden = !soundEngines.includes(v); };
showSound();

/* ---------- phase 8: the wavetable in 3D ---------- */
// The eight frames of the table, stacked back to front, and the one Morph plays
// now (with modulation) drawn between them in pink.
const wtCv = document.createElement("canvas");
wtCv.className = "wt3d"; wtCv.width = 600; wtCv.height = 260; wtCv.setAttribute("aria-hidden", "true");
document.querySelector('section[aria-label="Osc B"] .mb').appendChild(wtCv);
let wtData = null, wtKey = "";
async function loadTable(){
  const t = P.get("oscb.table").choices.indexOf(state.v["oscb.table"]), key = t + "|" + (sound.info ? sound.name : "");
  if (key === wtKey) return;
  wtKey = key;
  wtData = (await engine.tableFrames?.(t)) || null;
  if (!wtData) setTimeout(() => { if (wtKey === key) wtKey = ""; }, 1000);  // no audio yet (or no sound): ask again later
}
function drawTable(){
  const show = state.v["oscb.engine"] === "wavetable" && !!engine.tableFrames;
  wtCv.hidden = !show;
  if (!show) return;
  loadTable();
  const g = wtCv.getContext("2d"), W = wtCv.width, H = wtCv.height;
  g.fillStyle = C.ink; g.fillRect(0, 0, W, H);
  if (!wtData){ g.fillStyle = C.paper; g.font = "bold 20px monospace"; g.fillText(state.v["oscb.table"]==="file" ? "LOAD A SOUND FOR THE FILE TABLE" : "…", 20, H/2); return; }
  const ox = 34, oy = -20, x0 = 30, w = W - 60 - 7*ox, base = H - 40, amp = 46;
  const at = (f, i, y) => [x0 + f*ox + i/127*w, base + f*oy - y*amp];
  const line = (pts, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); pts.forEach(([x,y],i)=> i ? g.lineTo(x,y) : g.moveTo(x,y)); g.stroke(); };
  const pos = (morphNow ?? state.v["oscb.morph"]) * 7;
  for (let f = 7; f >= 0; f--){
    const pts = []; for (let i = 0; i < 128; i++) pts.push(at(f, i, wtData[f*128+i]));
    g.fillStyle = C.ink; g.beginPath(); pts.forEach(([x,y],i)=> i ? g.lineTo(x,y) : g.moveTo(x,y)); g.lineTo(...at(f,127,-1.2)); g.lineTo(...at(f,0,-1.2)); g.fill();
    line(pts, f % 2 ? C.sky : C.yellow, 2);
    if (pos > f && pos < f+1 || (f===7 && pos>=7) ){
      const f0 = Math.min(6, Math.floor(pos)), t = pos - f0, mid = [];
      for (let i = 0; i < 128; i++){ const y = wtData[f0*128+i]*(1-t) + wtData[(f0+1)*128+i]*t; const [xa,ya] = at(f0 + t, i, y); mid.push([xa, ya]); }
      line(mid, C.pink, 5);
    }
  }
}

/* ---------- phase 8: spectrum, from the core's output ---------- */
// A 1024-point FFT of the scope's samples (Hann window), on a log frequency axis.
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
const SPN = 1024, spRe = new Float32Array(SPN), spIm = new Float32Array(SPN), HANN = Float32Array.from({length:SPN}, (_,i)=>.5-.5*Math.cos(2*Math.PI*i/(SPN-1)));
let viewMode = "scope";
function drawSpectrum(g, W, H, samples, rate){
  for (let i = 0; i < SPN; i++){ spRe[i] = samples[i]*HANN[i]; spIm[i] = 0; }
  fft(spRe, spIm);
  const fx = f => W*Math.log(f/30)/Math.log(16000/30), dbY = db => H*(1 - (db+90)/90);
  g.fillStyle = C.yellow; g.beginPath(); g.moveTo(0, H);
  for (let k = 1; k < SPN/2; k++){
    const f = k*rate/SPN; if (f < 30) continue; if (f > 16000) break;
    const db = 20*Math.log10(Math.hypot(spRe[k], spIm[k])/(SPN/4) + 1e-9);
    g.lineTo(fx(f), Math.min(H, dbY(db)));
  }
  g.lineTo(W, H); g.fill();
  g.fillStyle = C.paper; g.font = "bold 18px monospace";
  for (const [f, lab] of [[100,"100"],[1000,"1k"],[10000,"10k"]]){ g.fillRect(fx(f), H-10, 2, 10); g.fillText(lab, fx(f)+4, H-4); }
}

/* ---------- phase 5c: the modulation matrix ---------- */
// Eight routes (mx.N.src / dest / amount). Drag a source chip onto a knob it can
// move, or press the chip and then the knob (keyboard and touch). Sources: three
// LFOs, the mod envelope and the four macros; the core does the sums (Engine::stepLfos).
const SRC_NAME = {lfo1:"LFO 1", lfo2:"LFO 2", lfo3:"LFO 3", env:"Env", macro1:"Macro 1", macro2:"Macro 2", macro3:"Macro 3", macro4:"Macro 4", step:"Step"};
const DEST_KNOB = {cutoff:"filter.cutoff", res:"filter.res", cutoff2:"filter2.cutoff", morph:"oscb.morph", pitch:"osc.tune", amp:"amp.volume"};
const KNOB_DEST = Object.fromEntries(Object.entries(DEST_KNOB).map(([d,k])=>[k,d]));
const DEST_NAME = {cutoff:"Cutoff", res:"Res", cutoff2:"Filter 2 cutoff", morph:"Osc B morph", pitch:"Tune (pitch)", amp:"Volume (amp)"};
const MX = [1,2,3,4,5,6,7,8];
const mxEl = document.createElement("div");
mxEl.className = "mx"; mxEl.dataset.param = "mx";
mxEl.innerHTML = `<p class="kl">Routes</p><p class="mono small mxhint">Drag a source onto a knob with a dot, or press a source, then the knob.</p>
  <div class="chips">${Object.entries(SRC_NAME).map(([s,n])=>`<button type="button" class="chip" draggable="true" data-src="${s}" aria-pressed="false" style="--c:${SRC_COL[s]}">${n}</button>`).join("")}</div>
  <ol class="routes" aria-label="Modulation routes"></ol>`;
document.querySelector('section[aria-label="Mod"] .mb').appendChild(mxEl);
const routesEl = mxEl.querySelector(".routes");
let armed = null;
const destKnobs = () => Object.values(DEST_KNOB).map(id=>document.querySelector(`.knob[data-param="${id}"]`)).filter(Boolean);
destKnobs().forEach(k => k.classList.add("mxdest"));
function arm(src){
  armed = armed===src ? null : src;
  mxEl.querySelectorAll(".chip").forEach(c=>c.setAttribute("aria-pressed", String(c.dataset.src===armed)));
  document.body.classList.toggle("mxarmed", !!armed);
  if (armed) status(`${SRC_NAME[armed]} is ready: press a knob with a dot (Cutoff, Res, Filter 2 cutoff, Osc B morph, Tune, Volume). Escape cancels.`);
}
function addRoute(src, dest){
  const v = state.v;
  let k = MX.find(i=>v[`mx.${i}.src`]===src && v[`mx.${i}.dest`]===dest);
  if (k){ status(`${SRC_NAME[src]} already moves ${DEST_NAME[dest]}: change its amount in Routes.`); return; }
  k = MX.find(i=>v[`mx.${i}.src`]==="off");
  if (!k){ status("All eight routes are in use: remove one first."); return; }
  set(`mx.${k}.dest`, dest); set(`mx.${k}.amount`, .5); set(`mx.${k}.src`, src);
  status(`Route ${k}: ${SRC_NAME[src]} moves ${DEST_NAME[dest]}, amount 0.50.`);
  routesEl.querySelector(`[data-k="${k}"] input`)?.focus();
}
function renderRoutes(){
  const v = state.v, live = MX.filter(i=>v[`mx.${i}.src`] && v[`mx.${i}.src`]!=="off");
  routesEl.innerHTML = live.length ? live.map(i=>`<li data-k="${i}"><span>${SRC_NAME[v[`mx.${i}.src`]]} → ${DEST_NAME[v[`mx.${i}.dest`]]}</span>
    <input type="range" min="-1" max="1" step=".01" value="${v[`mx.${i}.amount`]}" aria-label="Route ${i} amount, ${SRC_NAME[v[`mx.${i}.src`]]} to ${DEST_NAME[v[`mx.${i}.dest`]]}">
    <output>${(+v[`mx.${i}.amount`]).toFixed(2)}</output><button type="button" class="rm" aria-label="Remove route ${i}">×</button></li>`).join("")
    : `<li class="none mono small">No routes yet.</li>`;
}
routesEl.addEventListener("input", e => {
  const li = e.target.closest("li[data-k]"); if (!li) return;
  set(`mx.${li.dataset.k}.amount`, +e.target.value); li.querySelector("output").textContent = (+e.target.value).toFixed(2);
});
routesEl.addEventListener("click", e => {
  const li = e.target.closest("li[data-k]"); if (!li || !e.target.classList.contains("rm")) return;
  set(`mx.${li.dataset.k}.amount`, 0); set(`mx.${li.dataset.k}.src`, "off"); status(`Removed route ${li.dataset.k}.`);
});
mxEl.querySelectorAll(".chip").forEach(c => {
  c.addEventListener("click", () => arm(c.dataset.src));
  c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/x-ae-src", c.dataset.src); e.dataTransfer.effectAllowed = "link"; document.body.classList.add("mxarmed"); });
  c.addEventListener("dragend", () => document.body.classList.toggle("mxarmed", !!armed));
});
destKnobs().forEach(k => {
  k.addEventListener("dragover", e => { if (e.dataTransfer.types.includes("text/x-ae-src")){ e.preventDefault(); k.classList.add("over"); } });
  k.addEventListener("dragleave", () => k.classList.remove("over"));
  k.addEventListener("drop", e => { e.preventDefault(); k.classList.remove("over"); const s = e.dataTransfer.getData("text/x-ae-src"); if (s) addRoute(s, KNOB_DEST[k.dataset.param]); });
  // armed: the next press (or Enter / Space) on a knob makes the route instead of turning it
  k.addEventListener("pointerdown", e => { if (!armed) return; e.stopImmediatePropagation(); e.preventDefault(); addRoute(armed, KNOB_DEST[k.dataset.param]); arm(armed); }, true);
  k.addEventListener("keydown", e => { if (!armed || !(e.key==="Enter" || e.key===" ")) return; e.stopImmediatePropagation(); e.preventDefault(); addRoute(armed, KNOB_DEST[k.dataset.param]); arm(armed); }, true);
});
document.addEventListener("keydown", e => { if (e.key==="Escape" && armed) arm(armed); });

moduleHead($("#seqHead"), "check", ["ink","paper"], 60);
moduleHead($("#keysHead"), "sine", ["yellow","red"], 61);
const transport = $("#transport");
table.filter(p=>p.module==="seq").forEach(p => transport.insertBefore(p.type==="choice" ? choice(p) : knob(p, ki++), $(".presets")));

/* ---------- state ---------- */
let saveT = 0;
function persist(){ if (inPlugin) return; clearTimeout(saveT); saveT = setTimeout(()=>{ try { localStorage.setItem(STORE, JSON.stringify(snapshot())); } catch {} }, 300); }
function set(id, v){
  state.v[id] = v; engine.setParam(id, v); views.get(id)?.update(v);
  if (id==="amp.drive") liveSkins.forEach(s=>paintSkin(s, skinFor(v)));
  if (id in ENGINE_SWITCH) engineUI(id, v);
  if (id==="oscb.engine") soundUI(v);
  if (/^mx\.\d\.(src|dest)$/.test(id)) renderRoutes();
  persist();
}
// Parameters that depend on a choice: "only" hides a control unless the choice matches,
// "labels" renames a knob for each choice (Osc B's Morph and Shape mean something else per engine).
const ENGINE_SWITCH = {};
table.forEach(p => {
  for (const [dep] of Object.entries(p.only || {})) (ENGINE_SWITCH[dep] ||= []).push(p);
  if (p.labels){ const dep = table.find(q=>q.module===p.module && q.type==="choice" && Object.keys(p.labels).every(k=>q.choices.includes(k))); if (dep) (ENGINE_SWITCH[dep.id] ||= []).push(p); }
});
function engineUI(dep, v){
  for (const p of ENGINE_SWITCH[dep]){
    const el = document.querySelector(`[data-param="${p.id}"]`); if (!el) continue;
    if (p.only && p.only[dep] !== undefined) el.hidden = ![].concat(p.only[dep]).includes(v);
    if (p.labels && p.labels[v]){ el.querySelector(".kl").textContent = p.labels[v]; el.setAttribute("aria-label", p.labels[v]); }
  }
}
function emptyPattern(){ return Array.from({length:16}, ()=>({n:0,g:0,a:0,s:0,p:100,r:1,m:0})); }
function snapshot(){
  const o = {format:"acid-engineer-preset", version:1, name:state.name, params:{...state.v}, pattern:state.pattern.map(s=>({...s}))};
  if (sound.b64) o.sound = {name:sound.name, rate:44100, data:sound.b64};  // 16-bit mono PCM, base64
  return o;
}
function sanitizePattern(arr){
  const out = emptyPattern();
  if (Array.isArray(arr)) arr.slice(0,16).forEach((s,i) => {
    if (!s || typeof s!=="object") return;
    const n = Math.round(Number(s.n)); const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    out[i] = {n: Number.isFinite(n) ? Math.min(24, Math.max(0,n)) : 0, g:s.g?1:0, a:s.a?1:0, s:s.s?1:0,
      p: Math.round(num(s.p, 0, 100, 100)), r: Math.round(num(s.r, 1, 4, 1)), m: num(s.m, 0, 1, 0)};  // phase 6: chance, ratchet, mod
  });
  return out;
}
function applyPreset(o){
  if (!o || typeof o!=="object" || !o.params || typeof o.params!=="object") throw new Error("not an ACID ENGINEER preset");
  for (const p of table){
    let v = o.params[p.id];
    if (p.type==="choice"){ if (!p.choices.includes(v)) v = p.default; }
    else { v = Number(v); if (!Number.isFinite(v)) v = p.default; v = Math.min(p.max, Math.max(p.min, v)); }
    set(p.id, v);
  }
  state.pattern = sanitizePattern(o.pattern); engine.setPattern(state.pattern); drawSteps();
  // A preset is the whole patch: one without a sound clears the loaded one.
  const snd = o.sound && typeof o.sound.data === "string" && o.sound.rate === 44100 ? o.sound : null;
  if ((snd?.data || "") !== sound.b64) setSound(snd ? String(snd.name || "sound").slice(0,40) : "", snd ? snd.data : "");
  state.name = String(o.name || "Untitled").slice(0,40); $("#presetName").value = state.name;
  engine.setName?.(state.name);
  persist();
}
const status = msg => { $("#status").textContent = msg; };

/* ---------- sequencer grid ---------- */
const NAMES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const noteName = n => { const m = 33+n; return NAMES[m%12]+(Math.floor(m/12)-1); };
const stepEls = [];
(() => {
  const host = $("#steps");
  for (let h=0; h<2; h++){
    const half = document.createElement("div"); half.className = "half";
    const cols = [...Array(8)].map((_,k)=>h*8+k);
    cols.forEach(i => { const d=document.createElement("div"); d.className="led"; half.appendChild(d); stepEls[i]={led:d}; });
    cols.forEach(i => { const b=document.createElement("button"); b.className="note"; b.type="button"; half.appendChild(b); stepEls[i].note=b; });
    [["g","On"],["a","Acc"],["s","Sld"]].forEach(([k,lbl]) => cols.forEach(i => {
      const b=document.createElement("button"); b.className="tg "+k; b.type="button"; b.textContent=lbl;
      b.setAttribute("aria-label", `Step ${i+1} ${({g:"gate",a:"accent",s:"slide"})[k]}`);
      b.addEventListener("click", () => { state.pattern[i][k] ^= 1; if (k!=="g" && state.pattern[i][k]) state.pattern[i].g = 1; commitPattern(); });
      half.appendChild(b); stepEls[i][k]=b;
    }));
    host.appendChild(half);
  }
  stepEls.forEach((s,i) => {
    const bump = d => { const st=state.pattern[i]; st.n=Math.min(24,Math.max(0,st.n+d)); st.g=1; commitPattern(); };
    s.note.addEventListener("click", e => bump(e.shiftKey?-1:1));
    s.note.addEventListener("contextmenu", e => { e.preventDefault(); bump(-1); });
    s.note.addEventListener("wheel", e => { e.preventDefault(); bump(e.deltaY<0?1:-1); }, {passive:false});
    s.note.addEventListener("keydown", e => { if (e.key==="ArrowUp"){ e.preventDefault(); bump(1); } else if (e.key==="ArrowDown"){ e.preventDefault(); bump(-1); } });
    for (const k of ["note","g","a","s"]) s[k].addEventListener("focus", () => pickStep(i));
    s.note.addEventListener("click", () => pickStep(i));
  });
})();
/* Phase 6: the selected step's chance, ratchet and mod value. */
let selStep = 0;
const stepX = document.createElement("div");
stepX.className = "stepx"; stepX.setAttribute("role","group"); stepX.setAttribute("aria-label","Selected step");
stepX.innerHTML = `<b class="sxn mono"></b>
  <label>Chance <input type="range" class="sxp" min="0" max="100" step="5"><output class="mono"></output></label>
  <span class="seg"><span class="kl">Ratchet</span><div>${[1,2,3,4].map(r=>`<button type="button" data-r="${r}">${r}</button>`).join("")}</div></span>
  <label>Step mod <input type="range" class="sxm" min="0" max="1" step=".05"><output class="mono"></output></label>`;
$("#steps").after(stepX);
function pickStep(i){ selStep = i; drawStepX(); }
function drawStepX(){
  const st = state.pattern[selStep];
  stepX.querySelector(".sxn").textContent = `Step ${selStep+1} · ${st.g ? noteName(st.n) : "off"}`;
  stepX.querySelector(".sxp").value = st.p; stepX.querySelector(".sxp + output").textContent = st.p+" %";
  stepX.querySelector(".sxm").value = st.m; stepX.querySelector(".sxm + output").textContent = (+st.m).toFixed(2);
  stepX.querySelectorAll("[data-r]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.r===st.r)));
  stepEls.forEach((s,j) => s.note.classList.toggle("sel", j===selStep));
}
stepX.querySelector(".sxp").addEventListener("input", e => { state.pattern[selStep].p = +e.target.value; commitPattern(); });
stepX.querySelector(".sxm").addEventListener("input", e => { state.pattern[selStep].m = +e.target.value; commitPattern(); });
stepX.querySelectorAll("[data-r]").forEach(b => b.addEventListener("click", () => { state.pattern[selStep].r = +b.dataset.r; commitPattern(); }));
function drawSteps(){
  state.pattern.forEach((st,i) => {
    const s = stepEls[i];
    s.note.textContent = st.g ? noteName(st.n) + (st.r > 1 ? "×"+st.r : "") : "·";
    s.note.classList.toggle("maybe", st.g && st.p < 100);
    s.note.style.setProperty("--m", st.m ?? 0);
    s.note.setAttribute("aria-label", `Step ${i+1} note ${noteName(st.n)}${st.g?"":", off"}${st.p<100?`, chance ${st.p} %`:""}${st.r>1?`, ratchet ${st.r}`:""}`);
    for (const k of ["g","a","s"]) s[k].setAttribute("aria-pressed", String(!!st[k]));
  });
  drawStepX();
}
function commitPattern(){ engine.setPattern(state.pattern); drawSteps(); persist(); }
function mutate(){
  const sc=[0,0,0,3,5,7,10,12,12,15];
  state.pattern = state.pattern.map(()=>Math.random()<.18 ? {n:0,g:0,a:0,s:0,p:100,r:1,m:0}
    : {n:sc[Math.floor(Math.random()*sc.length)], g:1, a:Math.random()<.28?1:0, s:Math.random()<.22?1:0,
       p:Math.random()<.15?60:100, r:Math.random()<.08?2:1, m:Math.round(Math.random()*4)/4});
  commitPattern(); flip(stripTiles, 6);
}

/* ---------- transport and presets ---------- */
async function togglePlay(){
  if (engine.playing) engine.stop(); else await engine.play();
  const b=$("#play"); b.textContent = engine.playing ? "Stop" : "Play"; b.setAttribute("aria-pressed", String(engine.playing));
  if (!engine.playing) stepEls.forEach(s=>s.led.classList.remove("now"));
}
$("#play").addEventListener("click", togglePlay);
$("#mutate").addEventListener("click", mutate);
$("#clear").addEventListener("click", () => { state.pattern = emptyPattern(); commitPattern(); });
$("#presetName").addEventListener("input", e => { state.name = e.target.value.slice(0,40); engine.setName?.(state.name); persist(); });

/* ---------- preset browser (phase 9) ---------- */
// The factory list with tags: search by name or words, filter by tags (all
// chosen tags must match), favourites kept in localStorage, ◀ ▶ step through
// what the filter shows. Clicking a preset loads it and leaves the browser
// open, so you can audition one after another.
const presetList = await (await fetch("../presets/index.json")).json();
const FAV = "acid-engineer/favourites";
const br = {q:"", tags:new Set(), fav:false, cur:-1, favs:new Set((() => { try { return JSON.parse(localStorage.getItem(FAV)) || []; } catch { return []; } })())};
const TAGS = [...new Set(presetList.flatMap(p=>p.tags))].filter(t=>t!=="init");
const TAG_ORDER = ["acid","bass","lead","pad","keys","pluck","fx","seq","poly","mpe"];
TAGS.sort((a,b) => ((TAG_ORDER.indexOf(a)+1)||99) - ((TAG_ORDER.indexOf(b)+1)||99) || a.localeCompare(b));
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const browser = $("#browser");
browser.innerHTML = `<div class="brtop">
    <label class="sr" for="brq">Search presets</label><input type="search" id="brq" placeholder="Search presets" autocomplete="off">
    <button type="button" class="btn wh brfav" aria-pressed="false">★ Favourites</button>
    <span class="mono brn" aria-live="polite"></span>
    <button type="button" class="btn wh brclose">Close</button></div>
  <div class="brtags" role="group" aria-label="Tags">${TAGS.map(t=>`<button type="button" data-tag="${t}" aria-pressed="false">${t}</button>`).join("")}</div>
  <ul class="brlist"></ul>`;
const brList = browser.querySelector(".brlist");
const shown = () => presetList.filter(p => {
  if (br.fav && !br.favs.has(p.file)) return false;
  for (const t of br.tags) if (!p.tags.includes(t)) return false;
  const q = br.q.trim().toLowerCase();
  return !q || (p.name+" "+p.about+" "+p.tags.join(" ")).toLowerCase().includes(q);
});
function renderBrowser(){
  const list = shown();
  browser.querySelector(".brn").textContent = `${list.length} of ${presetList.length}`;
  brList.innerHTML = list.map(p => `<li><button type="button" class="brp" data-file="${p.file}" aria-current="${presetList.indexOf(p)===br.cur}">
      <b>${esc(p.name)}</b><span class="mono">${p.tags.map(esc).join(" · ")}</span><span class="about">${esc(p.about)}</span></button>
    <button type="button" class="brstar" data-file="${p.file}" aria-pressed="${br.favs.has(p.file)}" aria-label="Favourite ${esc(p.name)}">★</button></li>`).join("")
    || `<li class="mono empty">No preset matches.</li>`;
}
async function loadPresetFile(file){
  const o = await (await fetch("../presets/"+file)).json();
  applyPreset(o); br.cur = presetList.findIndex(p=>p.file===file);
  status(`Loaded preset “${state.name}”${o.about ? ": "+o.about : "."}`);
  if (!browser.hidden) renderBrowser();
}
function openBrowser(open){
  browser.hidden = !open; $("#browse").setAttribute("aria-expanded", String(open));
  if (open){ renderBrowser(); browser.querySelector("#brq").focus(); } else $("#browse").focus();
}
$("#browse").addEventListener("click", () => openBrowser(browser.hidden));
browser.querySelector(".brclose").addEventListener("click", () => openBrowser(false));
browser.addEventListener("keydown", e => { if (e.key==="Escape"){ e.stopPropagation(); openBrowser(false); } });
browser.querySelector("#brq").addEventListener("input", e => { br.q = e.target.value; renderBrowser(); });
browser.querySelector(".brfav").addEventListener("click", e => { br.fav = !br.fav; e.currentTarget.setAttribute("aria-pressed", String(br.fav)); renderBrowser(); });
browser.querySelector(".brtags").addEventListener("click", e => {
  const b = e.target.closest("[data-tag]"); if (!b) return;
  const t = b.dataset.tag; br.tags.has(t) ? br.tags.delete(t) : br.tags.add(t);
  b.setAttribute("aria-pressed", String(br.tags.has(t))); renderBrowser();
});
brList.addEventListener("click", e => {
  const star = e.target.closest(".brstar");
  if (star){ const f = star.dataset.file; br.favs.has(f) ? br.favs.delete(f) : br.favs.add(f);
    try { localStorage.setItem(FAV, JSON.stringify([...br.favs])); } catch {}
    star.setAttribute("aria-pressed", String(br.favs.has(f))); if (br.fav) renderBrowser(); return; }
  const b = e.target.closest(".brp"); if (b) loadPresetFile(b.dataset.file);
});
function stepPreset(d){
  const list = shown(); if (!list.length) return;
  const at = list.findIndex(p => presetList.indexOf(p) === br.cur);
  loadPresetFile(list[(at < 0 ? (d > 0 ? 0 : list.length-1) : (at + d + list.length) % list.length)].file);
}
$("#prevPreset").addEventListener("click", () => stepPreset(-1));
$("#nextPreset").addEventListener("click", () => stepPreset(1));
$("#save").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(snapshot(), null, 1)], {type:"application/json"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = (state.name.trim().replace(/[^\w-]+/g,"-").replace(/^-+|-+$/g,"").toLowerCase() || "preset")+".json";
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
  status(`Saved “${state.name}” as ${a.download}.`);
});
async function readFile(f){
  try { applyPreset(JSON.parse(await f.text())); status(`Loaded “${state.name}” from ${f.name}.`); }
  catch (err){ status(`Could not load ${f.name}: ${err.message}.`); }
}
$("#load").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", e => { if (e.target.files[0]) readFile(e.target.files[0]); e.target.value=""; });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); const f=e.dataTransfer?.files?.[0]; if (f) isAudio(f) ? loadSoundFile(f) : readFile(f); });

/* ---------- keyboard ---------- */
const LOW = 36, HIGH = 60, keyEls = new Map();
(() => {
  const kbd = $("#kbd"), whites = [];
  for (let m=LOW; m<=HIGH; m++) if (!NAMES[m%12].includes("#")) whites.push(m);
  const w = 100/whites.length;
  whites.forEach(m => { const d=document.createElement("div"); d.className="w"; d.dataset.m=m; if (m%12===0) d.innerHTML=`<span>${noteName(m-33)}</span>`; kbd.appendChild(d); keyEls.set(m,d); });
  whites.forEach((m,i) => { if (m+1<=HIGH && NAMES[(m+1)%12].includes("#")){ const d=document.createElement("div"); d.className="b"; d.dataset.m=m+1; d.style.left=`calc(${(i+1)*w}% - ${w*.32}%)`; d.style.width=`${w*.64}%`; kbd.appendChild(d); keyEls.set(m+1,d); } });
  const down = new Map(); // pointerId -> midi
  const press = (id, m) => { const old=down.get(id); if (old===m) return; if (old!==undefined) release(id); down.set(id,m); keyOn(m); };
  const release = id => { const m=down.get(id); if (m===undefined) return; down.delete(id); keyOff(m); };
  const at = e => { const el=document.elementFromPoint(e.clientX,e.clientY); return el && el.dataset && el.dataset.m ? +el.dataset.m : undefined; };
  kbd.addEventListener("pointerdown", e => { e.preventDefault(); kbd.setPointerCapture(e.pointerId); const m=at(e); if (m!==undefined) press(e.pointerId,m); });
  kbd.addEventListener("pointermove", e => { if (!down.has(e.pointerId)) return; const m=at(e); if (m!==undefined) press(e.pointerId,m); });
  ["pointerup","pointercancel"].forEach(t => kbd.addEventListener(t, e => release(e.pointerId)));
})();
let notesPlayed = 0;
const keysDown = new Set();
function keyOn(m){ notesPlayed++; keysDown.add(m); keyEls.get(m)?.classList.add("down"); return engine.noteOn(m); }
function keyOff(m){ keysDown.delete(m); keyEls.get(m)?.classList.remove("down"); engine.noteOff(m); }
const KEYMAP = "awsedftgyhujk";
let octave = 36;
const typed = new Map();
const typing = t => t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
addEventListener("keydown", e => {
  if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code==="Space" && !(e.target instanceof HTMLButtonElement)){ e.preventDefault(); togglePlay(); return; }
  const k = e.key.toLowerCase();
  if (k==="z"){ octave=Math.max(24,octave-12); status(`Keyboard octave C${octave/12-1}.`); return; }
  if (k==="x"){ octave=Math.min(72,octave+12); status(`Keyboard octave C${octave/12-1}.`); return; }
  const i = KEYMAP.indexOf(k);
  if (i<0 || e.repeat || typed.has(k)) return;
  const m = octave+i; typed.set(k,m); keyOn(m);
});
addEventListener("keyup", e => { const k=e.key.toLowerCase(); const m=typed.get(k); if (m!==undefined){ typed.delete(k); keyOff(m); } });
addEventListener("blur", () => { for (const m of typed.values()) keyOff(m); typed.clear(); });

/* ---------- Web MIDI and MPE (phase 9) ---------- */
// In the browser a MIDI keyboard plays through Web MIDI; the plugin gets MIDI
// from the host instead. The same rules as the plugin: "normal" mode bends
// every note ±2 st from any channel; "mpe" mode makes channel 1 the master
// (±2 st on every note) and channels 2–16 per-note, with mpe.bend semitones.
if (!inPlugin && engine.expression && navigator.requestMIDIAccess){
  const ch = {bend:new Float32Array(16), press:new Float32Array(16), slide:new Float32Array(16).fill(.5)};
  const noteCh = new Map();   // midi note -> channel
  const mpe = () => state.v["mpe.mode"] === "mpe";
  const send = (note, c) => {
    const member = mpe() && c > 0;
    engine.expression(note, 0, (member ? state.v["mpe.bend"] : 2) * ch.bend[c] + (member ? 2 * ch.bend[0] : 0));
    engine.expression(note, 1, ch.press[c]);
    engine.expression(note, 2, ch.slide[c]);
  };
  const express = c => { for (const [note, nc] of noteCh) if (!mpe() || nc === c || c === 0) send(note, mpe() ? nc : c); };
  const onMsg = e => {
    const [s, d1 = 0, d2 = 0] = e.data, type = s & 0xf0, c = s & 0x0f;
    if (type === 0x90 && d2 > 0){ noteCh.set(d1, c); Promise.resolve(keyOn(d1)).then(() => send(d1, c)); }  // after the note, which resets them
    else if (type === 0x80 || type === 0x90){ keyOff(d1); noteCh.delete(d1); }
    else if (type === 0xe0){ ch.bend[c] = ((d2 << 7 | d1) - 8192) / 8192; express(c); }
    else if (type === 0xd0){ ch.press[c] = d1 / 127; express(c); }
    else if (type === 0xa0) engine.expression(d1, 1, d2 / 127);
    else if (type === 0xb0 && d1 === 74){ ch.slide[c] = d2 / 127; express(c); }
    else if (type === 0xb0 && (d1 === 123 || d1 === 120)){ for (const m of [...keysDown]) keyOff(m); noteCh.clear(); }
  };
  const box = document.createElement("div"); box.className = "midibox";
  box.innerHTML = `<button type="button" class="btn wh">Connect MIDI</button><span class="mono"></span>`;
  document.querySelector('section[aria-label="Expression"] .mb').appendChild(box);
  const label = box.querySelector("span");
  box.querySelector("button").addEventListener("click", async e => {
    try {
      const access = await navigator.requestMIDIAccess();
      const hook = () => { let n = 0; access.inputs.forEach(i => { i.onmidimessage = onMsg; n++; });
        label.textContent = n ? `${n} input${n>1?"s":""}: ${[...access.inputs.values()].map(i=>i.name).join(", ")}` : "No MIDI input found"; };
      hook(); access.onstatechange = hook; e.target.disabled = true; e.target.textContent = "MIDI on";
    } catch (err){ label.textContent = "MIDI not allowed"; }
  });
}
let cpuT = 0;
function showCpu(t){
  if (!engine.cpu || t - cpuT < 500) return;
  cpuT = t; $("#cpu").textContent = `CPU ${(100*engine.cpu()).toFixed(1)}%`;
}

/* ---------- start: last session, else the Squelch preset ---------- */
const liveFaces = [...document.querySelectorAll(".face.live")];
const liveMouths = liveFaces.map(f=>f.querySelector(".mouth")), liveSkins = liveFaces.map(f=>f.querySelector(".skin"));
let restored = false;
if (inPlugin){
  // The host owns the state: load what the plugin holds, and follow host changes.
  const showPlaying = () => { const b=$("#play"); b.textContent = engine.playing ? "Stop" : "Play"; b.setAttribute("aria-pressed", String(engine.playing)); };
  engine.onHostParam = (id, v) => { state.v[id] = v; views.get(id)?.update(v); if (id==="amp.drive") liveSkins.forEach(s=>paintSkin(s, skinFor(v))); };
  const hs = await engine.hostState();
  if (hs){ try { applyPreset(hs); restored = true; } catch {} showPlaying(); }
  engine.onHostState = s => { try { applyPreset(s); showPlaying(); } catch {} };
} else {
  try { const s = localStorage.getItem(STORE); if (s){ applyPreset(JSON.parse(s)); restored = true; } } catch {}
}
if (!restored) await loadPresetFile("squelch.json");
status(restored && !inPlugin ? "Restored your last session. Press Play or use the keys." : "Press Play or use the keys.");

/* ---------- frame loop: face, steps, scope, patterns ---------- */
const cv=$("#scope"), g2=cv.getContext("2d"), buf=new Float32Array(2048), readout=$("#readout");
// Phase 8: the Amp module's screen shows the wave or its spectrum.
const viewSeg = document.createElement("div");
viewSeg.className = "seg viewseg"; viewSeg.setAttribute("role","group"); viewSeg.setAttribute("aria-label","Screen");
viewSeg.innerHTML = `<div>${["scope","spectrum"].map(m=>`<button type="button" data-view="${m}" aria-pressed="${m===viewMode}">${m}</button>`).join("")}</div>`;
cv.before(viewSeg);
viewSeg.querySelectorAll("button").forEach(b => b.addEventListener("click", () => { viewMode = b.dataset.view; viewSeg.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed", String(x===b))); }));
let last=performance.now(), beats=0;
function frame(t){
  const dt=Math.min(.1,(t-last)/1000); last=t;
  showCpu(t);
  beats += engine.playing ? dt*state.v["seq.tempo"]/60 : (reduceMotion ? 0 : dt*.18);
  for (const q of engine.poll()){
    stepEls.forEach((s,j)=>s.led.classList.toggle("now", j===q.i));
    curStep = q.i;
    if (q.acc){ faceHit(liveFaces); flip(stripTiles,4); }
    else if (q.i%4===0) flip(stripTiles,1);
  }
  // The face draws both filters together (Filter 2 at its live cutoff, when it is on).
  const v = state.v, f2 = v["filter2.type"]==="off" ? null
    : {model:v["filter2.type"], fc:engine.cutoff2Now?.() || v["filter2.cutoff"], res:v["filter2.res"], routing:v["filter2.routing"], morph:v["filter2.morph"]};
  const fc = engine.cutoffNow(), d = mouthD(fc, v["filter.res"], v["filter.model"], f2);
  liveMouths.forEach(m=>m.setAttribute("d", d));
  const nv = engine.voices?.() ?? 0;
  readout.textContent = fmt(P.get("filter.cutoff"), fc) + ` · voices sounding: ${nv}`;
  const W=cv.width, H=cv.height;
  g2.fillStyle=C.ink; g2.fillRect(0,0,W,H);
  g2.strokeStyle=C.yellow; g2.lineWidth=4; g2.beginPath();
  const have = engine.scope(buf);
  if (have && viewMode === "spectrum") drawSpectrum(g2, W, H, buf, engine.ctx?.sampleRate || 48000);
  else {
    if (have){
      let s=0; for (let i=1;i<1024;i++){ if (buf[i-1]<0 && buf[i]>=0){ s=i; break; } }
      for (let i=0;i<1000;i++){ const x=i/999*W, y=H/2-buf[s+i]*H*.9; i?g2.lineTo(x,y):g2.moveTo(x,y); }
    } else { g2.moveTo(0,H/2); g2.lineTo(W,H/2); }
    g2.stroke();
  }
  drawTable();
  drawRings();
  stepAnims(beats);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
renderRoutes();

/* ---------- guided tour ---------- */
const tourApi = {get:id=>state.v[id], playing:()=>engine.playing, pattern:()=>state.pattern, notes:()=>notesPlayed, held:()=>keysDown.size};
const tourBtn = $("#tourBtn");
const tourLabel = () => { const i = savedStep(); tourBtn.textContent = i ? `Resume tour (${i+1})` : "Guided tour"; };
tourLabel();
tourBtn.addEventListener("click", () => startTour(tourApi, savedStep()));
addEventListener("tourclosed", tourLabel);
const askTour = new URLSearchParams(location.search).get("tour");
if (askTour !== null) startTour(tourApi, askTour && askTour!=="1" ? tourIndex(askTour) : 0);
