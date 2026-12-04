// Guided tour of /play/: one control at a time, a task, and the tour waits until it is done.
// Chapters grow with the phases. Steps are data: target, words, and a check on the live state.
//
// The page hands in an api:
//   api.get(id)      current value of a parameter
//   api.playing()    is the sequencer running
//   api.pattern()    the 16 steps [{n,g,a,s}]
//   api.notes()      how many notes were played on the keys so far

const KEY = "acid-engineer/tour";
const save = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };

const P = id => `[data-param="${id}"]`;
// A step that is playing but does not have `k` (accent / slide) yet, so the task asks for a change.
function freeStep(a, k){
  const p = a.pattern(), order = [4,7,12,2,10,0,6,14,1,3,5,8,9,11,13,15];
  return order.find(i => p[i].g && !p[i][k]) ?? order.find(i => !p[i][k]) ?? 4;
}
const val = (x, b) => typeof x === "function" ? x(b) : x;

/** Chapter 1: the acid voice (phases 0–1). `done` gets the api and the state when the step began. */
export const CHAPTERS = [{
  id: "voice", title: "The acid voice", steps: [
    { id:"play", at:"#play", title:"Start the loop",
      text:"The sequencer plays 16 steps over and over. Everything you change from here on, you hear right away.",
      task:"Press Play (or the space bar).", done:a=>a.playing() },
    { id:"face", at:".screen", title:"The filter has a face",
      text:"The mouth is drawn from the real lowpass filter: its shape is how loud each frequency comes through. Watch it while you turn the next knobs." },
    { id:"cutoff-down", at:P("filter.cutoff"), title:"Cutoff: how bright",
      text:"A lowpass filter lets the low frequencies through and cuts the high ones. Cutoff is where the cutting starts.",
      task:"Turn Cutoff below 250 Hz: dark and muffled.", done:a=>a.get("filter.cutoff")<250 },
    { id:"cutoff-up", at:P("filter.cutoff"), title:"Open it up",
      text:"Higher cutoff lets more harmonics through, so the saw sounds buzzy and bright again.",
      task:"Turn Cutoff above 1.2 kHz.", done:a=>a.get("filter.cutoff")>1200 },
    { id:"res", at:P("filter.res"), title:"Resonance: the squelch",
      text:"Resonance feeds the filter back on itself, so frequencies right at the cutoff ring louder. In the mouth it is the peak at the corner.",
      task:"Turn Res above 20 dB.", done:a=>a.get("filter.res")>20 },
    { id:"env", at:P("filter.env"), title:"Env mod: the sweep",
      text:"On every note an envelope pushes the cutoff up and lets it fall back. Env mod is how far it pushes.",
      task:"Turn Env mod above 0.85.", done:a=>a.get("filter.env")>.85 },
    { id:"decay", at:P("filter.decay"), title:"Decay: how fast it falls",
      text:"Decay is how long the sweep takes to fall back. Short is a pluck, long is a wah.",
      task:"Make Decay shorter than 0.15 s.", done:a=>a.get("filter.decay")<.15 },
    { id:"wave", at:P("osc.wave"), title:"Saw or square",
      text:"The oscillator makes the raw tone. A saw has every harmonic; a square has only the odd ones, so it sounds hollower.",
      task:"Switch the wave to square.", done:a=>a.get("osc.wave")==="square" },
    { id:"accent", pick:a=>freeStep(a,"a"), at:b=>`[aria-label="Step ${b.k+1} accent"]`, title:"Accent",
      text:"An accented step is louder and opens the filter further, so it pokes out of the line. The face gets star eyes.",
      task:b=>`Turn on Acc for step ${b.k+1}.`, done:(a,b)=>!!a.pattern()[b.k].a },
    { id:"slide", pick:a=>freeStep(a,"s"), at:b=>`[aria-label="Step ${b.k+1} slide"]`, title:"Slide",
      text:"With slide, a step does not restart the note: the pitch glides into the next step instead.",
      task:b=>`Turn on Sld for step ${b.k+1}.`, done:(a,b)=>!!a.pattern()[b.k].s },
    { id:"drive", at:P("amp.drive"), title:"Drive: heat",
      text:"Drive pushes the signal into soft clipping, which adds harmonics and grit. The face gets hot.",
      task:"Push Drive above 0.7.", done:a=>a.get("amp.drive")>.7 },
    { id:"keys", at:"#kbd", title:"Play it yourself",
      text:"The same voice plays from the keys. Notes glide into each other when you hold one key and press the next.",
      task:"Play a note on the keys, or press A on your computer keyboard.", done:(a,s)=>a.notes()>s.notes },
    { id:"end", at:"#rack", title:"That is the whole acid voice",
      text:"Oscillator, filter, envelope, accent, slide and drive: everything a classic acid line is made of. The next chapters arrive with phase 2 (voices, ADSR, ladder filter)." },
  ]}];

const ALL = CHAPTERS.flatMap(c => c.steps.map(s => ({...s, chapter:c})));

export function tourIndex(id){ const i = ALL.findIndex(s=>s.id===id); return i<0 ? 0 : i; }
export function savedStep(){ const s = load(); return s && s.i>0 && s.i<ALL.length ? s.i : 0; }

let ui = null;

/** Start (or resume) the tour at step index `i`. */
export function startTour(api, i = 0){
  stopTour();
  const ring = document.createElement("div"); ring.className = "tour-ring"; ring.setAttribute("aria-hidden","true");
  const card = document.createElement("div"); card.className = "tour-card"; card.setAttribute("role","dialog"); card.setAttribute("aria-label","Guided tour");
  card.innerHTML = `<p class="tour-n mono"></p><h2></h2><p class="tour-t"></p><p class="tour-task mono" aria-live="polite"></p>
    <div class="tour-b"><button type="button" class="btn wh" data-a="back">Back</button><button type="button" class="btn wh" data-a="close">Close</button><button type="button" class="btn" data-a="next">Next</button></div>`;
  document.body.append(ring, card);
  ui = {api, ring, card, i:-1, began:null, doneAt:0, raf:0};
  card.addEventListener("click", e => { const a = e.target.closest("button")?.dataset.a; if (a==="next") go(ui.i+1); else if (a==="back") go(ui.i-1); else if (a==="close") stopTour(); });
  addEventListener("keydown", onKey);
  go(i);
  const tick = () => { if (!ui) return; place(); check(); ui.raf = requestAnimationFrame(tick); };
  ui.raf = requestAnimationFrame(tick);
}
export function stopTour(){
  if (!ui) return;
  cancelAnimationFrame(ui.raf); removeEventListener("keydown", onKey);
  ui.ring.remove(); ui.card.remove(); ui = null;
  dispatchEvent(new Event("tourclosed"));
}
function onKey(e){ if (e.key==="Escape" && ui){ e.preventDefault(); stopTour(); } }

function go(i){
  if (!ui) return;
  if (i>=ALL.length){ save({i:0}); stopTour(); return; }
  i = Math.max(0, i);
  const s = ALL[i]; ui.i = i; ui.doneAt = 0;
  ui.began = {notes: ui.api.notes()};
  if (s.pick) ui.began.k = s.pick(ui.api);
  save({i});
  const c = ui.card;
  c.querySelector(".tour-n").textContent = `${s.chapter.title} · ${i+1} / ${ALL.length}`;
  c.querySelector("h2").textContent = s.title;
  c.querySelector(".tour-t").textContent = s.text;
  c.querySelector(".tour-task").textContent = val(s.task, ui.began) || "";
  c.querySelector("[data-a=back]").disabled = i===0;
  c.querySelector("[data-a=next]").textContent = i===ALL.length-1 ? "Finish" : "Next";
  const t = document.querySelector(val(s.at, ui.began));
  if (t){ t.scrollIntoView({block:"center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}); }
  // Focus the control so keys work at once; otherwise the card.
  const f = t && (t.tabIndex>=0 ? t : t.querySelector("button,[tabindex='0']"));
  (f || c.querySelector("[data-a=next]")).focus({preventScroll:true});
  check(true);
}
function check(first){
  const s = ALL[ui.i], task = ui.card.querySelector(".tour-task"), next = ui.card.querySelector("[data-a=next]");
  if (!s.done){ next.disabled = false; return; }
  const ok = !!s.done(ui.api, ui.began);
  next.disabled = !ok;
  ui.card.classList.toggle("ok", ok);
  if (!ok && ui.doneAt){ ui.doneAt = 0; task.textContent = val(s.task, ui.began); }   // undone: ask again
  if (ok && !ui.doneAt){
    ui.doneAt = performance.now();
    task.textContent = "✓ " + val(s.task, ui.began);
    if (!first) setTimeout(() => { if (ui && ALL[ui.i]===s) go(ui.i+1); }, 900);   // hear it, then move on
  }
}
function place(){
  const s = ALL[ui.i], t = document.querySelector(val(s.at, ui.began)), r = t?.getBoundingClientRect(), {ring, card} = ui;
  if (!r || !r.width){ ring.style.display = "none"; card.style.left = "50%"; card.style.top = "50%"; card.style.transform = "translate(-50%,-50%)"; return; }
  const pad = 8;
  Object.assign(ring.style, {display:"block", left:(r.left-pad)+"px", top:(r.top-pad)+"px", width:(r.width+2*pad)+"px", height:(r.height+2*pad)+"px"});
  const cw = card.offsetWidth, ch = card.offsetHeight, vw = innerWidth, vh = innerHeight, gap = 16;
  let top = r.bottom + pad + gap;
  if (top + ch > vh - 8) top = r.top - pad - gap - ch;          // no room below: go above
  if (top < 8) top = Math.min(vh - ch - 8, Math.max(8, r.top));  // tall target: overlap its edge
  const left = Math.min(vw - cw - 8, Math.max(8, r.left + r.width/2 - cw/2));
  Object.assign(card.style, {left:left+"px", top:top+"px", transform:"none"});
}
