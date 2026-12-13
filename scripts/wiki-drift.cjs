#!/usr/bin/env node
// Anti-deriva de la wiki (spec 152 / ADR-0042). Cero dependencias: node + fs + git.
//
// Modos:
// - Gate PR:      --base <ref> --head <ref> [--json]
//                 exit 1 si el rango toca archivos relevantes sin tocar wiki/.
//                 Bypass: WIKI_DRIFT_BYPASS=1 (label wiki-not-required en CI).
// - Reporte:      --since-last-wiki [--json] [--report-out <path>] [--check]
//                 Compara HEAD (mas working tree) contra el ultimo commit que
//                 toco wiki/; alimenta el workflow wiki-drift.yml.
// - Generados:    --write-generated | --check-generated
//                 Regenera/valida las secciones entre markers
//                 <!-- wiki-generated:<nombre>:start/end --> desde su fuente
//                 canonica (hoy: tabla de flujos desde docs/flows/_index.md).
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const FLOWS_INDEX_URL = "https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows";

// Area -> paginas de la wiki a revisar cuando cambian archivos de esa area.
const AREA_PAGES = {
  records: ["Backend-y-API.md", "Operacion-de-Tiempo.md"],
  kpis: ["Backend-y-API.md", "KPIs-Reportes-y-Comunicaciones.md"],
  auth: ["Autenticacion-y-Seguridad.md", "Backend-y-API.md"],
  api: ["Backend-y-API.md"],
  frontend: ["Frontend-y-UI.md"],
  config: ["Frontend-y-UI.md", "KPIs-Reportes-y-Comunicaciones.md"],
  email: ["Backend-y-API.md", "KPIs-Reportes-y-Comunicaciones.md"],
  datos: ["Datos-y-Migraciones.md"],
  deploy: ["Despliegue-y-Operacion.md"],
  cicd: ["CI-CD-y-Releases.md"],
  flows: ["Flujos-Funcionales.md"],
  adr: ["Arquitectura-y-Stack.md", "Home.md"],
  specs: ["Home.md"],
  onboarding: ["Home.md", "Primeros-Pasos.md"],
};

function normalize(file) {
  return file.replace(/\\/g, "/").replace(/^\.\//, "");
}

function isTestLike(file) {
  return /(^|\/)(tests|test|__tests__|e2e)(\/|$)/.test(file) || /\.test\.[a-z]+$/i.test(file) || /\.stories\.[a-z]+$/i.test(file) || file.endsWith(".snap");
}

function keywordAreas(file) {
  const areas = [];
  if (/records|corrections|punch|clocking|time-control|worker-portal|kiosk/i.test(file)) areas.push("records");
  if (/kpi|dashboard|supervisor/i.test(file)) areas.push("kpis");
  if (/auth|mfa|session|permission|role/i.test(file)) areas.push("auth");
  if (/email|smtp|mail/i.test(file)) areas.push("email");
  if (/configuration|configs|variables/i.test(file)) areas.push("config");
  return areas;
}

// Clasifica un archivo: { relevant, areas[] }. Relevante = cambio que puede
// volver obsoleta una pagina de la wiki. Tests, generados y lockfiles no.
function classifyFile(rawFile) {
  const file = normalize(rawFile);
  if (file.startsWith("wiki/")) return { relevant: false, areas: ["wiki"] };
  if (isTestLike(file)) return { relevant: false, areas: [] };
  if (file.startsWith("backend/src/generated/")) return { relevant: false, areas: [] };
  if (file === "package-lock.json" || file.endsWith("/package-lock.json")) return { relevant: false, areas: [] };

  const hit = (areas) => ({ relevant: true, areas: [...new Set(areas)] });
  if (/^specs\/.*\.md$/.test(file)) return hit(["specs", ...keywordAreas(file)]);
  if (/^docs\/adr\/[^/]+\.md$/.test(file)) return hit(["adr"]);
  if (/^docs\/flows\/[^/]+\.md$/.test(file)) return hit(["flows"]);
  if (/^backend\/prisma\/(schema\.prisma|migrations\/)/.test(file)) return hit(["datos"]);
  if (file === "backend/docs/swagger.json") return hit(["api"]);
  if (/^backend\/(src|Dockerfile)/.test(file)) return hit(["api", ...keywordAreas(file)]);
  if (/^frontend\/src\/types\/api-schema\.ts$/.test(file)) return hit(["api", "frontend"]);
  if (/^frontend\/(src|Dockerfile)/.test(file)) return hit(["frontend", ...keywordAreas(file)]);
  if (/^compose[^/]*\.yaml$/.test(file) || file === "docker-bake.hcl" || /^nginx\//.test(file)) return hit(["deploy"]);
  if (/^\.github\/workflows\//.test(file)) return hit(["cicd", "deploy"]);
  if (/^\.github\/pull_request_template\.md$/.test(file)) return hit(["cicd"]);
  if (/^scripts\//.test(file)) return hit(["cicd"]);
  if (file === "README.md" || file === "OBSERVABILITY.md") return hit(["onboarding", "deploy"]);
  if (file === "AGENTS.md") return hit(["onboarding", "cicd"]);
  return { relevant: false, areas: [] };
}

function evaluateChangedFiles(files) {
  const normalized = files.map(normalize).filter(Boolean);
  const wikiChanged = normalized.some((f) => f.startsWith("wiki/"));
  const triggerFiles = [];
  const areaSet = new Set();
  for (const file of normalized) {
    const { relevant, areas } = classifyFile(file);
    if (!relevant) continue;
    triggerFiles.push({ file, areas });
    areas.forEach((a) => areaSet.add(a));
  }
  const pages = new Set();
  areaSet.forEach((area) => (AREA_PAGES[area] || []).forEach((p) => pages.add(`wiki/${p}`)));
  return {
    wikiChanged,
    triggerFiles,
    relevantAreas: [...areaSet].sort(),
    pages: [...pages].sort(),
    requiresWiki: triggerFiles.length > 0,
    drift: triggerFiles.length > 0 && !wikiChanged,
  };
}

// --- Secciones generadas ----------------------------------------------------

function splitRow(line) {
  const placeholders = [];
  const safe = line
    .replace(/\\\|/g, () => {
      placeholders.push("|");
      return "\u0000";
    })
    .trim()
    .replace(/^\||\|$/g, "");
  return safe.split("|").map((cell) => cell.trim().replace(/\u0000/g, placeholders.shift() || "|"));
}

function isSeparatorRow(line) {
  return /^\s*\|[\s:|-]+\|\s*$/.test(line);
}

function parseFlowsIndex(content) {
  const rows = [];
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim().startsWith("|") || isSeparatorRow(line)) continue;
    const cells = splitRow(line);
    if (cells.length < 3 || /Flow Slug/.test(cells[0])) continue;
    const slug = cells[0].replace(/`/g, "").trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) continue;
    const module = cells[1].trim();
    const entryCell = cells[2] || "";
    const route = entryCell.match(/#\/[A-Za-z0-9_/-]+/)?.[0];
    const token = entryCell.match(/`([^`]+)`/)?.[1];
    rows.push({ slug, module, entry: route || token || "—" });
  }
  return rows;
}

function renderFlowsTable(rows) {
  const body = rows.map((r) => `| [\`${r.slug}\`](${FLOWS_INDEX_URL}/${r.slug}.md) | ${r.module} | ${r.entry} |`);
  return ["| Flujo | Módulo | UI principal |", "| :--- | :--- | :--- |", ...body].join("\n");
}

function parseTableTuples(markdown) {
  const tuples = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.trim().startsWith("|") || isSeparatorRow(line)) continue;
    const cells = splitRow(line).map((c) => c.replace(/\s+/g, " ").trim());
    if (cells[0] === "Flujo") continue;
    tuples.push(cells.join("\u0001"));
  }
  return tuples;
}

const GENERATED_SECTIONS = [
  {
    name: "flows-table",
    file: "wiki/Flujos-Funcionales.md",
    source: "docs/flows/_index.md",
    render: (sourceContent) => renderFlowsTable(parseFlowsIndex(sourceContent)),
  },
];

function sectionMarkers(name) {
  return {
    start: `<!-- wiki-generated:${name}:start -->`,
    end: `<!-- wiki-generated:${name}:end -->`,
  };
}

function extractSection(content, name) {
  const { start, end } = sectionMarkers(name);
  const begin = content.indexOf(start);
  const finish = content.indexOf(end);
  if (begin === -1 || finish === -1 || finish < begin) return null;
  return content.slice(begin + start.length, finish);
}

function replaceSection(content, name, rendered) {
  const { start, end } = sectionMarkers(name);
  const pattern = new RegExp(`${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}`);
  if (!pattern.test(content)) return content;
  return content.replace(pattern, `${start}\n${rendered}\n${end}`);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sourceContentFor(section, root = ROOT) {
  return fs.readFileSync(path.join(root, section.source), "utf8");
}

function evaluateGenerated(root = ROOT) {
  const results = [];
  for (const section of GENERATED_SECTIONS) {
    const targetPath = path.join(root, section.file);
    const content = fs.readFileSync(targetPath, "utf8");
    const current = extractSection(content, section.name);
    if (current === null) {
      results.push({ ...section, ok: false, message: "markers no encontrados" });
      continue;
    }
    const rendered = section.render(sourceContentFor(section, root));
    const expected = parseTableTuples(rendered);
    const actual = parseTableTuples(current);
    const ok = JSON.stringify(expected) === JSON.stringify(actual);
    results.push({
      ...section,
      ok,
      message: ok ? "fresca" : `deriva: ${actual.length} filas en wiki vs ${expected.length} en ${section.source}`,
    });
  }
  return results;
}

function writeGenerated(root = ROOT) {
  const changed = [];
  for (const section of GENERATED_SECTIONS) {
    const targetPath = path.join(root, section.file);
    const content = fs.readFileSync(targetPath, "utf8");
    const rendered = section.render(sourceContentFor(section, root));
    const next = replaceSection(content, section.name, rendered);
    if (next !== content) {
      fs.writeFileSync(targetPath, next.endsWith("\n") ? next : next + "\n");
      changed.push(section.file);
    }
  }
  return changed;
}

// --- Git --------------------------------------------------------------------

function git(args, { nullSeparated = false } = {}) {
  const out = execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return out
    .split(nullSeparated ? "\0" : "\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function changedFilesBetween(base, head) {
  let from = base;
  try {
    from = git(["merge-base", base, head])[0] || base;
  } catch {
    from = base;
  }
  return git(["diff", "--name-only", "--no-renames", "-z", from, head], {
    nullSeparated: true,
  }).map(normalize);
}

function runGitRaw(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

// Ancla de sincronizacion de la wiki en main: el commit mas reciente de la
// cadena first-parent que toco wiki/ frente a su primer padre, o cuyo mensaje
// lleva el trailer `Wiki-not-required:` (merge bypaseado con la wiki revisada).
// First-parent evita contar como deriva los commits posteriores de una misma
// rama cuyo merge si actualizo la wiki (falso positivo #231: el ancla era el
// commit docs interno al PR y el feat posterior contaba como deriva).
function findWikiSyncAnchor(ref = "HEAD", runGit = runGitRaw) {
  const log = runGit(["log", "--first-parent", "-n", "300", "--format=%H%x1f%B%x1e", ref]);
  for (const record of log.split("\x1e")) {
    const [hashRaw, ...bodyParts] = record.trim().split("\x1f");
    const hash = (hashRaw || "").trim();
    if (!hash) continue;
    if (/^Wiki-not-required:/m.test(bodyParts.join("\x1f"))) return hash;
    // Diff contra el primer padre: sirve para merges y commits normales.
    // (diff-tree sin -m no lista archivos en merges.) Raiz: ls-tree completo.
    let diffOut;
    try {
      diffOut = runGit(["diff", "--name-only", `${hash}^1`, hash]);
    } catch {
      diffOut = runGit(["ls-tree", "-r", "--name-only", hash]);
    }
    const files = diffOut
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (files.some((f) => normalize(f).startsWith("wiki/"))) return hash;
  }
  return null;
}

// Parsea `git status --porcelain=v1 -z` sin trim por entrada: el codigo XY
// puede empezar con espacio (" M ruta") y slice(3) calza sobre el crudo.
function parsePorcelainZ(text) {
  return text
    .split("\0")
    .filter((entry) => entry.length > 3)
    .map((entry) => normalize(entry.slice(3)));
}

function workingTreeFiles() {
  const out = execFileSync("git", ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--"], { cwd: ROOT, encoding: "utf8" });
  return parsePorcelainZ(out);
}

function commitsBetween(base, head) {
  try {
    return git(["log", "--format=%h %s", `${base}..${head}`]);
  } catch {
    return [];
  }
}

function buildReport({ base, head, files, evaluation, commits }) {
  const specs = files.filter((f) => /^specs\/[^/]+\/spec\.md$/.test(f));
  const adrs = files.filter((f) => /^docs\/adr\/\d{4}-.*\.md$/.test(f));
  const lines = ["# Reporte de deriva de la wiki", "", `- Última sincronización de la wiki (merge que tocó \`wiki/\` o con trailer \`Wiki-not-required:\`): \`${base.slice(0, 9)}\``, `- Hasta: \`${head.slice(0, 9)}\``, `- Archivos relevantes sin actualizar la wiki: **${evaluation.drift ? "sí" : "no"}**`, `- Áreas afectadas: ${evaluation.relevantAreas.join(", ") || "—"}`, "", "## Páginas a revisar", "", ...(evaluation.pages.length ? evaluation.pages.map((p) => `- [ ] \`${p}\``) : ["- (sin páginas — sin deriva)"]), "", "## Specs nuevas o modificadas", "", ...(specs.length ? specs.map((f) => `- \`${f}\``) : ["- (ninguna)"]), "", "## ADR nuevos o modificados", "", ...(adrs.length ? adrs.map((f) => `- \`${f}\``) : ["- (ninguno)"]), "", `## Commits desde el último wiki/ (${commits.length})`, "", ...(commits.length ? commits.slice(0, 50).map((c) => `- ${c}`) : ["- (ninguno)"]), "", `## Archivos relevantes (${evaluation.triggerFiles.length})`, "", ...(evaluation.triggerFiles.length ? evaluation.triggerFiles.slice(0, 100).map((t) => `- \`${t.file}\` (${t.areas.join(", ")})`) : ["- (ninguno)"]), ""];
  return lines.join("\n");
}

// --- CLI --------------------------------------------------------------------

function parseArgs(argv) {
  const args = { head: "HEAD" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base") args.base = argv[++i];
    else if (arg === "--head") args.head = argv[++i];
    else if (arg === "--json") args.json = true;
    else if (arg === "--check") args.check = true;
    else if (arg === "--since-last-wiki") args.sinceLastWiki = true;
    else if (arg === "--write-generated") args.writeGenerated = true;
    else if (arg === "--check-generated") args.checkGenerated = true;
    else if (arg === "--report-out") args.reportOut = argv[++i];
    else throw new Error(`argumento no reconocido: ${arg}`);
  }
  return args;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const bypass = ["1", "true"].includes((process.env.WIKI_DRIFT_BYPASS || "").toLowerCase());

  if (args.writeGenerated) {
    const changed = writeGenerated();
    console.log(changed.length ? `wiki-drift: secciones generadas actualizadas -> ${changed.join(", ")}` : "wiki-drift: secciones generadas ya estaban al día");
    return 0;
  }

  if (args.checkGenerated) {
    const results = evaluateGenerated();
    const failed = results.filter((r) => !r.ok);
    for (const r of results) {
      console.log(`wiki-drift: ${r.name} en ${r.file}: ${r.ok ? "OK" : "FAIL"} (${r.message})`);
    }
    if (failed.length) {
      console.error("wiki-drift: corre `npm run wiki:generated:update` y commitea el resultado.");
      return 1;
    }
    return 0;
  }

  let base;
  let head = args.head;
  let files;
  let commits = [];

  if (args.sinceLastWiki) {
    base = findWikiSyncAnchor("HEAD");
    if (!base) {
      console.error("wiki-drift: ningún commit tocó wiki/ todavía; nada contra qué comparar.");
      return 2;
    }
    const committed = changedFilesBetween(base, "HEAD");
    files = [...new Set([...committed, ...workingTreeFiles()])];
    commits = commitsBetween(base, "HEAD");
    head = git(["rev-parse", "HEAD"])[0] || "HEAD";
  } else {
    if (!args.base) {
      console.error("wiki-drift: usa --base <ref> --head <ref>, --since-last-wiki, --write-generated o --check-generated.");
      return 2;
    }
    base = args.base;
    files = changedFilesBetween(base, head);
  }

  const evaluation = evaluateChangedFiles(files);
  const blocked = evaluation.drift && !bypass;
  const payload = { base, head, bypass, blocked, ...evaluation, files };

  if (args.reportOut) {
    fs.writeFileSync(args.reportOut, buildReport({ base, head, files, evaluation, commits }) + "\n");
  }

  if (args.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else if (args.sinceLastWiki) {
    console.log(buildReport({ base, head, files, evaluation, commits }).replace(/\n$/, ""));
  } else if (bypass && evaluation.drift) {
    console.log("wiki-drift: bypass wiki-not-required activo; hay archivos relevantes sin wiki/, pero el gate no bloquea.");
  } else if (evaluation.drift) {
    console.error(`wiki-drift: hay cambios relevantes sin tocar wiki/ (${evaluation.triggerFiles.length} archivos). Páginas a revisar:`);
    evaluation.pages.forEach((p) => console.error(`  - ${p}`));
    console.error("Actualiza wiki/ en este PR o agrega el label wiki-not-required con justificación.");
  } else {
    console.log(`wiki-drift: OK (relevantes=${evaluation.triggerFiles.length}, areas=${evaluation.relevantAreas.join(",") || "—"}, wiki=${evaluation.wikiChanged})`);
  }

  if (args.sinceLastWiki && !args.check) return 0;
  return blocked ? 1 : 0;
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`wiki-drift: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 2;
  }
}

module.exports = {
  AREA_PAGES,
  classifyFile,
  evaluateChangedFiles,
  parseFlowsIndex,
  renderFlowsTable,
  parseTableTuples,
  extractSection,
  replaceSection,
  evaluateGenerated,
  writeGenerated,
  parsePorcelainZ,
  findWikiSyncAnchor,
  buildReport,
  main,
};
