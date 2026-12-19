import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const groups = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return listFiles(path)
    return entry.isFile() ? [path] : []
  }))
  return groups.flat()
}

// Identical output reuses its version instead of offering an unnecessary update.
export async function prepareOffline(outputDirectory, workerSourcePath) {
  const source = await readFile(workerSourcePath, 'utf8')
  const files = (await listFiles(outputDirectory))
    .filter((file) => relative(outputDirectory, file) !== 'sw.js')
    .sort()
  const version = createHash('sha256').update(source)
  const assets = []

  for (const file of files) {
    const path = relative(outputDirectory, file)
      .split(sep).map(encodeURIComponent).join('/')
    const contents = await readFile(file)
    const digest = createHash('sha256').update(contents).digest('base64')
    assets.push({ path, integrity: `sha256-${digest}` })
    version.update(JSON.stringify([path, digest]))
  }

  if (!assets.some((asset) => asset.path === 'index.html')) {
    throw new Error('Cannot prepare offline access without dist/index.html')
  }

  const config = { buildId: version.digest('hex').slice(0, 20), assets }
  await writeFile(
    join(outputDirectory, 'sw.js'),
    `self.__TIME2PLAN_OFFLINE__ = ${JSON.stringify(config)};\n${source}`,
  )
  return config
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = await prepareOffline(
    fileURLToPath(new URL('../dist/', import.meta.url)),
    fileURLToPath(new URL('../public/sw.js', import.meta.url)),
  )
  console.log(`Prepared offline caching for ${config.assets.length} files (${config.buildId})`)
}
