// Added by the Wardrobe desktop app before the page's own scripts (docs/CONTRACTS.md section 8).
// 1. Tells the web app it is inside the desktop app, so it never offers a download.
// 2. Links to other sites (and window.open) become a plain navigation, which the app catches and opens in the system
//    browser. The page itself never leaves the app.
(function () {
  "use strict";
  window.__WARDROBE_DESKTOP__ = true;

  function parse(href) {
    try {
      return new URL(href, window.location.href);
    } catch (_) {
      return null;
    }
  }

  function isOutward(url) {
    return (
      url !== null &&
      url.origin !== window.location.origin &&
      (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:")
    );
  }

  // A middle click is an "auxclick", never a "click".
  ["click", "auxclick"].forEach(function (name) {
    document.addEventListener(name, follow, true);
  });

  function follow(event) {
    if (event.button !== 0 && event.button !== 1) return;
    var target = event.target;
    var link = target && target.closest ? target.closest("a[href]") : null;
    if (!link) return;
    var url = parse(link.href);
    // A web view cannot open a second window: show the page here (other sites then go to the browser).
    if (isOutward(url) || (url !== null && link.target && link.target !== "_self" && !link.hasAttribute("download"))) {
      event.preventDefault();
      window.location.assign(url.href);
    }
  }

  var nativeOpen = window.open;
  window.open = function (href, target, features) {
    var url = href === undefined || href === null ? null : parse(String(href));
    if (url !== null && (isOutward(url) || target === undefined || target === "_blank")) {
      window.location.assign(url.href);
      return null;
    }
    return nativeOpen.call(window, href, target, features);
  };
})();
