import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'

const root = fileURLToPath(new URL('./dev/component-preview', import.meta.url))

export default defineConfig(({ command, mode }) => {
  if (command !== 'serve' || mode !== 'component-preview') throw Error('Use Vite serve with --mode component-preview.')
  return {
    root,
    plugins: [react(), {
      name: 'preview-approved-brand',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          if (request.url && /^\/brand\/(symbol-(light|dark)|favicon)\.svg(?:\?|$)/.test(request.url)) {
            request.url = request.url.replace('/brand/', '/brand/a/')
          }
          next()
        })
      },
    }],
    resolve: {
      alias: [
        { find: /^(?:\.\/|\.\.\/marketplace\/)marketplaceApi$/, replacement: fileURLToPath(new URL('./dev/component-preview/marketplaceFixture.ts', import.meta.url)) },
        { find: /^(?:\.\/|(?:\.\.\/)+)lib\/supabase$/, replacement: fileURLToPath(new URL('./dev/component-preview/clubFixture.ts', import.meta.url)) },
      ],
    },
    envPrefix: 'CAMPUSLINK_COMPONENT_PREVIEW_',
    define: process.env.CAMPUSLINK_COMPONENT_PREVIEW_GOVERNANCE === 'true'
      ? {'import.meta.env.VITE_GOVERNANCE_ACCOUNTS': JSON.stringify('true')} : undefined,
    server: { host: 'localhost', port: 5188, strictPort: true, fs: { allow: [searchForWorkspaceRoot(root)] } },
  }
})
