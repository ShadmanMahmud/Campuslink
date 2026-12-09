import { readFile, access, mkdtemp, writeFile } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { transformWithOxc } from 'vite'
const require = createRequire(import.meta.url)
const generated = new Set()
process.once('exit',()=>{for(const directory of generated){
  // Remove only this loader's own disposable output, never source/workspace files.
  if(path.dirname(directory)===path.resolve(tmpdir())&&path.basename(directory).startsWith('campuslink-ui-test-')){
    try{rmSync(directory,{recursive:true,force:true})}catch{/* Windows may retain an imported module until process exit. */}
  }
}})

// Real TS/TSX modules with isolated Supabase mocks; no environment files/network.
// File URLs avoid exponentially embedding shared dependencies into nested data URLs.
export function frontendLoader(overrides = {}) {
  const modules = new Map()
  const directory = mkdtemp(path.join(tmpdir(),'campuslink-ui-test-')).then(value=>{generated.add(value);return value})
  let sequence=0
  async function compile(file) {
    file = path.resolve(file)
    if (modules.has(file)) return modules.get(file)
    const output=path.join(await directory,`${sequence++}.mjs`),url=pathToFileURL(output).href
    modules.set(file,url)
    const normalized = file.replaceAll('\\', '/')
    const override = Object.entries(overrides).find(([suffix]) => normalized.endsWith(suffix))
    if (override) { await writeFile(output,override[1]);return url }
    let code = (await transformWithOxc(await readFile(file, 'utf8'), file, { jsx: { runtime: 'automatic' } })).code
    code = code.replace(/^import\s+["'][^"']+\.css["'];?\s*$/gm, '')
    const dependencies = [...code.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)].map(m => m[1])
    for (const dependency of new Set(dependencies)) {
      let replacement
      if (dependency.startsWith('.')) {
        const resolved = path.resolve(path.dirname(file), dependency)
        let target
        for (const extension of ['', '.ts', '.tsx']) {
          try { await access(resolved + extension); target = resolved + extension; break } catch { /* try next extension */ }
        }
        if (!target) throw Error(`Missing test module: ${resolved}`)
        replacement = await compile(target)
      } else replacement = pathToFileURL(require.resolve(dependency)).href
      code = code.replaceAll(JSON.stringify(dependency), JSON.stringify(replacement))
    }
    await writeFile(output,code)
    return url
  }
  return compile
}
