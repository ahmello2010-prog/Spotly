import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");

const STATIC_FILES = [
  "index.html",
  "main.html",
  "about.html",
  "outing.html",
  "community.html",
  "post.html",
  "profile.html",
  "challenges.html",
  "search.html",
  "add.html",
  "reports.html",
  "dashboard.html",
  "track.html",
  "privacy.html",
  "sw.js",
  "manifest.webmanifest",
];
const STATIC_DIRS = ["css", "js", "img", "pages", "data"];
const LOCAL_DATA_FILES = new Set(["overture-places.json", "osm-places.json", "matched-places.json"]);

// Clean previous build output
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

// Copy only public website files into dist/
for (const file of STATIC_FILES) {
  const src = path.join(rootDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(distDir, file));
  }
}

for (const dir of STATIC_DIRS) {
  const src = path.join(rootDir, dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, path.join(distDir, dir), {
      recursive: true,
      filter: (source) => dir !== "data" || !LOCAL_DATA_FILES.has(path.basename(source)),
    });
  }
}

const publicAssetsSrc = path.join(rootDir, "public", "assets");
if (fs.existsSync(publicAssetsSrc)) {
  fs.cpSync(publicAssetsSrc, path.join(distDir, "assets"), { recursive: true });
}

const distManifestPath = path.join(distDir, "data", "local", "manifest.json");
if (fs.existsSync(distManifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(distManifestPath, "utf8"));
  console.log(
    `Local fallback index copied: ${manifest.totalPlaces} places in ${manifest.tileCount} tiles (${manifest.snapshotTimestamp})`,
  );
} else {
  console.warn("Warning: dist/data/local/manifest.json not found — run `node scripts/build-local-index.js`");
}

console.log("Static build ready in dist/");
