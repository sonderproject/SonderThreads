/*
 * Surfdesk Referrals website button (https://thesurfdesk.app/referral-program).
 * Paste on any site:
 *   <a href="https://thesurfdesk.app/r/your-code" data-surfdesk-referral>Refer a friend</a>
 *   <script src="https://thesurfdesk.app/embed/referral.js" async></script>
 * It styles the link as a button and opens the referral page in a small window (or a new tab on
 * phones). Nothing is framed: the page itself stays un-embeddable. No cookies, no tracking.
 */
(function () {
  if (window.__surfdeskReferral) return;
  window.__surfdeskReferral = true;
  var ORIGIN = "https://thesurfdesk.app";
  function ready(fn) {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  }
  ready(function () {
    var links = document.querySelectorAll("a[data-surfdesk-referral]");
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var href = a.getAttribute("href") || "";
      // Only this site's referral pages.
      if (href.indexOf(ORIGIN + "/r/") !== 0) continue;
      if (!a.hasAttribute("data-unstyled")) {
        var s = a.style;
        s.display = "inline-block";
        s.padding = "12px 22px";
        s.borderRadius = "999px";
        s.background = a.getAttribute("data-color") || "#1c77b5";
        s.color = "#ffffff";
        s.font = "600 15px/1.2 system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
        s.textDecoration = "none";
        s.cursor = "pointer";
      }
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener");
      a.addEventListener("click", function (e) {
        if (window.innerWidth < 640) return; // phones: a normal new tab
        e.preventDefault();
        var w = 480, h = 760;
        var left = Math.max(0, (window.screen.width - w) / 2), top = Math.max(0, (window.screen.height - h) / 2);
        var win = window.open(this.href, "surfdesk_referral", "popup=yes,width=" + w + ",height=" + h + ",left=" + left + ",top=" + top + ",noopener");
        if (!win) window.open(this.href, "_blank", "noopener");
      });
    }
  });
})();
