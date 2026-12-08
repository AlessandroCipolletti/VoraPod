import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { loadEnv, normalizeBase } from './env.mjs'
import { renderHtaccess, renderUserIni } from './htaccess.mjs'

spawnSync('node', ['scripts/copy-ffmpeg.mjs'], { stdio: 'inherit' })

const fileEnv = loadEnv()
const base = normalizeBase(process.env.VITE_BASE_PATH || fileEnv.VITE_BASE_PATH || '/vorapod/')
const outDir = process.env.VORAPOD_OUT_DIR || process.env.FAIRPOD_OUT_DIR || 'dist'

rmSync(outDir, { recursive: true, force: true })

const result = spawnSync('npx', ['vite', 'build', '--outDir', outDir], {
  stdio: 'inherit',
  env: { ...process.env, ...fileEnv, VITE_BASE_PATH: base },
})

if (result.status !== 0) {
  process.exit(result.status ?? 1)
}

cpSync('api', `${outDir}/api`, { recursive: true })
mkdirSync(`${outDir}/data`, { recursive: true })
writeFileSync(`${outDir}/data/.gitkeep`, '')
writeFileSync(`${outDir}/.htaccess`, renderHtaccess(base))
writeFileSync(`${outDir}/.user.ini`, renderUserIni())
writeFileSync(`${outDir}/api/.user.ini`, renderUserIni())

console.log(`Built ${outDir} with base ${base}`)
