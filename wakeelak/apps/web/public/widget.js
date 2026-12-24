/*
 * Wakeelak chat widget for business websites. Install:
 * <script src="https://YOUR-APP/widget.js" data-business="BUSINESS_ID" async></script>
 * Optional: data-lang="fi|sv|en|ar" (default: the page's <html lang>), data-side="left|right", data-color="#1240e0".
 */
(function () {
  var s = document.currentScript || document.querySelector('script[data-business][src*="widget.js"]');
  if (!s || window.__wakeelakWidget) return;
  window.__wakeelakWidget = true;
  var id = s.getAttribute("data-business");
  var origin = new URL(s.src).origin;
  var color = s.getAttribute("data-color") || "#1240e0";
  var rtl = (document.documentElement.dir || getComputedStyle(document.documentElement).direction) === "rtl";
  var side = s.getAttribute("data-side") || (rtl ? "left" : "right");
  if (side !== "left" && side !== "right") side = "right";
  var lang = (s.getAttribute("data-lang") || document.documentElement.lang || "fi").slice(0, 2).toLowerCase();
  var L = {
    fi: ["Keskustele kanssamme", "Chat"], sv: ["Chatta med oss", "Chatt"],
    en: ["Chat with us", "Chat"], ar: ["\u062a\u062d\u062f\u062b \u0645\u0639\u0646\u0627", "\u0645\u062d\u0627\u062f\u062b\u0629"]
  }[lang] || ["Chat with us", "Chat"];

  var btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("aria-label", L[0]);
  btn.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>';
  btn.style.cssText = "position:fixed;bottom:20px;" + side + ":20px;width:58px;height:58px;border-radius:50%;border:0;background:" + color + ";box-shadow:0 8px 24px rgba(0,0,0,.25);cursor:pointer;z-index:2147483000;display:flex;align-items:center;justify-content:center";

  var frame = document.createElement("iframe");
  frame.src = origin + "/w/" + encodeURIComponent(id);
  frame.title = L[1];
  frame.style.cssText = "position:fixed;bottom:90px;" + side + ":20px;width:370px;height:560px;max-width:calc(100vw - 40px);max-height:calc(100vh - 110px);border:0;border-radius:16px;box-shadow:0 16px 48px rgba(0,0,0,.25);z-index:2147483000;display:none;background:#fff";

  btn.addEventListener("click", function () {
    var open = frame.style.display === "none";
    frame.style.display = open ? "block" : "none";
    btn.setAttribute("aria-expanded", String(open));
  });
  document.body.appendChild(frame);
  document.body.appendChild(btn);
})();
