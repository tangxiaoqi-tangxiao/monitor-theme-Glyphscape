// Runs before the page is painted, so a visitor in the dark palette never sees
// a frame of the light one. The same decision src/App.tsx makes once it is up:
// the visitor's own choice ("appearance": light | dark | system, the key Komari
// themes share), else the operator's default as this browser last saw it, else
// the system's.
(function () {
  var system = matchMedia("(prefers-color-scheme: dark)").matches;
  var dark = system;
  try {
    var saved = localStorage.getItem("appearance");
    var mode = localStorage.getItem("inkpond:mode");
    dark = saved === "light" ? false : saved === "dark" ? true : (mode === "dark" || (mode !== "light" && system));
  } catch (e) {
    // Storage is switched off for the site: the system's answer stands.
  }
  if (dark) document.documentElement.classList.add("dark");
  // The scene's palette likewise: the visitor's choice when shown, else the
  // operator's default as this browser last saw it, else the koi pond's.
  try {
    var sitePondOff = false;
    try {
      var cfg = localStorage.getItem("inkpond:config");
      sitePondOff = !!cfg && JSON.parse(cfg).pond === false;
    } catch (e) {}
    var pond = localStorage.getItem("inkpond:pond");
    var scene = localStorage.getItem("inkpond:scene") || localStorage.getItem("inkpond:scene-site");
    if (!sitePondOff && pond !== "off" && scene === "wraith") document.documentElement.classList.add("wraith");
  } catch (e) {
    // Storage is switched off for the site: the pond's palette stands.
  }
})();
