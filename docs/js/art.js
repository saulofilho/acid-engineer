// Shared drawing code for the ACID ENGINEER site: palette, signal patterns,
// the face, our cartoon synth, patchwork posters and their animation.
// Everything is generated SVG; nothing is traced from any reference.

export const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const f1 = v => +v.toFixed(1);

export const C = {ink:"#16181F",paper:"#F5F6F8",yellow:"#B9E87C",red:"#E87C7C",violet:"#AB7CE8",blue:"#7CB9E8",pink:"#E87CB9",green:"#7CE8AB",orange:"#E8AB7C",sky:"#7CDDE8"};
const INK = C.ink, LW = 5;
const COLS = ["yellow","red","violet","blue","pink","green","orange","sky"];
const PAIRS = [["violet","yellow"],["red","yellow"],["blue","pink"],["green","yellow"],["pink","violet"],["ink","paper"],["yellow","red"],
  ["orange","violet"],["sky","blue"],["blue","yellow"],["yellow","ink"],["pink","red"],["green","ink"],["red","sky"],["violet","pink"],["paper","red"],["sky","ink"],["orange","ink"]];

export function rng32(seed){
  let a = seed>>>0 || 1;
  return ()=>{ a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
}
const pick = (r,a) => a[Math.floor(r()*a.length)];

/** Paper grain for `.art::after`, made once on a canvas. */
export function grain(){
  const n=220, cv=document.createElement("canvas"); cv.width=cv.height=n;
  const g=cv.getContext("2d"), im=g.createImageData(n,n), r=rng32(9);
  for (let i=0;i<n*n;i++){ const v=200+r()*55; im.data[i*4]=v; im.data[i*4+1]=v; im.data[i*4+2]=v-6; im.data[i*4+3]=255; }
  g.putImageData(im,0,0);
  document.documentElement.style.setProperty("--grain", `url(${cv.toDataURL()})`);
}

/* ---------- the mouth is the lowpass response ---------- */
// RBJ lowpass magnitude in dB; qDb is Web Audio's lowpass Q (in dB).
export function lpDb(f, fc, qDb, fs=48000){
  fc = Math.min(fc, fs*0.45);
  const Q=Math.pow(10,qDb/20), w0=2*Math.PI*fc/fs, cw=Math.cos(w0), al=Math.sin(w0)/(2*Q);
  const b0=(1-cw)/2, b1=1-cw, b2=b0, a0=1+al, a1=-2*cw, a2=1-al;
  const w=2*Math.PI*f/fs, c1=Math.cos(w), s1=Math.sin(w), c2=Math.cos(2*w), s2=Math.sin(2*w);
  const nr=b0+b1*c1+b2*c2, ni=-(b1*s1+b2*s2), dr=a0+a1*c1+a2*c2, di=-(a1*s1+a2*s2);
  return 10*Math.log10((nr*nr+ni*ni)/(dr*dr+di*di));
}
// 4-pole ladder magnitude in dB, as the core runs it: feedback k = 3.88·res/24,
// input boost (1 + k/2), H = (1 + k/2) / ((1 + s/wc)^4 + k).
export function ladderDb(f, fc, resDb){
  const k = 3.88*resDb/24, w = f/fc, a = 1-w*w, b = 2*w;
  const re = a*a - b*b + k, im = 2*a*b;
  return 20*Math.log10((1+k/2)/Math.hypot(re, im));
}
/** Response of the selected filter model, in dB. */
export const filterDb = (f, fc, res, model) => model==="ladder" ? ladderDb(f, fc, res) : lpDb(f, fc, res);
// Mirrored response: passband = lips, roll-off lifts the corners, resonance peak = dimples.
export function mouthD(fc, q, model){
  let d="";
  for (let i=0;i<=48;i++){
    const u=i/24-1, f=35*Math.pow(16000/35,Math.abs(u));
    const db=Math.max(-34,Math.min(24,filterDb(f,fc,q,model)));
    d+=(i?"L":"M")+f1(120+u*62)+" "+f1(150+.55*db-12*u*u);
  }
  return d;
}

/* ---------- spot objects (viewBox 0 0 100 100) ---------- */
function starPts(cx,cy,ro,ri,n){ const p=[]; for (let i=0;i<n*2;i++){ const a=i*Math.PI/n-Math.PI/2, r=i%2?ri:ro; p.push(f1(cx+r*Math.cos(a))+","+f1(cy+r*Math.sin(a))); } return p.join(" "); }
export const SPARK="M50 4C54 38 62 46 96 50C62 54 54 62 50 96C46 62 38 54 4 50C38 46 46 38 50 4Z";
export const ICON = {
  sparkle:c=>`<path d="${SPARK}" fill="${c}" stroke="${INK}" stroke-width="${LW}" stroke-linejoin="round"/>`,
  burst:c=>`<polygon points="${starPts(50,50,46,27,12)}" fill="${c}" stroke="${INK}" stroke-width="${LW}" stroke-linejoin="round"/>`,
  bolt:c=>`<path d="M60 4L18 58H46L36 96L84 38H56Z" fill="${c}" stroke="${INK}" stroke-width="${LW}" stroke-linejoin="round"/>`,
  knob:c=>{ let t=""; for (let i=0;i<11;i++){ const a=(-225+i*27)*Math.PI/180; t+=`M${f1(50+41*Math.cos(a))} ${f1(52+41*Math.sin(a))}L${f1(50+47*Math.cos(a))} ${f1(52+47*Math.sin(a))}`; }
    return `<path d="${t}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><circle cx="53" cy="56" r="34" fill="${INK}"/><circle cx="50" cy="52" r="34" fill="${c}" stroke="${INK}" stroke-width="${LW}"/><circle cx="50" cy="52" r="19" fill="${C.paper}" stroke="${INK}" stroke-width="4"/><path d="M50 52L64 38" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`; },
  plug:c=>`<path d="M6 94C22 70 14 44 42 42" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"/><path d="M6 94C22 70 14 44 42 42" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/><rect x="38" y="28" width="32" height="28" rx="5" fill="${c}" stroke="${INK}" stroke-width="${LW}"/><rect x="70" y="34" width="14" height="16" fill="${C.paper}" stroke="${INK}" stroke-width="4"/><rect x="84" y="37" width="11" height="10" rx="4" fill="${INK}"/>`,
  speaker:c=>`<circle cx="50" cy="50" r="45" fill="${INK}"/><circle cx="50" cy="50" r="36" fill="${c}" stroke="${INK}" stroke-width="4"/><circle cx="50" cy="50" r="25" fill="none" stroke="${INK}" stroke-width="3"/><circle cx="50" cy="50" r="13" fill="${C.paper}" stroke="${INK}" stroke-width="4"/>`,
  keys:c=>`<rect x="8" y="18" width="84" height="66" rx="4" fill="${C.paper}" stroke="${INK}" stroke-width="${LW}"/><path d="M36 18V84M64 18V84" stroke="${INK}" stroke-width="4"/><rect x="27" y="18" width="16" height="38" fill="${INK}"/><rect x="57" y="18" width="16" height="38" fill="${INK}"/><rect x="8" y="78" width="84" height="8" fill="${c}" stroke="${INK}" stroke-width="4"/>`,
  wave:c=>`<rect x="6" y="20" width="88" height="60" rx="9" fill="${INK}"/><path d="M15 64L33 34V64L51 34V64L69 34V64L85 46" fill="none" stroke="${c}" stroke-width="6" stroke-linejoin="round"/>`,
};
const ICON_NAMES = Object.keys(ICON);

/* ---------- the face (viewBox 0 0 240 240) ---------- */
export function faceInner({fc=420,q=14,mood="idle",live=false,model="2-pole"}={}){
  const skin = mood==="drive" ? C.orange : C.yellow, acc = mood==="accent";
  const spk=(cx,cy)=>`<path transform="translate(${cx-27} ${cy-27}) scale(.54)" d="${SPARK}" fill="${INK}"/>`;
  const cheeks = (mood==="grin"||acc) ? `<ellipse cx="58" cy="140" rx="15" ry="9" fill="${C.pink}"/><ellipse cx="182" cy="140" rx="15" ry="9" fill="${C.pink}"/>` : "";
  const sweat = mood==="drive" ? `<path d="M207 34c9 13 13 21 13 27a13 13 0 0 1-26 0c0-6 4-14 13-27z" fill="${C.sky}" stroke="${INK}" stroke-width="5"/>` : "";
  return `<g class="face${live?" live":""}">
    <circle cx="129" cy="130" r="100" fill="${INK}"/>
    <circle class="skin" cx="120" cy="120" r="100" fill="${skin}" stroke="${INK}" stroke-width="8"/>${cheeks}
    <g class="eyesN"${acc?' style="display:none"':""}><rect x="80" y="58" width="22" height="54" rx="11" fill="${INK}"/><rect x="138" y="58" width="22" height="54" rx="11" fill="${INK}"/><circle cx="88" cy="70" r="4.5" fill="${C.paper}"/><circle cx="146" cy="70" r="4.5" fill="${C.paper}"/></g>
    <g class="eyesS"${acc?"":' style="display:none"'}>${spk(91,84)}${spk(149,84)}</g>
    <path class="mouth" d="${mouthD(fc,q,model)}" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>${sweat}
  </g>`;
}

/* ---------- our synth, the hero object (viewBox 0 0 620 440) ---------- */
export function synthArt(){
  const knob=(cx,cy,c,a)=>{ const rad=a*Math.PI/180; return `<circle cx="${cx+2}" cy="${cy+3}" r="16" fill="${INK}"/><circle cx="${cx}" cy="${cy}" r="16" fill="${c}" stroke="${INK}" stroke-width="4"/><path d="M${cx} ${cy}L${f1(cx+11*Math.sin(rad))} ${f1(cy-11*Math.cos(rad))}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`; };
  const jack=(cx,cy)=>`<circle cx="${cx}" cy="${cy}" r="9" fill="${C.paper}" stroke="${INK}" stroke-width="4"/><circle cx="${cx}" cy="${cy}" r="3.5" fill="${INK}"/>`;
  const cable=(d,c)=>`<path d="${d}" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/>`;
  let pn=`<rect x="0" y="232" width="500" height="34" rx="8" fill="${C.violet}" stroke="${INK}" stroke-width="6"/><rect x="0" y="0" width="500" height="244" rx="14" fill="${C.pink}" stroke="${INK}" stroke-width="6"/>`;
  for (let i=0;i<16;i++) pn+=`<rect class="led" x="${24+i*28}" y="12" width="18" height="12" rx="3" fill="${C.paper}" stroke="${INK}" stroke-width="3"/>`;
  pn+=`<path d="M118 36V232M300 36V232M396 36V232" stroke="${INK}" stroke-width="4"/>`;
  const kc=[C.yellow,C.sky,C.paper,C.yellow,C.green,C.orange];
  for (let i=0;i<6;i++) pn+=knob(38+(i%2)*46, 62+Math.floor(i/2)*50, kc[i], [-60,30,-120,90,0,140][i]);
  pn+=jack(38,212)+jack(84,212);
  pn+=`<rect x="132" y="42" width="156" height="152" rx="6" fill="${C.blue}" stroke="${INK}" stroke-width="5"/><svg x="150" y="52" width="120" height="120" viewBox="0 0 240 240" overflow="visible">${faceInner({live:true})}</svg>`;
  pn+=`<g class="lk"><text class="m" x="190" y="261" font-size="14" fill="${C.paper}">ACID ENGINEER · FILTER FACE</text></g>`;
  [[322,120],[348,70],[374,160]].forEach(([x,cy])=>{ pn+=`<rect x="${x-4}" y="48" width="8" height="176" rx="4" fill="${INK}"/><rect x="${x-12}" y="${cy-8}" width="24" height="16" rx="3" fill="${C.yellow}" stroke="${INK}" stroke-width="4"/>`; });
  for (let i=0;i<8;i++) pn+=jack(422+(i%2)*44, 62+Math.floor(i/2)*44);
  pn+=cable("M422 62C392 170 150 250 38 212",C.sky)+cable("M466 106C440 210 200 268 84 212",C.yellow)+cable("M422 150C420 210 470 212 466 194",C.green);
  let kb=`<rect x="0" y="92" width="560" height="30" rx="8" fill="${C.orange}" stroke="${INK}" stroke-width="6"/><rect x="0" y="0" width="560" height="102" rx="10" fill="${C.yellow}" stroke="${INK}" stroke-width="6"/>`;
  const kw=520/14;
  for (let i=0;i<14;i++) kb+=`<rect x="${f1(20+i*kw)}" y="14" width="${f1(kw)}" height="78" fill="${C.paper}" stroke="${INK}" stroke-width="3"/>`;
  for (let i=0;i<13;i++) if ([0,1,3,4,5].includes(i%7)) kb+=`<rect x="${f1(20+(i+1)*kw-11)}" y="14" width="22" height="48" rx="2" fill="${INK}"/>`;
  return `<g transform="translate(112 20) skewX(-12)">${pn}</g><g transform="translate(44 300) skewX(-12)">${kb}</g>`;
}

/* ---------- patterns: each one is a signal ---------- */
const KINDS = ["saw","sq","sine","tri","stripes","check","rings","confetti"], ROUND = ["spiral","rays","rings"];

let TID = 0;
/* ---------- raster engine (after RASTER GIF) ----------
 * Each tile is a small pixel image computed per pixel: two detuned copies of the tile's
 * waveform (the moiré), a 2x2 checkerboard dither, quantised to the tile's three colours
 * (bg, t3, fg). Rows can die (ink) or tear sideways. All randomness comes from
 * (seed, frame), so frame N wraps into frame 0. Pixels go back into the SVG as one path per
 * colour, made of horizontal runs: the same pixels in every browser and in the plugin. */
export const RFRAMES = 24;                       // frames per loop
const TAU = Math.PI*2, fr = x => x-Math.floor(x);
const WAVE = {
  saw:  u => fr(u/TAU)*2-1,
  sq:   u => Math.sin(u)>=0 ? 1 : -1,
  sine: Math.sin,
  tri:  u => 1-4*Math.abs(fr(u/TAU+.25)-.5),
};
const RFILL = [`var(--bg)`,`var(--t3)`,`var(--fg)`,INK];   // level 0, 1, 2, dead row
const rasterPaths = () => `<g class="px">${RFILL.map(f=>`<path fill="${f}"/>`).join("")}</g>`;
/** The value field of each pattern, -1..1, at pixel (x,y) and phase t. */
function field(R, x, y, t){
  const {f, det, sl, cx, cy} = R;
  switch (R.kind){
    case "saw": case "sq": case "sine":
      { const W=WAVE[R.kind]; return (W(x*f+t) + W(x*f*det + y*sl - 2*t))/2; }
    case "tri":     return (WAVE.tri(y*f+t) + WAVE.tri(y*f*det + x*sl - 2*t))/2;
    case "stripes": return (WAVE.sq((x+y)*f*.7+t) + Math.sin((x+y)*f*.7*det - 2*t))/2;
    case "check":   return WAVE.sq(x*f*.5+t)*WAVE.sq(y*f*.5)*.8 + Math.sin((x-y)*f*det*.3 - t)*.2;
    case "rings":   { const r=Math.hypot(x-cx,y-cy); return (Math.sin(r*f-t) + Math.sin(r*f*det - 2*t))/2; }
    case "spiral":  { const r=Math.hypot(x-cx,y-cy), a=Math.atan2(y-cy,x-cx); return Math.sin(a*R.arms + r*f*.55 - t*R.dir); }
    case "rays":    { const a=Math.atan2(y-cy,x-cx); return (WAVE.sq(a*R.arms + t*R.dir) + Math.sin(a*R.arms*det + Math.hypot(x-cx,y-cy)*f*.3 - t))/2; }
    default: { // confetti: noise that reshuffles a few times per loop
      const k = Math.floor(t/TAU*6), h = Math.sin(x*127.1 + y*311.7 + k*74.7 + R.seed)*43758.5453;
      return fr(h)*2-1; }
  }
}
/** Rasterise one frame; returns path data for each colour. */
function rasterFrame(R, frame, glitch){
  const t = frame/RFRAMES*TAU, rand = rng32(R.seed*7919 + frame + (glitch ? 104729 : 0)), c = R.cell, out = ["","","",""];
  const dead = glitch ? .06 : R.dead, tear = glitch ? .3 : R.tear;
  const row = new Int8Array(R.cw);
  for (let y=0; y<R.ch; y++){
    if (rand() < dead){ out[3]+=`M0 ${f1(y*c)}h${f1(R.cw*c)}v${f1(c)}h${f1(-R.cw*c)}z`; continue; }
    const jit = rand() < tear ? 1+Math.floor(rand()*(glitch?4:2)) : 0;
    for (let x=0; x<R.cw; x++){
      const v = field(R, x+jit, y, t) + ((x+y)&1)*R.dither;        // RASTER's checkerboard dither
      row[x] = Math.max(0, Math.min(2, Math.floor((v+1)/(2+R.dither)*3)));
    }
    let x=0;
    while (x<R.cw){ const k=row[x]; let x2=x+1; while (x2<R.cw && row[x2]===k) x2++;
      out[k]+=`M${f1(x*c)} ${f1(y*c)}h${f1((x2-x)*c)}v${f1(c)}h${f1(-(x2-x)*c)}z`; x=x2; }
  }
  return out;
}
function rasterState(kind, w, h, p, seed, cell){
  const r = rng32(seed), cw = Math.ceil(w/cell), ch = Math.ceil(h/cell);
  return {kind, seed, cell, cw, ch, f: TAU/Math.max(3, p/cell*(.8+r()*.5)), det: 1+.02+r()*.08, sl: r()*.35,
    dither: .12+r()*.22, dead: .006, tear: .025, arms: 4+Math.floor(r()*5), dir: r()<.5?-1:1,
    cx: r()<.5 ? 0 : cw, cy: kind==="rings" ? ch : ch/2, cache: new Map(), paths: null, last: null};
}
/** Show `frame`; a glitching frame is never cached. */
function showRaster(R, frame, glitch){
  if (!R.paths) return;
  const key = glitch ? null : frame;
  if (key!==null && R.last===key) return;
  let s = key!==null && R.cache.get(key);
  if (!s){ s = rasterFrame(R, frame, glitch); if (key!==null) R.cache.set(key, s); }
  R.paths.forEach((p,i)=>p.setAttribute("d", s[i])); R.last = key;
}
const rasterCell = (w,h) => Math.max(5, Math.min(w,h)/15);
/** One patchwork tile: a clipped nested SVG plus its ink outline. */
export function makeTile(t, kind, pair, t3, seed, icon){
  const {x,y,w,h}=t, r=rng32(seed), bg=C[pair[0]], fg=C[pair[1]], id="t"+(TID++);
  const p = Math.max(22, Math.min(64, Math.min(w,h)*(.28+r()*.2)));
  let inner="", anim=null, pix=null;
  if (kind==="icon"){
    const s=Math.min(w,h)*.74, col = pair[1]==="ink" ? C.yellow : fg;
    inner=`<svg x="${f1((w-s)/2)}" y="${f1((h-s)/2)}" width="${f1(s)}" height="${f1(s)}" viewBox="0 0 100 100">${ICON[icon](col)}</svg>`;
  } else {
    const R = rasterState(kind, w, h, p, seed, rasterCell(w,h));
    if (kind==="spiral"||kind==="rays"){ R.cx=R.cw/2; R.cy=R.ch/2; }
    pix = R; inner = rasterPaths(); anim = {type:"raster"};
  }
  const svg = `<svg class="tile" id="${id}" x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" overflow="hidden" style="--bg:${bg};--fg:${fg};--t3:${C[t3]}" data-bg="${bg}" data-fg="${fg}"><rect width="${w}" height="${h}" fill="var(--bg)"/>${inner}</svg><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${INK}" stroke-width="5"/>`;
  return {svg, id, anim, pix};
}
function heroTile(g, {face={}, art="synth"}={}){
  const {x,y,w,h}=g, cx=w/2, cy=h/2, R=Math.hypot(w,h), id="t"+(TID++), N=24;
  let d=""; for (let k=0;k<N;k+=2){ const a0=k*2*Math.PI/N, a1=(k+1)*2*Math.PI/N; d+=`M${f1(cx)} ${f1(cy)}L${f1(cx+R*Math.cos(a0))} ${f1(cy+R*Math.sin(a0))}L${f1(cx+R*Math.cos(a1))} ${f1(cy+R*Math.sin(a1))}Z`; }
  const ic=(name,col,fx,fy,fs)=>{ const s=Math.min(w,h)*fs; return `<svg x="${f1(w*fx-s/2)}" y="${f1(h*fy-s/2)}" width="${f1(s)}" height="${f1(s)}" viewBox="0 0 100 100">${ICON[name](col)}</svg>`; };
  const S=Math.min(w,h)*.66;
  const body = art==="synth"
    ? (()=>{ const sw=w*.92, sh=sw*440/620; return `<svg x="${f1(cx-sw/2)}" y="${f1(cy-sh/2+h*.03)}" width="${f1(sw)}" height="${f1(sh)}" viewBox="0 0 620 440" overflow="visible">${synthArt()}</svg>`; })()
    : `<svg x="${f1(cx-S/2)}" y="${f1(cy-S/2)}" width="${f1(S)}" height="${f1(S)}" viewBox="0 0 240 240" overflow="visible">${faceInner({...face,live:true})}</svg>`;
  const svg = `<svg class="tile hero" id="${id}" x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" overflow="hidden" style="--bg:${C.blue};--fg:${C.violet};--t3:${C.pink}"><rect width="${w}" height="${h}" fill="${C.blue}"/>${rasterPaths()}
    ${ic("burst",C.yellow,.13,.14,.22)}${ic("sparkle",C.paper,.87,.15,.15)}${ic("sparkle",C.pink,.1,.86,.14)}${ic("burst",C.pink,.87,.85,.22)}${ic("bolt",C.yellow,.88,.5,.15)}
    ${body}</svg><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${INK}" stroke-width="5"/>`;
  const RS = rasterState("rays", w, h, 60, 77, Math.min(w,h)/40); RS.cx=RS.cw/2; RS.cy=RS.ch/2; RS.arms=12; RS.dither=.3; RS.dead=0; RS.tear=.01;
  return {svg, id, anim:{type:"raster"}, hero:true, pix:RS};
}
// Guillotine cut, snapped to U: the patchwork layout.
function split(g, r, min, U, out){
  const canV=g.w>=2*min, canH=g.h>=2*min;
  if (!canV && !canH){ out.push(g); return; }
  if (g.w*g.h<=min*min*4 && r()<.35){ out.push(g); return; }
  const vert = canV&&canH ? (g.w>g.h*1.15 ? true : g.h>g.w*1.15 ? false : r()<.5) : canV;
  const L = vert?g.w:g.h, c = min+Math.floor(r()*(L-2*min)/U)*U;
  if (vert){ split({x:g.x,y:g.y,w:c,h:g.h},r,min,U,out); split({x:g.x+c,y:g.y,w:g.w-c,h:g.h},r,min,U,out); }
  else { split({x:g.x,y:g.y,w:g.w,h:c},r,min,U,out); split({x:g.x,y:g.y+c,w:g.w,h:g.h-c},r,min,U,out); }
}
/** A patchwork poster. With `hero`, the hero rect holds the synth (or the face). */
export function poster({W,H,hero=null,min,U,seed,over="",face,art="synth",label="ACID ENGINEER patchwork"}){
  const r=rng32(seed), tiles=[];
  const regions = hero
    ? [{x:0,y:0,w:hero.x,h:H},{x:hero.x+hero.w,y:0,w:W-hero.x-hero.w,h:H},{x:hero.x,y:0,w:hero.w,h:hero.y},{x:hero.x,y:hero.y+hero.h,w:hero.w,h:H-hero.y-hero.h}]
    : [{x:0,y:0,w:W,h:H}];
  regions.filter(g=>g.w>0&&g.h>0).forEach(g=>split(g,r,min,U,tiles));
  let body="", prev=""; const made=[];
  for (const t of tiles){
    const ar=t.w/t.h, small=Math.max(t.w,t.h)<=min*1.3;
    const kind = small&&r()<.5 ? pick(r,KINDS) : (ar>.7&&ar<1.45&&r()<.4 ? pick(r,ROUND) : pick(r,KINDS));
    let pair = kind==="spiral"&&r()<.6 ? (r()<.5?["ink","paper"]:["paper","ink"]) : pick(r,PAIRS);
    if (pair.join()===prev) pair = pick(r,PAIRS);
    prev = pair.join();
    const t3 = pick(r, COLS.filter(c=>c!==pair[0]&&c!==pair[1]));
    const m = makeTile(t, kind, pair, t3, Math.floor(r()*1e9), kind==="icon"?pick(r,ICON_NAMES):null);
    body+=m.svg; made.push(m);
  }
  if (hero){ const hm=heroTile(hero,{face,art}); body+=hm.svg; made.push(hm); }
  return {svg:`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><rect width="${W}" height="${H}" fill="${INK}"/>${body}${over}</svg>`, made};
}

export const LOCKUP = `<g class="lk">
  <rect x="0" y="0" width="380" height="120" fill="${INK}"/>
  <text x="20" y="104" font-size="118" textLength="340" lengthAdjust="spacingAndGlyphs" fill="${C.paper}">ACID</text>
  <rect x="392" y="26" width="252" height="66" fill="${C.yellow}" stroke="${INK}" stroke-width="6"/>
  <text x="408" y="75" font-size="44" textLength="220" lengthAdjust="spacingAndGlyphs" fill="${INK}">STUDY SYNTH</text>
  <rect x="4" y="128" width="652" height="124" fill="${C.paper}" stroke="${INK}" stroke-width="8"/>
  <text x="22" y="234" font-size="118" textLength="616" lengthAdjust="spacingAndGlyphs" fill="${INK}">ENGINEER</text>
  <rect x="4" y="262" width="420" height="54" fill="${C.pink}" stroke="${INK}" stroke-width="6"/>
  <text x="20" y="301" font-size="34" textLength="388" lengthAdjust="spacingAndGlyphs" fill="${INK}">THE FILTER HAS A FACE</text>
</g>`;
export const INFO = (x,y,s) => `<g class="lk" transform="translate(${x} ${y}) scale(${s})"><rect width="420" height="104" fill="${INK}"/><text x="18" y="62" font-size="60" textLength="384" lengthAdjust="spacingAndGlyphs" fill="${C.yellow}">PLUGIN + WEB</text><text class="m" x="18" y="90" font-size="17" textLength="384" lengthAdjust="spacingAndGlyphs" fill="${C.paper}">VST3 · AU · STANDALONE · WASM</text></g>`;

/* ---------- animation: patterns move with the beat ---------- */
const ANIMS = [], VIS = new Set(), RBY = new Map();   // tile id -> raster state
const io = new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting?VIS.add(e.target):VIS.delete(e.target)));
/** Register the moving tiles of `made` inside container `el`; returns the tile elements. */
export function bind(el, made){
  for (const m of made){
    if (m.pix){ RBY.set(m.id, m.pix); m.pix.paths=[...el.querySelectorAll("#"+m.id+" .px path")]; m.pix.last=null; showRaster(m.pix, 0); }
    if (m.anim){ m.anim.pix=m.pix; m.anim.box=el; m.anim.rate = ANIMS.length%2 ? .5 : -.5; ANIMS.push(m.anim); }
  }
  io.observe(el);
  return made.filter(m=>!m.hero).map(m=>el.querySelector("#"+m.id));
}
export function mount(el, built){ el.innerHTML=built.svg; return bind(el, built.made); }
/** Move every visible pattern to `beats` (a float that grows with the tempo). */
export function stepAnims(beats){
  if (reduceMotion) return;
  for (const a of ANIMS){
    if (!VIS.has(a.box)) continue;
    const R=a.pix; if (!R) continue;
    const frame = Math.floor((((beats*a.rate)%1+1)%1)*RFRAMES);
    showRaster(R, frame, R.glitchUntil > performance.now());
  }
}
/** Swap the colours of `n` random tiles for a moment (accent reaction). */
export function flip(list, n){
  if (!list || !list.length || reduceMotion) return;
  for (let i=0;i<n;i++){
    const el=list[Math.floor(Math.random()*list.length)];
    el.style.setProperty("--bg", el.dataset.fg); el.style.setProperty("--fg", el.dataset.bg);
    const R = RBY.get(el.id); if (R) R.glitchUntil = performance.now()+160;
    clearTimeout(el._t); el._t=setTimeout(()=>{ el.style.setProperty("--bg", el.dataset.bg); el.style.setProperty("--fg", el.dataset.fg); }, 160);
  }
}
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mix=(a,b,t)=>{ const A=hex(a),B=hex(b); return "rgb("+A.map((v,i)=>Math.round(v+(B[i]-v)*t)).join(",")+")"; };
/** Face colour for a drive amount 0..1: yellow, then orange, then towards red. */
export const skinFor = d => d<.6 ? mix(C.yellow,C.orange,d/.6) : mix(C.orange,C.red,(d-.6)/.4*.7);
/** Star eyes and a bump on every live face, for 150 ms. */
export function faceHit(faces){
  faces.forEach(f=>{ f.querySelector(".eyesN").style.display="none"; f.querySelector(".eyesS").style.display=""; if (!reduceMotion) f.classList.add("bump"); });
  clearTimeout(faceHit.t);
  faceHit.t=setTimeout(()=>faces.forEach(f=>{ f.querySelector(".eyesN").style.display=""; f.querySelector(".eyesS").style.display="none"; f.classList.remove("bump"); }), 150);
}
