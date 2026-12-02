// Photo lightbox. Without JavaScript each picture is a plain link to the larger image.
(function () {
  var dlg = document.getElementById("lightbox");
  var links = Array.prototype.slice.call(document.querySelectorAll(".photo-link"));
  if (!dlg || !links.length || typeof dlg.showModal !== "function") return;
  var img = document.getElementById("lb-img");
  var cap = document.getElementById("lb-caption");
  var date = document.getElementById("lb-date");
  var idx = 0;
  var opener = null;

  function show(i) {
    idx = (i + links.length) % links.length;
    var a = links[idx];
    img.removeAttribute("src");
    img.width = a.dataset.w; img.height = a.dataset.h;
    img.src = a.dataset.full;
    img.alt = a.dataset.alt || "";
    cap.textContent = a.dataset.caption || "";
    date.textContent = a.dataset.date || "";
    // preload neighbours
    [idx - 1, idx + 1].forEach(function (n) { var l = links[(n + links.length) % links.length]; (new Image()).src = l.dataset.full; });
  }
  links.forEach(function (a, i) {
    a.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault(); opener = a; show(i); dlg.showModal();
    });
  });
  dlg.querySelector(".lb-prev").addEventListener("click", function () { show(idx - 1); });
  dlg.querySelector(".lb-next").addEventListener("click", function () { show(idx + 1); });
  dlg.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") { show(idx - 1); } else if (e.key === "ArrowRight") { show(idx + 1); }
  });
  // click on the dark backdrop closes
  dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", function () { if (opener) opener.focus(); });
})();
