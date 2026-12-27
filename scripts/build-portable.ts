import {mkdirSync, renameSync, rmSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const serverDir = path.join(root, 'portable', 'dsh-context', 'server')
const tempDir = path.join(root, '.tmp', `portable-build-${Date.now()}`)
mkdirSync(serverDir, {recursive: true})
mkdirSync(tempDir, {recursive: true})
const result = await Bun.build({entrypoints: [path.join(root, 'scripts', 'portable', 'entry.ts')], outdir: tempDir, naming: 'index.mjs', target: 'node', format: 'esm', minify: false})
if (!result.success) {
  console.error(result.logs)
  process.exit(1)
}
renameSync(path.join(tempDir, 'index.mjs'), path.join(serverDir, 'index.mjs'))
rmSync(tempDir, {recursive: true, force: true})
console.log('built portable MCP server -> portable/dsh-context/server/index.mjs')
