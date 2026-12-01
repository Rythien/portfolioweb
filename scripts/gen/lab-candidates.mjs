#!/usr/bin/env node
/**
 * Prepares the hero-crystal candidates for the /lab/crystals comparison
 * page: copies each downloaded scan (Poly Haven glTF 1k) into
 * public/lab-candidates/<id>/ and writes the three maps the page uses:
 *
 *   value.jpg   albedo as value only: greyscale, stretched to the full
 *               range (its dark detail becomes the glass's inclusions)
 *   rough.jpg   roughness (the G channel of Poly Haven's ARM map, or
 *               AmbientCG's Roughness), as is; the page scales it
 *   normal.jpg  the OpenGL normal map, as is
 *
 * AmbientCG materials (tileable, no mesh) are written the same way under
 * their own id and worn by a Poly Haven mesh (see the page's CANDIDATES).
 *
 *   node scripts/gen/lab-candidates.mjs <download dir>
 *
 * <download dir> holds ph/<id>/{<id>.gltf,<id>.bin,textures/*} and
 * acg/<id>/<id>_1K-JPG_*.jpg. The output folder is git-ignored: the scans
 * are only for comparing, not shipped.
 */
import sharp from "sharp";
import { mkdirSync, copyFileSync, readdirSync, existsSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = process.argv[2];
if (!src || !existsSync(src)) {
  console.error("usage: node scripts/gen/lab-candidates.mjs <download dir>");
  process.exit(1);
}
const OUT = resolve(root, "public", "lab-candidates");

async function maps(outDir, color, rough, roughChannel, normal) {
  mkdirSync(outDir, { recursive: true });
  await sharp(color).greyscale().normalise().jpeg({ quality: 90 }).toFile(join(outDir, "value.jpg"));
  const r = sharp(rough);
  await (roughChannel === null ? r : r.extractChannel(roughChannel)).greyscale().jpeg({ quality: 90 }).toFile(join(outDir, "rough.jpg"));
  copyFileSync(normal, join(outDir, "normal.jpg"));
}

const ph = join(src, "ph");
for (const id of existsSync(ph) ? readdirSync(ph) : []) {
  const dir = join(ph, id);
  const out = join(OUT, id);
  mkdirSync(out, { recursive: true });
  copyFileSync(join(dir, `${id}.gltf`), join(out, `${id}.gltf`));
  copyFileSync(join(dir, `${id}.bin`), join(out, `${id}.bin`));
  // The glTF names its own textures; the loader fetches them
  mkdirSync(join(out, "textures"), { recursive: true });
  for (const f of readdirSync(join(dir, "textures"))) copyFileSync(join(dir, "textures", f), join(out, "textures", f));
  const t = (k) => join(dir, "textures", `${id}_${k}_1k.jpg`);
  await maps(out, t("diff"), t("arm"), 1, t("nor_gl"));
  console.log(`ph  ${id}`);
}

const acg = join(src, "acg");
for (const id of existsSync(acg) ? readdirSync(acg) : []) {
  const t = (k) => join(acg, id, `${id}_1K-JPG_${k}.jpg`);
  await maps(join(OUT, id), t("Color"), t("Roughness"), null, t("NormalGL"));
  console.log(`acg ${id}`);
}
