# CampusLink

CampusLink is a university community homepage built with React, TypeScript, and Vite. The navigation links jump to on-page placeholders for Marketplace, Events, Academic Forums, and Messages.

## Run locally

Install a [Node.js version supported by Vite](https://vite.dev/guide/#scaffolding-your-first-vite-project). From the project folder, run:

```sh
npm install
npm run dev
```

Open the local URL printed by Vite, usually http://localhost:5173.

Run `npm run build` to type-check and create a production build in `dist/`. Run `npm run preview` to serve that build locally.

## Project files

- `src/App.tsx` defines the homepage, navigation, and feature placeholders.
- `src/App.css` handles the homepage layout and responsive styling.
- `src/index.css` defines shared typography, colors, and keyboard focus styles.
- `index.html` provides the page metadata and loads `src/main.tsx`, which mounts React.
- `vite.config.ts` configures Vite’s React plugin, and the `tsconfig*.json` files configure TypeScript.
- `package.json` lists scripts and dependencies, and `package-lock.json` records the installed dependency versions.

This first version is frontend-only. PWA installation can be added later with a web app manifest and icons, with a service worker for offline behavior.
