// Copies cached case JSON, GeoJSON and PNG assets from ../cases/ into web/public/cases/
// during build so the audit desk can replay them without a running backend.
// Preserves prebuilt dossier.pdf and rti.txt files in web/public/cases/<slug>/.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(scriptDir, "..");
const casesDir = path.resolve(webDir, "..", "cases");
const outDir = path.resolve(webDir, "public", "cases");

if (!existsSync(casesDir)) {
  if (!existsSync(path.join(outDir, "index.json"))) {
    throw new Error("Neither ../cases nor pre-copied web/public/cases/index.json exists.");
  }
  console.log("copy-cases: ../cases not present; using committed web/public/cases/");
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const manifest = [];

for (const area of readdirSync(casesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  if (!area.isDirectory()) continue;
  const areaPath = path.join(casesDir, area.name);
  for (const entry of readdirSync(areaPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const src = path.join(areaPath, entry.name);
    const claimPath = path.join(src, "claim.json");
    const recordingPath = path.join(src, "recording.json");
    if (!existsSync(claimPath) || !existsSync(recordingPath)) continue;

    const dst = path.join(outDir, entry.name);
    mkdirSync(dst, { recursive: true });

    for (const file of readdirSync(src)) {
      if (file.endsWith(".json") || file.endsWith(".geojson") || file.endsWith(".png")) {
        copyFileSync(path.join(src, file), path.join(dst, file));
      }
    }

    const claim = JSON.parse(readFileSync(claimPath, "utf8"));
    const recording = JSON.parse(readFileSync(recordingPath, "utf8"));
    manifest.push({
      slug: entry.name,
      area: area.name,
      claimId: claim.id,
      dossierId: recording.id,
      claim,
    });
  }
}

writeFileSync(path.join(outDir, "index.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`copy-cases: copied ${manifest.length} cached case(s) to web/public/cases/`);
