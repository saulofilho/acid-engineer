// Made by pwa-kit. Keeps the app in the browser, so it installs and opens without internet.
// Stays out of the way on localhost; add ?sw to the address to turn it on there.
(() => {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && !new URLSearchParams(location.search).has("sw");
  if (local || !navigator.serviceWorker) return;
  navigator.serviceWorker.register(new URL("sw.js", document.currentScript.src), { updateViaCache: "none" }).catch(() => {});
})();
