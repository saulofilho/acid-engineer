// Made by pwa-kit/build.mjs: do not edit by hand. Run it again after adding, removing or renaming files.
// Online, the site always wins and the stored copy is refreshed. Offline, or when a page takes over 4 s, the stored copy opens.
const PREFIX = "acid-engineer-offline-", CACHE = PREFIX + "570d6bd70342";
const FILES = [
 "css/site.css",
 "favicon.svg",
 "fonts/archivo-400_900-latin-ext.woff2",
 "fonts/archivo-400_900-latin.woff2",
 "fonts/archivo.css",
 "fonts/c64.css",
 "fonts/caipora.css",
 "fonts/chakra-petch-500-latin-ext.woff2",
 "fonts/chakra-petch-500-latin.woff2",
 "fonts/chakra-petch-500-thai.woff2",
 "fonts/chakra-petch-700-latin-ext.woff2",
 "fonts/chakra-petch-700-latin.woff2",
 "fonts/chakra-petch-700-thai.woff2",
 "fonts/courier-prime-400-italic-latin-ext.woff2",
 "fonts/courier-prime-400-italic-latin.woff2",
 "fonts/courier-prime-400-latin-ext.woff2",
 "fonts/courier-prime-400-latin.woff2",
 "fonts/courier-prime-700-latin-ext.woff2",
 "fonts/courier-prime-700-latin.woff2",
 "fonts/courier.css",
 "fonts/cyber.css",
 "fonts/dos.css",
 "fonts/ega.css",
 "fonts/ibm-plex-mono-400-latin-ext.woff2",
 "fonts/ibm-plex-mono-400-latin.woff2",
 "fonts/ibm-plex-mono-500-latin-ext.woff2",
 "fonts/ibm-plex-mono-500-latin.woff2",
 "fonts/ibm-plex-mono-700-latin-ext.woff2",
 "fonts/ibm-plex-mono-700-latin.woff2",
 "fonts/matrix.css",
 "fonts/newsreader-400_700-latin-ext.woff2",
 "fonts/newsreader-400_700-latin.woff2",
 "fonts/plex.css",
 "fonts/press-start-2p-400-latin-ext.woff2",
 "fonts/press-start-2p-400-latin.woff2",
 "fonts/share-tech-mono-400-latin.woff2",
 "fonts/silkscreen-400-latin-ext.woff2",
 "fonts/silkscreen-400-latin.woff2",
 "fonts/silkscreen-700-latin-ext.woff2",
 "fonts/silkscreen-700-latin.woff2",
 "fonts/space-mono-400-latin-ext.woff2",
 "fonts/space-mono-400-latin.woff2",
 "fonts/space-mono-700-latin-ext.woff2",
 "fonts/space-mono-700-latin.woff2",
 "fonts/vt323-400-latin-ext.woff2",
 "fonts/vt323-400-latin.woff2",
 "how/",
 "icons/180.png",
 "icons/192.png",
 "icons/512.png",
 "icons/mask.png",
 "img/apple-touch-icon.png",
 "./",
 "js/art.js",
 "js/engine-plugin.js",
 "js/engine-wasm.js",
 "js/engine.js",
 "js/how.js",
 "js/params.json",
 "js/play.js",
 "js/sound.js",
 "js/themes.js",
 "js/tour.js",
 "js/worklet.js",
 "manifest.webmanifest",
 "play/",
 "presets/acid-rain.json",
 "presets/arp-rise.json",
 "presets/bell-bar.json",
 "presets/bent-lead.json",
 "presets/bitstorm.json",
 "presets/chance-walk.json",
 "presets/chorus-lead.json",
 "presets/clavinet-funk.json",
 "presets/comb-pipe.json",
 "presets/comb-pluck.json",
 "presets/corroded.json",
 "presets/crushed-lead.json",
 "presets/dark-matter.json",
 "presets/deep-dub.json",
 "presets/drone.json",
 "presets/echo-lead.json",
 "presets/fold-bass.json",
 "presets/glass-pad.json",
 "presets/grain-cloud.json",
 "presets/granular-wind.json",
 "presets/growl.json",
 "presets/harmonic-keys.json",
 "presets/harmonic-whistle.json",
 "presets/hollow-point.json",
 "presets/ice-field.json",
 "presets/index.json",
 "presets/init.json",
 "presets/late-shift.json",
 "presets/macro-morph.json",
 "presets/marimba.json",
 "presets/night-bus.json",
 "presets/pluck-bass.json",
 "presets/pressure-pad.json",
 "presets/ratchet-pluck.json",
 "presets/ratchet-run.json",
 "presets/ring-out.json",
 "presets/rubber-line.json",
 "presets/screamer.json",
 "presets/slow-burn.json",
 "presets/space-echo.json",
 "presets/squelch.json",
 "presets/steel-drum.json",
 "presets/step-talk.json",
 "presets/stretched-strings.json",
 "presets/sub-floor.json",
 "presets/swing-funk.json",
 "presets/sync-scream.json",
 "presets/talking-acid.json",
 "presets/tin-can.json",
 "presets/vibrato-saw.json",
 "presets/vowel-choir.json",
 "presets/vowel-lead.json",
 "presets/warm-room.json",
 "pwa.js",
 "wasm/acid-engineer.wasm"
];
const ours = new Set(FILES.map((f) => new URL(f, self.registration.scope).href));
const stored = new Set(); // pages opened from the stored copy keep using it, so two versions never mix

self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE)
  .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
  .then(() => self.skipWaiting())));

// Other projects share this address: only delete old copies of this one.
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
  .then(() => self.clients.claim())));

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url), key = u.origin + u.pathname.replace(/index\.html$/, "");
  if (e.request.method === "GET" && ours.has(key)) e.respondWith(answer(e, key));
});

async function answer(e, key) {
  const cache = await caches.open(CACHE), copy = () => cache.match(key, { ignoreVary: true });
  if (stored.has(e.clientId)) { const r = await copy(); if (r) return r; }
  const net = fetch(e.request).then((r) => {
    if (r.status === 200) { const c = r.clone(); e.waitUntil(cache.put(key, c).catch(() => {})); }
    return r;
  });
  const page = e.request.mode === "navigate";
  try {
    return await (page ? Promise.race([net, new Promise((_, no) => setTimeout(no, 4000, new Error("slow")))]) : net);
  } catch (err) {
    const r = await copy();
    if (!r) return net;
    net.catch(() => {});
    if (page && e.resultingClientId) stored.add(e.resultingClientId);
    return r;
  }
}
