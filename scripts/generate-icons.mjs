import sharp from 'sharp'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const publicDir = resolve(__dirname, '../public')

const sizes = [16, 32, 48, 128]

// Blue color: #2563eb
const r = 0x25
const g = 0x63
const b = 0xeb

for (const size of sizes) {
  const pixels = Buffer.alloc(size * size * 3)
  for (let i = 0; i < size * size; i++) {
    pixels[i * 3] = r
    pixels[i * 3 + 1] = g
    pixels[i * 3 + 2] = b
  }

  await sharp(pixels, {
    raw: { width: size, height: size, channels: 3 },
  })
    .png()
    .toFile(resolve(publicDir, `icon${size}.png`))

  console.log(`Generated icon${size}.png`)
}

console.log('All icons generated successfully.')
