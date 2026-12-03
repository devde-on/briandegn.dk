// Fold-ud-felter (FAQ, "Om billederne"): knapper med data-toggle viser/skjuler
// blokke med samme data-sc-navn.
document.addEventListener("click", function (e) {
  var btn = e.target.closest("[data-toggle]");
  if (!btn) return;
  var key = btn.getAttribute("data-toggle");
  var blocks = document.querySelectorAll('[data-sc="' + key + '"]');
  var open = blocks.length && blocks[0].style.display === "none";
  blocks.forEach(function (b) { b.style.display = open ? "contents" : "none"; });
  document.querySelectorAll('[data-toggle="' + key + '"][aria-expanded]').forEach(function (b) {
    b.setAttribute("aria-expanded", open ? "true" : "false");
  });
});
