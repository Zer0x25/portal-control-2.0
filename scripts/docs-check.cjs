#!/usr/bin/env node
// Check de enlaces y consistencia para Docs as Code (spec 003 G-04, AC4).
// Cero dependencias: solo node + fs. Falla (exit 1) si hay un enlace
// relativo roto en docs/adr/, specs/, .agents/ o wiki/, o si un ADR
// numerado no está indexado en docs/adr/README.md.
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = [
  path.join(ROOT, "docs", "adr"),
  path.join(ROOT, "specs"),
  path.join(ROOT, ".agents"),
  path.join(ROOT, "wiki"),
];
const INDIVIDUAL_FILES = [
  path.join(ROOT, "AGENTS.md"),
  path.join(ROOT, "README.md"),
].filter((f) => fs.existsSync(f));
const INDEX = path.join(ROOT, "docs", "adr", "README.md");

function collectMarkdown(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMarkdown(full, out);
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

function extractTargets(markdown) {
  const targets = [];
  // [texto](destino) e ![alt](destino). Ignora http(s), mailto y anclas puras.
  const re = /!?\[[^\]]*\]\(([^)\s]+)\)/g;
  let match;
  while ((match = re.exec(markdown)) !== null) {
    let target = match[1].trim();
    if (/^(https?:|mailto:|data:)/i.test(target)) continue;
    if (target.startsWith("#")) continue;
    // Permite file:// protocol
    if (target.startsWith("file://")) {
      targets.push(target);
      continue;
    }
    // Quita ancla (#...) y query (?...) para resolver el archivo.
    target = target.split("#")[0].split("?")[0];
    if (!target) continue;
    // Ignora rutas absolutas del portal (ej. /api/health) y holders.
    if (target.startsWith("/") && !target.startsWith("./") && !target.startsWith("../")) {
      continue;
    }
    targets.push(match[1].trim());
  }
  return targets;
}

let failed = 0;
const files = [
  ...SCAN_DIRS.flatMap((dir) => collectMarkdown(dir)),
  ...INDIVIDUAL_FILES,
];

if (files.length === 0) {
  console.error("docs-check: no se encontraron markdown para escanear");
  process.exit(1);
}

for (const file of files) {
  const content = fs.readFileSync(file, "utf8");
  for (const raw of extractTargets(content)) {
    const clean = raw.split("#")[0].split("?")[0];
    let resolved;
    if (clean.startsWith("file://")) {
      const stripped = clean.replace(/^file:\/\//, "");
      const repoCandidate = path.join(ROOT, stripped);
      if (fs.existsSync(repoCandidate)) {
        resolved = repoCandidate;
      } else if (fs.existsSync(stripped)) {
        resolved = stripped;
      } else {
        resolved = repoCandidate;
      }
    } else {
      resolved = path.resolve(path.dirname(file), clean);
    }

    if (!fs.existsSync(resolved)) {
      console.error(`docs-check: ENLACE ROTO en ${path.relative(ROOT, file)} -> ${raw}`);
      failed = 1;
    }
  }
}

// Consistencia del índice: todo ADR numerado debe estar listado en README.md.
const adrFiles = collectMarkdown(path.join(ROOT, "docs", "adr"))
  .map((f) => path.basename(f))
  .filter((name) => /^\d{4}-.*\.md$/.test(name) && name !== "0000-template.md")
  .sort();
if (fs.existsSync(INDEX)) {
  const index = fs.readFileSync(INDEX, "utf8");
  for (const adr of adrFiles) {
    const stem = adr.replace(/\.md$/, "");
    if (!index.includes(stem) && !index.includes(adr)) {
      console.error(`docs-check: ADR sin indexar en docs/adr/README.md -> ${adr}`);
      failed = 1;
    }
  }
} else {
  console.error("docs-check: falta docs/adr/README.md");
  failed = 1;
}

if (failed === 0) {
  console.log(`docs-check: OK (${files.length} markdown, ${adrFiles.length} ADR indexados)`);
}
process.exit(failed);
