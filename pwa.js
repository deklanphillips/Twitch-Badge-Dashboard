// PWA install + web-push (OneSignal).
//
// The App ID is public/safe to commit; the REST API key is NOT — it lives only
// as a GitHub secret used by the data workflow to send pushes.
var ONESIGNAL_APP_ID = "04dcaa9b-4ff8-4075-b015-7999b9f86e03";

(function () {
  var installBtn = document.getElementById("installBtn");
  var notifyBtn = document.getElementById("notifyBtn");
  var installHint = document.getElementById("installHint");

  var isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  var isiOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  // On iPhone, push notifications only work once the site is INSTALLED to the
  // home screen (Apple's rule). So:
  //   - not installed  -> guide them to Install first
  //   - installed / non-iOS -> offer notifications directly
  var pushUsableHere = isStandalone || !isiOS;

  // ---------- Install button ----------
  // Show only when not already installed. Hidden entirely once installed.
  if (installBtn && !isStandalone) {
    var deferred = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferred = e;
      installBtn.hidden = false;
    });
    window.addEventListener("appinstalled", function () {
      installBtn.hidden = true;
    });
    // iOS has no install prompt event — always offer the button there.
    if (isiOS) installBtn.hidden = false;

    installBtn.addEventListener("click", function () {
      if (deferred) {
        deferred.prompt();
        deferred.userChoice.finally(function () {
          deferred = null;
          installBtn.hidden = true;
        });
      } else if (isiOS && installHint) {
        installHint.hidden = !installHint.hidden;
      }
    });
  }

  // ---------- Push (OneSignal) ----------
  // The OneSignal SDK is loaded only when it's needed: for visitors who already
  // allowed notifications (to keep their subscription healthy) or the moment
  // someone taps "Get Live Alerts". Everyone else loads nothing from OneSignal,
  // so no third-party storage happens before a visitor opts in.
  var permission = "Notification" in window ? Notification.permission : "unsupported";
  var oneSignalReady = null;

  function loadOneSignal() {
    if (oneSignalReady) return oneSignalReady;
    oneSignalReady = new Promise(function (resolve) {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async function (OneSignal) {
        await OneSignal.init({
          appId: ONESIGNAL_APP_ID,
          safari_web_id: "web.onesignal.auto.6a162863-2269-421e-a6d3-46e81aa6d2f4",
          allowLocalhostAsSecureOrigin: true,
        });
        resolve(OneSignal);
      });
      var s = document.createElement("script");
      s.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
      s.defer = true;
      document.head.appendChild(s);
    });
    return oneSignalReady;
  }

  if (permission === "granted") {
    // Already subscribed: OneSignal's worker (which also does offline caching)
    // stays in charge. Load the SDK quietly in the background.
    loadOneSignal();
  } else if ("serviceWorker" in navigator) {
    // Not subscribed: our own caching-only worker keeps the PWA installable
    // and offline-capable without involving OneSignal.
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    });
  }

  if (notifyBtn) {
    // Offer alerts only where push works and the visitor hasn't decided yet.
    notifyBtn.hidden = !pushUsableHere || permission !== "default";
    notifyBtn.addEventListener("click", async function () {
      notifyBtn.disabled = true;
      var OneSignal = await loadOneSignal();
      await OneSignal.Notifications.requestPermission();
      try { await OneSignal.User.PushSubscription.optIn(); } catch (e) {}
      notifyBtn.hidden = OneSignal.Notifications.permission === true;
      notifyBtn.disabled = false;
    });
  }
})();

// ---- Chrome extension card (homepage) ----
// Hidden until the extension is approved on the Chrome Web Store: flip
// EXTENSION_LIVE to true then. Before that, add ?preview=extension to the
// homepage URL to see the card. It only shows on desktop Chromium browsers
// (Chrome, Edge, Brave, Opera), since that's where the extension can install.
(function () {
  var EXTENSION_LIVE = false;
  var card = document.getElementById("extensionCard");
  if (!card) return;
  var preview = /[?&]preview=extension\b/.test(window.location.search);
  var ua = window.navigator.userAgent;
  var isChromium = /Chrome\//.test(ua) || /Edg\//.test(ua);
  var isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if ((EXTENSION_LIVE || preview) && isChromium && !isMobile) card.hidden = false;
})();
