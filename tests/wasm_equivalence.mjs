// Equivalence test: render Squelch with the WASM core and compare it with
// the native render in out/squelch.wav (run `make test` first).
// Bit-identical output is not expected; audible differences must be zero.
import {readFileSync} from "node:fs";

const SR = 48000;
const squelch = [[0,1,1,0],[0,1,0,0],[12,1,0,1],[0,1,0,0],[3,1,0,0],[0,0,0,0],[15,1,1,0],[10,1,0,1],
                 [12,1,0,0],[7,1,0,0],[0,0,0,0],[0,1,1,0],[5,1,0,1],[3,1,0,0],[12,1,1,0],[10,1,0,0]];

const {instance} = await WebAssembly.instantiate(readFileSync("docs/wasm/acid-engineer.wasm"), {});
const x = instance.exports;
x._initialize?.();
x.ae_init(SR);
squelch.forEach(([n,g,a,s], i) => x.ae_set_step(i, n, g, a, s));
x.ae_process(1024); x.ae_process(1024); x.ae_process(1024); x.ae_process(1024); // the native test renders 4096 silent samples first
x.ae_play();
const total = Math.floor(SR*60/128*16), wasm = new Float32Array(total);
for (let pos = 0; pos < total; pos += 128){
  const n = Math.min(128, total-pos);
  x.ae_process(n);
  wasm.set(new Float32Array(x.memory.buffer, x.ae_buffer(), n), pos);
}

const wav = readFileSync("out/squelch.wav");
const native = new Int16Array(wav.buffer, wav.byteOffset+44, (wav.length-44)/2);
let errSum = 0, sigSum = 0, maxErr = 0;
for (let i = 0; i < total; i++){
  const q = Math.round(Math.max(-1, Math.min(1, wasm[i]))*32767)/32767, nv = native[i]/32767, e = q-nv;
  errSum += e*e; sigSum += nv*nv; maxErr = Math.max(maxErr, Math.abs(e));
}
const snr = 10*Math.log10(sigSum/Math.max(errSum, 1e-20));
const ok = snr > 90 || maxErr <= 2/32767;
console.log(`${ok?"ok:  ":"FAIL:"} WASM vs native, max error ${maxErr.toExponential(2)}, SNR ${snr === Infinity ? "inf" : snr.toFixed(1)+" dB"}`);
process.exit(ok ? 0 : 1);
