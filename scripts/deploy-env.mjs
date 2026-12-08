import { Client } from 'basic-ftp'
import { existsSync } from 'node:fs'
import { loadEnv } from './env.mjs'
import { migrateLegacyRemoteFolder } from './ftp-legacy.mjs'

const deployEnv = loadEnv('.env.deploy')
const host = deployEnv.FTP_HOST || ''
const user = deployEnv.FTP_USER || ''
const password = deployEnv.FTP_PASSWORD || ''
const remote = deployEnv.FTP_REMOTE_DIR || ''

if (!host || !user || !password || !remote) {
  console.error(
    'Missing FTP settings. Copy .env.deploy.example to .env.deploy and fill in the server login.'
  )
  process.exit(1)
}

if (!existsSync('.env')) {
  console.error('Missing .env — create it from .env.example before uploading secrets.')
  process.exit(1)
}

const secure = (() => {
  const raw = (deployEnv.FTP_SECURE || 'false').trim().toLowerCase()
  if (raw === 'false' || raw === '') return false
  if (raw === 'true' || raw === 'explicit') return true
  if (raw === 'implicit') return 'implicit'
  return false
})()

const access = {
  host,
  user,
  password,
  port: Number(deployEnv.FTP_PORT || 21),
  secure,
}

if (secure) {
  const rejectUnauthorized = (deployEnv.FTP_TLS_REJECT_UNAUTHORIZED || 'true').trim().toLowerCase()
  if (rejectUnauthorized === 'false') {
    access.secureOptions = { rejectUnauthorized: false }
  }
}

const client = new Client(30_000)
try {
  try {
    await client.access(access)
  } catch (error) {
    if (error?.code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
      console.error(
        `FTP TLS certificate does not match FTP_HOST (${host}). Use the hostname on the certificate, or set FTP_TLS_REJECT_UNAUTHORIZED=false in .env.deploy for shared hosting.`
      )
      process.exit(1)
    }
    throw error
  }
  await migrateLegacyRemoteFolder(client, remote)
  await client.ensureDir(remote)
  // ensureDir leaves the client inside the remote folder, so upload by basename only.
  await client.uploadFrom('.env', '.env')
  console.log(`Uploaded .env to ${await client.pwd()}`)
} finally {
  client.close()
}
