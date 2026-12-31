// ACID ENGINEER styles: palette, panels, type and face drawing, picked by the user.
// A classic script loaded in <head> before the stylesheet paints, so the page never
// flashes the wrong style. It sets data-theme and the CSS variables on <html>,
// loads the style's fonts, and leaves the chosen style in window.AE_THEME for art.js.
// Switching saves the choice and reloads: every drawing is rebuilt in the new colours.
(function(){
  // g: the Google Fonts request each sheet in ../fonts/ was made from. The files are kept here, so every style works offline.
  const HERE = document.currentScript.src;
  const FONTS = {
    archivo: {g:"family=Archivo:wdth,wght@62..125,400..900&family=Space+Mono:wght@400;700", display:"Archivo,system-ui,sans-serif", mono:'"Space Mono",monospace'},
    c64:     {g:"family=Press+Start+2P&family=VT323", display:'"Press Start 2P",monospace', mono:"VT323,monospace", dz:.62, mz:1.45, body:"VT323,monospace", bz:1.3},
    win95:   {g:"", display:'Tahoma,Verdana,"Segoe UI",Arial,sans-serif', mono:'"Courier New",Courier,monospace', mz:1.05, body:'Tahoma,Verdana,Arial,sans-serif', bz:.94},
    matrix:  {g:"family=Share+Tech+Mono", display:'"Share Tech Mono",monospace', mono:'"Share Tech Mono",monospace', dz:.95, mz:1.1, body:'"Share Tech Mono",monospace', bz:.95},
    dos:     {g:"family=VT323", display:"VT323,monospace", mono:"VT323,monospace", dz:1.3, mz:1.45, body:"VT323,monospace", bz:1.25},
    cyber:   {g:"family=Chakra+Petch:wght@500;700&family=Share+Tech+Mono", display:'"Chakra Petch",sans-serif', mono:'"Share Tech Mono",monospace', dz:.92, mz:1.1, body:'"Chakra Petch",sans-serif'},
    plex:    {g:"family=Archivo:wdth,wght@62..125,400..900&family=IBM+Plex+Mono:wght@400;500;700", display:"Archivo,system-ui,sans-serif", mono:'"IBM Plex Mono",monospace'},
    courier: {g:"family=Courier+Prime:ital,wght@0,400;0,700;1,400", display:'"Courier Prime",monospace', mono:'"Courier Prime",monospace', dz:.9, mz:1.05, body:'"Courier Prime",monospace', bz:.95},
    ega:     {g:"family=Silkscreen:wght@400;700&family=VT323", display:"Silkscreen,monospace", mono:"VT323,monospace", dz:.8, mz:1.45},
    caipora: {g:"family=Newsreader:opsz,wght@6..72,400..700&family=IBM+Plex+Mono:wght@400;500;700", display:"Newsreader,Georgia,serif", mono:'"IBM Plex Mono",monospace', dz:1.05, body:"Newsreader,Georgia,serif", bz:1.05},
  };
  // c: the art roles (tiles, face, synth, charts). ink/paper must contrast; blue is the
  // face's stage and the charts' background, so ink must read on it too.
  // ui: page/on-page, panel/on-panel, panel2/on-panel2 (buttons, inputs), muted (small
  // text on panels), dim (small text on the page), top bar, hl (bold words), link,
  // line (outlines), shade (shadow colour).
  // sh: shadow kind (offset, glow, bevel, none); b: border widths [3,4,5]; face: drawing.
  const THEMES = [
    {id:"neon", name:"Neon", font:"archivo", face:"sticker", sh:"offset",
      c:{ink:"#0C0F0A",paper:"#F5F6F8",yellow:"#FBFF12",red:"#FF004D",violet:"#9101F7",blue:"#00C8FF",pink:"#F71B9C",green:"#40FF00",orange:"#FF5400",sky:"#41EAD4"},
      ui:{page:"#1C1236",onPage:"#E9EBF0",panel:"#2A2148",onPanel:"#EEEAF8",panel2:"#3B2F66",onPanel2:"#EEEAF8",muted:"#D2A8FF",dim:"#B3ACCC",top:"#FBFF12",onTop:"#0C0F0A",hl:"#FBFF12",link:"#41EAD4",line:"#0C0F0A",shade:"#0C0F0A"}},
    {id:"c64", name:"C64", font:"c64", face:"pixel", fp:{cw:12,ch:12}, sh:"none", b:[4,5,8],
      c:{ink:"#000000",paper:"#FFFFFF",yellow:"#EEEE77",red:"#883932",violet:"#8B3F96",blue:"#7869C4",pink:"#B86962",green:"#55A049",orange:"#DD8855",sky:"#67B6BD"},
      ui:{page:"#40318D",onPage:"#B4A9F5",panel:"#40318D",onPanel:"#B4A9F5",panel2:"#7869C4",onPanel2:"#000000",muted:"#94E089",dim:"#9F9F9F",top:"#7869C4",onTop:"#40318D",hl:"#EEEE77",link:"#94E089",line:"#7869C4",shade:"#000000"}},
    {id:"win95", name:"Win 95", font:"win95", face:"bevel", sh:"bevel", b:[2,2,2], flat:true,
      c:{ink:"#000000",paper:"#FFFFFF",yellow:"#FFFF00",red:"#FF0000",violet:"#800080",blue:"#008080",pink:"#FF00FF",green:"#00C000",orange:"#FF8000",sky:"#00FFFF"},
      ui:{page:"#008080",onPage:"#FFFFFF",panel:"#C0C0C0",onPanel:"#000000",panel2:"#C0C0C0",onPanel2:"#000000",muted:"#000080",dim:"#D8F0F0",top:"#000080",onTop:"#FFFFFF",hl:"#FFFF00",link:"#FFFF00",line:"#000000",shade:"#000000"}},
    {id:"matrix", name:"Matrix", font:"matrix", face:"glyph", fp:{chars:"01"}, sh:"glow", b:[1,2,2],
      c:{ink:"#000000",paper:"#C8FFD4",yellow:"#00FF41",red:"#4DFF77",violet:"#006E1C",blue:"#00C234",pink:"#9DFFB0",green:"#00A82B",orange:"#7CFF00",sky:"#39FF88"},
      ui:{page:"#000000",onPage:"#00FF41",panel:"#020D04",onPanel:"#00FF41",panel2:"#06290E",onPanel2:"#7DFF9E",muted:"#7DFF9E",dim:"#2FB352",top:"#000000",onTop:"#00FF41",hl:"#CCFFDA",link:"#7DFF9E",line:"#00FF41",shade:"#00FF41"}},
    {id:"dos", name:"DOS", font:"dos", face:"pixel", fp:{cw:16,ch:16}, sh:"offset", b:[3,4,6], double:true,
      c:{ink:"#000000",paper:"#AAAAAA",yellow:"#FFFF55",red:"#FF5555",violet:"#AA00AA",blue:"#00AAAA",pink:"#FF55FF",green:"#55FF55",orange:"#AA5500",sky:"#55FFFF"},
      ui:{page:"#0000AA",onPage:"#DDDDDD",panel:"#0000AA",onPanel:"#FFFFFF",panel2:"#00AAAA",onPanel2:"#000000",muted:"#FFFF55",dim:"#55FFFF",top:"#AAAAAA",onTop:"#000000",hl:"#FFFF55",link:"#55FFFF",line:"#AAAAAA",shade:"#000000"}},
    {id:"cyber", name:"Cyberpunk", font:"cyber", face:"tube", sh:"glow", b:[2,2,3],
      c:{ink:"#0A0612",paper:"#F2F2F2",yellow:"#FCEE0A",red:"#FF003C",violet:"#7A04EB",blue:"#00F0FF",pink:"#FF2A6D",green:"#05FFA1",orange:"#FF6B00",sky:"#D1F7FF"},
      ui:{page:"#0A0612",onPage:"#D1F7FF",panel:"#140B22",onPanel:"#D1F7FF",panel2:"#22123A",onPanel2:"#00F0FF",muted:"#FF6E96",dim:"#9A8FBA",top:"#FCEE0A",onTop:"#0A0612",hl:"#FCEE0A",link:"#00F0FF",line:"#00F0FF",shade:"#FF2A6D"}},
    {id:"phosphor", name:"Phosphor", from:"GL!TCH", font:"plex", face:"glyph", fp:{lcd:true}, sh:"none", b:[2,3,3],
      c:{ink:"#081226",paper:"#ECFFDC",yellow:"#A0EEA0",red:"#E62AA8",violet:"#1A335C",blue:"#3E8A8C",pink:"#E62AA8",green:"#5FA9A4",orange:"#E6E08A",sky:"#7FD6C8"},
      ui:{page:"#081226",onPage:"#A0EEA0",panel:"#12244A",onPanel:"#A0EEA0",panel2:"#1A335C",onPanel2:"#ECFFDC",muted:"#E6E08A",dim:"#5FA9A4",top:"#0B1730",onTop:"#A0EEA0",hl:"#ECFFDC",link:"#E6E08A",line:"#3E8A8C",shade:"#000000"}},
    {id:"noir", name:"Noir", from:"COLD CASE", font:"courier", face:"ink", sh:"none", b:[2,2,3], flat:true,
      c:{ink:"#0B0B0C",paper:"#ECE6D6",yellow:"#ECE6D6",red:"#D3121C",violet:"#3B3832",blue:"#8D887D",pink:"#D3121C",green:"#5E5A52",orange:"#BDB6A6",sky:"#2A2A2A"},
      ui:{page:"#0B0B0C",onPage:"#ECE6D6",panel:"#151516",onPanel:"#ECE6D6",panel2:"#22211F",onPanel2:"#ECE6D6",muted:"#A39E92",dim:"#8D887D",top:"#ECE6D6",onTop:"#0B0B0C",hl:"#FFFFFF",link:"#ECE6D6",line:"#3B3832",shade:"#000000"}},
    {id:"ega", name:"EGA", from:"EGA dither", font:"ega", face:"pixel", fp:{cw:8,ch:16,dither:true}, sh:"offset", b:[3,4,5],
      c:{ink:"#000000",paper:"#FFFFFF",yellow:"#FFFF55",red:"#FF5555",violet:"#AA00AA",blue:"#5555FF",pink:"#FF55FF",green:"#55FF55",orange:"#FFAA00",sky:"#55FFFF"},
      ui:{page:"#150A2E",onPage:"#FFFFFF",panel:"#2A1050",onPanel:"#FFFFFF",panel2:"#5500AA",onPanel2:"#FFFF55",muted:"#FFAA55",dim:"#B9A2E6",top:"#AA00AA",onTop:"#FFFF55",hl:"#FFFF55",link:"#55FFFF",line:"#000000",shade:"#000000"}},
    {id:"proof", name:"Proof", from:"Spectral Relief", font:"plex", face:"halftone", sh:"none", b:[1,2,2], flat:true,
      c:{ink:"#17171A",paper:"#F4F3EF",yellow:"#F0D264",red:"#E0484F",violet:"#AF83E9",blue:"#A9C6D8",pink:"#D37C92",green:"#8DB38B",orange:"#E39E64",sky:"#8FC1D4"},
      ui:{page:"#E5E4E0",onPage:"#17171A",panel:"#D4D3CD",onPanel:"#17171A",panel2:"#ECEBE7",onPanel2:"#17171A",muted:"#7A2E8E",dim:"#5C5C63",top:"#17171A",onTop:"#E5E4E0",hl:"#A3005F",link:"#A3005F",line:"#17171A",shade:"#17171A"}},
    {id:"caipora", name:"Caipora", from:"Caipora", font:"caipora", face:"losango", sh:"offset", b:[2,2,3], flat:true,
      c:{ink:"#1F2A44",paper:"#F3EEE3",yellow:"#E0A526",red:"#D9481C",violet:"#4A453D",blue:"#D8D0BF",pink:"#E07A5F",green:"#2F7D4F",orange:"#D9481C",sky:"#7FA7A0"},
      ui:{page:"#F3EEE3",onPage:"#1F2A44",panel:"#E3DBC9",onPanel:"#1F2A44",panel2:"#F3EEE3",onPanel2:"#1F2A44",muted:"#2F7D4F",dim:"#4A453D",top:"#1F2A44",onTop:"#F3EEE3",hl:"#B23A14",link:"#2F7D4F",line:"#1F2A44",shade:"#1F2A44"}},
  ];
  const KEY = "ae.theme";
  let id = null;
  try { id = new URLSearchParams(location.search).get("style") || localStorage.getItem(KEY); } catch {}
  const T = THEMES.find(t=>t.id===id) || THEMES[0];
  const F = FONTS[T.font];
  const root = document.documentElement, set = (k,v) => root.style.setProperty(k, v);
  root.dataset.theme = T.id;
  const kebab = s => s.replace(/[A-Z]/g, m=>"-"+m.toLowerCase());
  for (const [k,v] of Object.entries(T.c)) set("--"+k, v);
  for (const [k,v] of Object.entries(T.ui)) set("--"+kebab(k), v);
  set("--display", F.display); set("--mono", F.mono); set("--body", F.body || F.display);
  set("--dz", F.dz || 1); set("--mz", F.mz || 1); set("--bz", F.bz || 1);
  set("--case", T.flat ? "none" : "uppercase");
  const [b3,b4,b5] = T.b || [3,4,5];
  set("--b3", b3+"px"); set("--b4", b4+"px"); set("--b5", b5+"px");
  const bevel = "inset -2px -2px 0 #404040, inset 2px 2px 0 #FFFFFF, inset -4px -4px 0 #808080, inset 4px 4px 0 #DFDFDF";
  for (const n of [3,4,5,6,8,10]){
    set("--s"+n, T.sh==="offset" ? `${n}px ${n}px 0 var(--shade)` : T.sh==="glow" ? `0 0 ${n+4}px color-mix(in srgb, var(--shade) 70%, transparent)` : T.sh==="bevel" ? bevel : "none");
  }
  if (F.g && !document.getElementById("aeFonts")){
    const l = document.createElement("link"); l.id="aeFonts"; l.rel="stylesheet"; l.href = new URL(`../fonts/${T.font}.css`, HERE);
    document.head.appendChild(l);
  }
  window.AE_THEMES = THEMES;
  window.AE_THEME = T;

  function choose(next){
    try { localStorage.setItem(KEY, next); } catch {}
    const u = new URL(location.href); u.searchParams.delete("style");
    location.replace(u.href);
  }
  // The picker goes at the end of the top bar on every page that has one.
  function mountPicker(){
    const top = document.querySelector("header.top");
    if (!top || top.querySelector(".stylepick")) return;
    const lab = document.createElement("label");
    lab.className = "stylepick";
    lab.innerHTML = `<span class="mono">Style</span><select aria-label="Colour and drawing style">${
      THEMES.map(t=>`<option value="${t.id}"${t===T?" selected":""}>${t.name}${t.from && t.from!==t.name?` (${t.from})`:""}</option>`).join("")}</select>`;
    lab.querySelector("select").addEventListener("change", e => choose(e.target.value));
    top.appendChild(lab);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountPicker); else mountPicker();
})();
