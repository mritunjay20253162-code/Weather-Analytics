/** @type {import('tailwindcss').Config} */

// Colors that follow the active theme. Each one is backed by a CSS variable
// (defined in src/index.css) holding space-separated RGB channels, so Tailwind
// opacity modifiers such as `bg-slate-900/70` keep working in both themes.
const themed = (name, shades) =>
  Object.fromEntries(
    shades.map((shade) => [shade, `rgb(var(--${name}-${shade}) / <alpha-value>)`])
  )

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  // The theme is applied by adding/removing the `dark` class on <html>
  // (see src/context/ThemeContext.jsx). This also enables `dark:` variants.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // The whole UI is built on the slate scale, so the scale itself flips
        // between themes (950 = page background, 100 = primary text in dark).
        slate: themed('slate', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]),

        // Accent text shades (300/400) are tuned for dark backgrounds; in light
        // mode they map to darker shades so they stay readable on white.
        sky: themed('sky', [300, 400]),
        emerald: themed('emerald', [300, 400]),
        amber: themed('amber', [200, 300, 400]),
        rose: themed('rose', [100, 200, 300, 400]),
        purple: themed('purple', [300, 400]),
        indigo: themed('indigo', [300, 400]),
        fuchsia: themed('fuchsia', [300, 400]),
        teal: themed('teal', [300, 400]),

        // Headline / high-emphasis text: white in dark mode, near-black in light.
        // Use this instead of `text-white` for anything that sits on a themed surface.
        // (Keep `text-white` on solid colored buttons / gradient badges.)
        heading: 'rgb(var(--heading) / <alpha-value>)',
      },
    },
  },
  plugins: [],
}
