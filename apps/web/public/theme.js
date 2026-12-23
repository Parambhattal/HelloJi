// Runs before the first paint so the page never flashes the wrong theme.
(function () {
  try {
    var t = (JSON.parse(localStorage.getItem("hj-ui") || "{}").state || {}).theme || "dark";
    if (t === "system") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.classList.toggle("dark", t === "dark");
  } catch (e) {}
})();
