import sharp from "sharp";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");
const source = path.join(__dirname, "..", "assets", "icon-source.png");

const sizes = [16, 32, 48, 128, 256];

for (const size of sizes) {
  const output = path.join(publicDir, `icon${size}.png`);
  await sharp(source).resize(size, size).png().toFile(output);
  console.log(`Generated icon${size}.png`);
}
