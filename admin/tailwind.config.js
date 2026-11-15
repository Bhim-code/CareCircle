/** Rebuild the CSS after changing classes in index.html or app.js:  npm run build:css */
// Colours are CSS variables (src/styles.css), so dark mode swaps them in one place.
// "white" is the card surface: white in light mode, dark slate in dark mode.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
module.exports = {
  content: ['./index.html', './app.js'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: { sans: ['"Atkinson Hyperlegible"', 'system-ui', 'sans-serif'] },
      colors: {
        white: v('surface'),
        paper: v('paper'), ink: v('ink'), muted: v('muted'), rule: v('rule'),
        sage: { DEFAULT: v('sage'), dark: v('sage-dark'), soft: v('sage-soft') },
        taken: v('taken'), due: v('due'), missed: v('missed'), upcoming: v('upcoming'),
      },
    },
  },
};
