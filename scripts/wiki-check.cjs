#!/usr/bin/env node
// Consistencia de la wiki publicada desde wiki/ (ADR-0035).
// Cero dependencias: solo node + fs.
//
// Valida:
// - Home.md, _Sidebar.md y _Footer.md existen.
// - No hay README.md (GitHub lo publicaría como página "README").
// - Toda página de contenido está enlazada desde _Sidebar.md.
// - Todo enlace .md de _Sidebar.md apunta a una página existente.
// - No hay subdirectorios: la wiki de GitHub es plana.
// - Cada página de contenido empieza con un título H1.
// - No hay IPs de redes privadas (repo público y sanitizado).
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const WIKI_DIR = path.join(ROOT, "wiki");
const SPECIAL = new Set(["Home.md", "_Sidebar.md", "_Footer.md"]);
const PRIVATE_IP_PATTERNS = [/\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, /\b192\.168\.\d{1,3}\.\d{1,3}\b/, /\b172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/];
const errors = [];

if (!fs.existsSync(WIKI_DIR)) {
  console.error("wiki-check: falta el directorio wiki/");
  process.exit(1);
}

const entries = fs.readdirSync(WIKI_DIR, { withFileTypes: true });
for (const entry of entries) {
  if (entry.isDirectory()) errors.push(`wiki-check: subdirectorio no soportado -> wiki/${entry.name}/`);
}

const pages = entries
  .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
  .map((entry) => entry.name)
  .sort();

for (const required of ["Home.md", "_Sidebar.md", "_Footer.md"]) {
  if (!pages.includes(required)) errors.push(`wiki-check: falta wiki/${required}`);
}
if (pages.includes("README.md")) {
  errors.push("wiki-check: wiki/README.md se publicaría como página README; usa Home.md");
}

const sidebarPath = path.join(WIKI_DIR, "_Sidebar.md");
const linkedPages = new Set();
if (fs.existsSync(sidebarPath)) {
  const sidebar = fs.readFileSync(sidebarPath, "utf8");
  const linkPattern = /\[[^\]]*\]\(([^)\s]+)\)/g;
  let match;
  while ((match = linkPattern.exec(sidebar)) !== null) {
    const target = match[1].trim().replace(/^<|>$/g, "").split("#")[0].split("?")[0];
    if (!target || /^(https?:|mailto:|#)/i.test(target)) continue;
    if (!target.endsWith(".md")) {
      errors.push(`wiki-check: _Sidebar.md enlaza a "${target}" y no a un archivo .md`);
      continue;
    }
    const page = path.basename(target);
    linkedPages.add(page);
    if (!pages.includes(page)) {
      errors.push(`wiki-check: _Sidebar.md enlaza a ${page}, que no existe en wiki/`);
    }
  }
}

for (const page of pages) {
  if (SPECIAL.has(page)) continue;
  if (!linkedPages.has(page)) {
    errors.push(`wiki-check: ${page} no está enlazada desde _Sidebar.md`);
  }
}

for (const page of pages) {
  if (page === "_Sidebar.md" || page === "_Footer.md") continue;
  const content = fs.readFileSync(path.join(WIKI_DIR, page), "utf8");
  const firstLine = content.split(/\r?\n/).find((line) => line.trim() !== "");
  if (!firstLine || !/^#\s+\S/.test(firstLine)) {
    errors.push(`wiki-check: ${page} debe empezar con un título H1`);
  }
  for (const pattern of PRIVATE_IP_PATTERNS) {
    const ip = content.match(pattern)?.[0];
    if (ip) errors.push(`wiki-check: ${page} contiene una IP privada (${ip})`);
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}

console.log(`wiki-check: OK (${pages.length} páginas, ${linkedPages.size} enlaces en _Sidebar.md)`);
