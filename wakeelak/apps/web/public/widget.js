/*
 * ودجت «وكيلك» لمواقع المحلات. التركيب:
 * <script src="https://YOUR-APP/widget.js" data-business="BUSINESS_ID" async></script>
 */
(function () {
  var s = document.currentScript || document.querySelector('script[data-business][src*="widget.js"]');
  if (!s || window.__wakeelakWidget) return;
  window.__wakeelakWidget = true;
  var id = s.getAttribute("data-business");
  var origin = new URL(s.src).origin;
  var color = s.getAttribute("data-color") || "#1240e0";
  var side = s.getAttribute("data-side") === "right" ? "right" : "left";

  var btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("aria-label", "تحدث معنا");
  btn.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>';
  btn.style.cssText = "position:fixed;bottom:20px;" + side + ":20px;width:58px;height:58px;border-radius:50%;border:0;background:" + color + ";box-shadow:0 8px 24px rgba(0,0,0,.25);cursor:pointer;z-index:2147483000;display:flex;align-items:center;justify-content:center";

  var frame = document.createElement("iframe");
  frame.src = origin + "/w/" + encodeURIComponent(id);
  frame.title = "محادثة";
  frame.style.cssText = "position:fixed;bottom:90px;" + side + ":20px;width:370px;height:560px;max-width:calc(100vw - 40px);max-height:calc(100vh - 110px);border:0;border-radius:16px;box-shadow:0 16px 48px rgba(0,0,0,.25);z-index:2147483000;display:none;background:#fff";

  btn.addEventListener("click", function () {
    var open = frame.style.display === "none";
    frame.style.display = open ? "block" : "none";
    btn.setAttribute("aria-expanded", String(open));
  });
  document.body.appendChild(frame);
  document.body.appendChild(btn);
})();
