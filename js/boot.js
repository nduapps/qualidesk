/* QualiDesk – offline indicator and service worker registration. */
// offline indicator
function netState() { document.getElementById('offline').hidden = navigator.onLine; }
addEventListener('online', netState); addEventListener('offline', netState); netState();

// service worker: offline use and the "New version available" banner
if ('serviceWorker' in navigator) {
  var hadController = !!navigator.serviceWorker.controller; // false on the very first visit
  addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      function offer(worker) {
        var bar = document.getElementById('update');
        bar.hidden = false;
        document.getElementById('update-btn').onclick = function () { worker.postMessage('skipWaiting'); };
      }
      if (reg.waiting && hadController) offer(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' && hadController) offer(w);
        });
      });
      setInterval(function () { reg.update().catch(function () {}); }, 60 * 60 * 1000);
    }).catch(function (e) { console.warn('Service worker not registered', e); });
    var reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  });
}
