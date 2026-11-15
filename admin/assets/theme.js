// Runs before the page draws, so dark mode never flashes white first.
// The choice is kept in this browser (cc.theme); without one, the computer's setting is used.
(function () {
  var dark = false;
  try {
    var saved = localStorage.getItem('cc.theme');
    dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch (e) { /* storage blocked: light */ }
  if (dark) document.documentElement.classList.add('dark');
}());
