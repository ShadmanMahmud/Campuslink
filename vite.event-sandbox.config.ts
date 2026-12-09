import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./dev/event-sandbox', import.meta.url))
export default defineConfig(({ command, mode }) => {
  if (command !== 'serve' || mode !== 'event-sandbox') throw Error('Use Vite serve with --mode event-sandbox.')
  return {
    root,
    envPrefix: 'CAMPUSLINK_SANDBOX_',
    plugins: [react(), {
      name: 'campuslink-local-event-sandbox',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] === '/dev/event-sandbox') request.url = '/index.html'
          next()
        })
      },
    }],
    server: { host: 'localhost', port: 5173, strictPort: true, fs: { allow: [searchForWorkspaceRoot(root)] } },
  }
})
