/** One-time FairPod → VoraPod rename for the remote deploy folder. */

export const CURRENT_REMOTE_FOLDER = 'VoraPod'
export const LEGACY_REMOTE_FOLDER = 'FairPod'

/**
 * If FTP_REMOTE_DIR ends with VoraPod and only FairPod exists on the server,
 * rename that directory in place so data/, .env, and ffmpeg/ move with it.
 * Always restores the FTP working directory so later ensureDir(remoteDir) stays correct.
 */
export async function migrateLegacyRemoteFolder(client, remoteDir) {
  const absolute = remoteDir.startsWith('/')
  const parts = remoteDir.replace(/\\/g, '/').split('/').filter(Boolean)
  if (parts.length === 0) return
  if (parts[parts.length - 1] !== CURRENT_REMOTE_FOLDER) return

  const parentParts = parts.slice(0, -1)
  const parent =
    parentParts.length === 0 ? (absolute ? '/' : '.') : `${absolute ? '/' : ''}${parentParts.join('/')}`

  const home = await client.pwd()
  try {
    try {
      await client.cd(parent)
    } catch {
      return
    }

    const entries = (await client.list()).filter(
      (entry) => entry.name && entry.name !== '.' && entry.name !== '..',
    )
    const hasCurrent = entries.some(
      (entry) => entry.name === CURRENT_REMOTE_FOLDER && entry.isDirectory,
    )
    const hasLegacy = entries.some(
      (entry) => entry.name === LEGACY_REMOTE_FOLDER && entry.isDirectory,
    )

    if (hasCurrent || !hasLegacy) return

    console.log(`Renaming remote ${LEGACY_REMOTE_FOLDER}/ → ${CURRENT_REMOTE_FOLDER}/`)
    await client.rename(LEGACY_REMOTE_FOLDER, CURRENT_REMOTE_FOLDER)
  } finally {
    await client.cd(home)
  }
}
