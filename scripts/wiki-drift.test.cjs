const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { classifyFile, evaluateChangedFiles, parseFlowsIndex, renderFlowsTable, parseTableTuples, extractSection, replaceSection, evaluateGenerated, writeGenerated, parsePorcelainZ, findWikiSyncAnchor } = require("./wiki-drift.cjs");

test("classifyFile: fuentes y contrato disparan; tests y generados no", () => {
  assert.equal(classifyFile("backend/src/services/PunchService.ts").relevant, true);
  assert.equal(classifyFile("backend/src/domain/dayState.ts").relevant, true);
  assert.equal(classifyFile("frontend/src/features/time-control/view.tsx").relevant, true);
  assert.equal(classifyFile("specs/152-wiki-sin-deriva/spec.md").relevant, true);
  assert.equal(classifyFile("docs/adr/0042-wiki-sin-deriva.md").relevant, true);
  assert.equal(classifyFile("docs/flows/marcaje-kiosco.md").relevant, true);
  assert.equal(classifyFile("backend/docs/swagger.json").relevant, true);
  assert.equal(classifyFile("backend/prisma/schema.prisma").relevant, true);
  assert.equal(classifyFile("compose.yaml").relevant, true);
  assert.equal(classifyFile(".github/workflows/ci.yml").relevant, true);

  assert.equal(classifyFile("backend/tests/fastify-integration/records.test.ts").relevant, false);
  assert.equal(classifyFile("frontend/src/features/x/a.test.tsx").relevant, false);
  assert.equal(classifyFile("frontend/src/features/x/a.stories.tsx").relevant, false);
  assert.equal(classifyFile("backend/src/generated/prisma/client.ts").relevant, false);
  assert.equal(classifyFile("backend/package-lock.json").relevant, false);
  assert.equal(classifyFile("wiki/Operacion-de-Tiempo.md").relevant, false);
});

test("evaluateChangedFiles: deriva sin wiki/, resuelta con wiki/", () => {
  const drift = evaluateChangedFiles(["backend/src/services/PunchService.ts"]);
  assert.equal(drift.requiresWiki, true);
  assert.equal(drift.drift, true);
  assert.ok(drift.pages.includes("wiki/Operacion-de-Tiempo.md"));
  assert.ok(drift.relevantAreas.includes("records"));

  const fixed = evaluateChangedFiles(["backend/src/services/PunchService.ts", "wiki/Operacion-de-Tiempo.md"]);
  assert.equal(fixed.wikiChanged, true);
  assert.equal(fixed.drift, false);

  const testsOnly = evaluateChangedFiles(["backend/tests/unit/x.test.ts", "frontend/src/features/x/y.test.tsx"]);
  assert.equal(testsOnly.requiresWiki, false);
  assert.equal(testsOnly.drift, false);
});

const FLOWS_INDEX = ["| Flow Slug | Módulo | Puntos de Entrada | Estado |", "| :-------- | :----- | :---------------- | :----: |", "| `marcaje-kiosco` | `kiosk` / `records` | UI `#/kiosk`; API `POST /api/records/punch` | `SINCRONIZADO_Y_VERIFICADO` |", "| `despliegue-y-rollback` | `deploy` / `cd` | Release-please; verificación `GET /api/health`; sin UI | `SINCRONIZADO_Y_VERIFICADO` |"].join("\n");

test("parseFlowsIndex + renderFlowsTable: extrae slug, módulo y entrada", () => {
  const rows = parseFlowsIndex(FLOWS_INDEX);
  assert.deepEqual(rows, [
    { slug: "marcaje-kiosco", module: "`kiosk` / `records`", entry: "#/kiosk" },
    { slug: "despliegue-y-rollback", module: "`deploy` / `cd`", entry: "GET /api/health" },
  ]);
  const rendered = renderFlowsTable(rows);
  assert.match(rendered, /docs\/flows\/despliegue-y-rollback\.md/);
  // La comparacion semantica ignora el padding de tablas de Prettier.
  const padded = rendered.replaceAll("|", " | ");
  assert.deepEqual(parseTableTuples(padded), parseTableTuples(rendered));
});

test("replaceSection es idempotente y extractSection lee el contenido", () => {
  const rendered = renderFlowsTable(parseFlowsIndex(FLOWS_INDEX));
  const content = ["# Flujos", "", "<!-- wiki-generated:flows-table:start -->", "tabla vieja", "<!-- wiki-generated:flows-table:end -->", ""].join("\n");
  const once = replaceSection(content, "flows-table", rendered);
  const twice = replaceSection(once, "flows-table", rendered);
  assert.equal(twice, once);
  assert.match(extractSection(once, "flows-table"), /marcaje-kiosco/);
  assert.equal(extractSection(content, "no-existe"), null);
});

test("parsePorcelainZ: rutas con codigo XY con espacio inicial", () => {
  const text = " M wiki/Home.md\0?? scripts/wiki-drift.cjs\0A  specs/152-wiki-sin-deriva/spec.md\0";
  assert.deepEqual(parsePorcelainZ(text), ["wiki/Home.md", "scripts/wiki-drift.cjs", "specs/152-wiki-sin-deriva/spec.md"]);
});

test("findWikiSyncAnchor: trailer Wiki-not-required y salto a merge con wiki", () => {
  const logTrailer = "mergefix\x1fMerge pull request #999\n\nWiki-not-required: fix solo de script\x1eoldwiki\x1fdocs(wiki): x\x1e";
  const runTrailer = (args) => {
    if (args[0] === "log") return logTrailer;
    throw new Error("con trailer no debe consultar diff-tree");
  };
  assert.equal(findWikiSyncAnchor("HEAD", runTrailer), "mergefix");

  const logMerge = "feat\x1ffeat(ci): x\x1ewikimerge\x1fMerge pull request #230\x1e";
  const runMerge = (args) => (args[0] === "log" ? logMerge : args.join(" ").includes("feat") ? "scripts/wiki-drift.cjs\n" : "wiki/Home.md\n");
  assert.equal(findWikiSyncAnchor("HEAD", runMerge), "wikimerge");
});

test("evaluateGenerated/writeGenerated sobre fixture en disco", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-drift-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "wiki"), { recursive: true });
  fs.mkdirSync(path.join(dir, "docs", "flows"), { recursive: true });
  fs.writeFileSync(path.join(dir, "docs", "flows", "_index.md"), FLOWS_INDEX + "\n");
  const page = "# Flujos Funcionales\n\n<!-- wiki-generated:flows-table:start -->\n| vieja |\n<!-- wiki-generated:flows-table:end -->\n";
  fs.writeFileSync(path.join(dir, "wiki", "Flujos-Funcionales.md"), page);

  assert.equal(evaluateGenerated(dir)[0].ok, false);
  assert.deepEqual(writeGenerated(dir), ["wiki/Flujos-Funcionales.md"]);
  assert.equal(evaluateGenerated(dir)[0].ok, true);
  assert.deepEqual(writeGenerated(dir), []);
});
