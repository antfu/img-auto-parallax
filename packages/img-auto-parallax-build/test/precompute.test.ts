import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { precompute } from '../src/node'

it('reports conflicting inputs before generating or replacing any maps', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'parallax-depth-'))
  try {
    await Promise.all([
      'a.jpg',
      'photo.jpg',
      'photo.png',
      'photo.depth.png',
    ].map(file => writeFile(join(cwd, file), 'original')))
    await expect(precompute('*.{jpg,png}', { cwd, force: true }))
      .rejects
      .toThrow(/"photo\.(?:jpg|png)" and "photo\.(?:jpg|png)" both generate "photo\.depth\.png"/)
    expect(await readFile(join(cwd, 'photo.depth.png'), 'utf8')).toBe('original')
  }
  finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it('normalizes NFD and NFC Unicode filenames to the same cache key and output path', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'parallax-unicode-'))
  try {
    const nfcName = 'الأقصى.jpg'.normalize('NFC')
    const nfdName = 'الأقصى.jpg'.normalize('NFD')
    const nfcDepth = 'الأقصى.depth.png'.normalize('NFC')
    const cacheFile = join(cwd, 'cache.json')
    const hash = `v3:depth-anything-v2-small-q4f16.onnx:518:model:128:${createHash('sha256').update('img').digest('hex').slice(0, 16)}`
    await writeFile(join(cwd, nfcName), 'img')
    await writeFile(join(cwd, nfcDepth), 'depth')
    await writeFile(cacheFile, JSON.stringify({ [nfcName]: hash }))
    const res = await precompute([nfcName, nfdName], { cwd, cacheFile })
    expect(res.generated).toEqual([])
    expect(res.cached).toEqual([
      join(cwd.normalize('NFC'), nfcDepth),
    ])
  }
  finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
