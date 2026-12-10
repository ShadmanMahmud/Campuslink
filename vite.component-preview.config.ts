import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'

const root = fileURLToPath(new URL('./dev/component-preview', import.meta.url))

export default defineConfig(({ command, mode }) => {
  if (command !== 'serve' || mode !== 'component-preview') throw Error('Use Vite serve with --mode component-preview.')
  return {
    root,
    plugins: [react()],
    resolve: {
      alias: [
        { find: /^\.\/marketplaceApi$/, replacement: fileURLToPath(new URL('./dev/component-preview/marketplaceFixture.ts', import.meta.url)) },
        { find: /^(?:\.\.\/)+lib\/supabase$/, replacement: fileURLToPath(new URL('./dev/component-preview/clubFixture.ts', import.meta.url)) },
      ],
    },
    envPrefix: 'CAMPUSLINK_COMPONENT_PREVIEW_',
    server: { host: 'localhost', port: 5188, strictPort: true, fs: { allow: [searchForWorkspaceRoot(root)] } },
  }
})
