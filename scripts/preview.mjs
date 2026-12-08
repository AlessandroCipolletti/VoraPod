import { spawn, spawnSync } from 'node:child_process'
import { loadEnv } from './env.mjs'

const fileEnv = loadEnv()
const build = spawnSync('node', ['scripts/build.mjs'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    ...fileEnv,
    VITE_BASE_PATH: '/',
    VORAPOD_OUT_DIR: 'dist-preview',
  },
})

if (build.status !== 0) process.exit(build.status ?? 1)

const env = {
  ...process.env,
  ...fileEnv,
  APP_BASE_PATH: '/',
}

console.log('Preview at http://127.0.0.1:4173/')
const php = spawn(
  'php',
  ['-S', '127.0.0.1:4173', '-t', 'dist-preview', 'scripts/php-router.php'],
  { env, stdio: 'inherit' },
)

php.on('exit', (code) => process.exit(code ?? 0))
process.on('SIGINT', () => {
  php.kill('SIGTERM')
  process.exit(0)
})
