// The face's mouth is drawn from docs/js/art.js filterDb (closed-form responses in JS).
// For the paper: evaluate those curves on the frequencies tools/paper_measure.cpp measured
// the core at, so the two can be compared.  node tools/paper_mouth.mjs build/paper/measure.json
import {readFileSync} from "node:fs";
// art.js is a browser module; stub the few browser globals it touches at load time.
Object.assign(globalThis, {matchMedia: () => ({matches: false}), requestAnimationFrame: () => 0,
  IntersectionObserver: class { observe() {} }, document: {addEventListener() {}, querySelectorAll: () => []}});
globalThis.window = globalThis;
const {filterDb} = await import("../docs/js/art.js");
const m = JSON.parse(readFileSync(process.argv[2], "utf8"));
const models = {"2-pole": "2pole", ladder: "ladder", "svf lp": "lp", "svf hp": "hp", "svf bp": "bp",
  "svf notch": "notch", comb: "comb", "formant a": "formant", "formant i": "formant"};
const out = {freqs: m.freqs, curves: {}};
for (const [name, r] of Object.entries(m.responses))
  out.curves[name] = m.freqs.map(f => +filterDb(f, r.fc, r.res, models[name]).toFixed(2));
out.comb_linear = m.comb_linear.freqs.map(f => +filterDb(f, 200, 20, "comb").toFixed(2));
console.log(JSON.stringify(out));
