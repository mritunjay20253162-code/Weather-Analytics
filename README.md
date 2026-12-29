# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

## Light / Dark theme

The UI supports light and dark mode. Use the sun/moon button in the navbar to switch.

- The choice is saved in `localStorage` (`theme`). Until a choice is made, the app follows the OS setting.
- Colors are driven by CSS variables in `src/index.css`; `tailwind.config.js` maps the `slate-*` scale and the
  light accent shades (`sky/emerald/amber/rose/purple/indigo/fuchsia/teal` 300-400) to them, so existing classes
  like `bg-slate-900` or `text-slate-400` adapt automatically.
- Use **`text-heading`** (not `text-white`) for headline text on themed surfaces. Keep `text-white` only on solid
  colored buttons/badges.
- Charts (`AnalyticsCharts.jsx`) and the Mapbox map (`WeatherMap.jsx`) read the theme via `useTheme()`; the map
  switches between `dark-v11` and `light-v11` basemaps and keeps its position when switching.
