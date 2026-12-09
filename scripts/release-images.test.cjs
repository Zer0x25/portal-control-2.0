const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

const { validateReference } = require("./release-images.cjs");
const script = path.resolve(__dirname, "release-images.cjs");
const digest = "sha256:" + "a".repeat(64);
test("manual audit rejects tags, other owners, wrong services and shell input", () => {
  const good = `ghcr.io/owner/portal-control-2-0-frontend@${digest}`;
  assert.equal(validateReference(good, "frontend", "Owner"), good);
  for (const ref of [good.replace("@" + digest, ":latest"), good.replace("/owner/", "/other/"), good.replace("-frontend", "-backend"), good + ";echo bad", undefined]) assert.throws(() => validateReference(ref, "frontend", "owner"));
});
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-images-"));
  const manifest = { source: "b".repeat(40), owner: "owner", images: Object.fromEntries(["backend", "frontend", "gateway"].map((s) => [s, { local: s + ":candidate", id: "tested" }])) };
  const filename = path.join(dir, "release-images.json");
  fs.writeFileSync(filename, JSON.stringify(manifest));
  const commands = [];
  const previous = process.cwd();
  const oldTag = process.env.TAG_INPUT;
  const oldSummary = process.env.GITHUB_STEP_SUMMARY;
  process.env.TAG_INPUT = "v1.2.3";
  delete process.env.GITHUB_STEP_SUMMARY;
  process.chdir(dir);
  t.after(() => {
    process.chdir(previous);
    if (oldTag === undefined) delete process.env.TAG_INPUT;
    else process.env.TAG_INPUT = oldTag;
    if (oldSummary !== undefined) process.env.GITHUB_STEP_SUMMARY = oldSummary;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const run = (cmd, replaced = false) =>
    require("./release-images.cjs").main(cmd, filename, (...args) => {
      commands.push(args);
      if (args[0] === "image") return replaced ? "other" : "tested";
      return args[0] === "push" ? (args.includes("--quiet") ? "" : `image: digest: ${digest} size: 123`) : digest;
    });
  return { dir, run, commands, previous };
}
test("replaced tested image prevents every push", (t) => {
  const f = fixture(t);
  assert.throws(() => f.run("publish", true), /replaced/);
  assert.equal(
    f.commands.some((args) => args[0] === "push"),
    false,
  );
});
test("publish only tags and pushes tested images; pin digests is repeatable", (t) => {
  const f = fixture(t);
  f.run("publish");
  assert.equal(
    f.commands.some((args) => args.includes("build")),
    false,
  );
  const manifest = JSON.parse(fs.readFileSync(path.join(f.dir, "release-images.json")));
  assert.ok(manifest.publishedAt);
  fs.copyFileSync(path.join(f.previous, "compose.yaml"), path.join(f.dir, "compose.yaml"));
  f.run("pin");
  const first = fs.readFileSync("compose.yaml", "utf8");
  assert.equal((first.match(/@sha256:/g) || []).length, 3);
  f.run("pin");
  assert.equal(fs.readFileSync("compose.yaml", "utf8"), first);
});
test("unpublished manifest cannot change compose", (t) => {
  const f = fixture(t);
  fs.writeFileSync("compose.yaml", "original");
  assert.throws(() => f.run("pin"), /not published/);
  assert.equal(fs.readFileSync("compose.yaml", "utf8"), "original");
});

test("restored candidates must match source, owner, local tags and every image ID", () => {
  const { verifyManifest } = require("./release-images.cjs");
  const source = "b".repeat(40);
  const images = { backend: "backend:candidate", frontend: "frontend:candidate", gateway: "gateway:candidate" };
  const manifest = { source, owner: "owner", images: Object.fromEntries(Object.entries(images).map(([service, local]) => [service, { local, id: "tested" }])) };
  const expected = { source, owner: "owner", images };
  const inspect = () => "tested";
  assert.doesNotThrow(() => verifyManifest(manifest, expected, inspect));
  assert.throws(() => verifyManifest(manifest, { ...expected, source: "c".repeat(40) }, inspect), /source/);
  assert.throws(() => verifyManifest(manifest, { ...expected, owner: "other" }, inspect), /owner/);
  assert.throws(() => verifyManifest(manifest, { ...expected, images: { ...images, frontend: "other:tag" } }, inspect), /tag/);
  assert.throws(() => verifyManifest(manifest, expected, () => "replaced"), /replaced/);
  const missing = structuredClone(manifest);
  delete missing.images.gateway;
  assert.throws(() => verifyManifest(missing, expected, inspect), /Missing/);
});

test("publish-amd64 + publish-multiarch creates multi-arch manifest and pins it", (t) => {
  const f = fixture(t);
  const arm64Digest = "sha256:" + "c".repeat(64);
  const multiDigest = "sha256:" + "d".repeat(64);
  const commands = [];
  const runMulti = (cmd) =>
    require("./release-images.cjs").main(cmd, path.join(f.dir, "release-images.json"), (...args) => {
      commands.push(args);
      if (args[0] === "image") return "tested";
      if (args[0] === "push") return `image: digest: ${digest} size: 123`;
      if (args[0] === "buildx" && args[1] === "imagetools" && args[2] === "inspect") {
        const ref = args[3];
        return ref.endsWith("-arm64") ? `Digest:    ${arm64Digest}\n` : `Digest:    ${multiDigest}\n`;
      }
      return "";
    });

  runMulti("publish-amd64");
  const afterAmd64 = JSON.parse(fs.readFileSync(path.join(f.dir, "release-images.json")));
  assert.equal(afterAmd64.publishedAt, undefined);
  assert.equal(afterAmd64.images.backend.amd64, `ghcr.io/owner/portal-control-2-0-backend@${digest}`);
  assert.throws(() => runMulti("pin"), /not published/);

  runMulti("publish-multiarch");
  const afterMulti = JSON.parse(fs.readFileSync(path.join(f.dir, "release-images.json")));
  assert.ok(afterMulti.publishedAt);
  assert.equal(afterMulti.images.backend.arm64, `ghcr.io/owner/portal-control-2-0-backend@${arm64Digest}`);
  assert.equal(afterMulti.images.backend.published, `ghcr.io/owner/portal-control-2-0-backend@${multiDigest}`);

  const createCalls = commands.filter((args) => args[0] === "buildx" && args[2] === "create");
  assert.equal(createCalls.length, 3);
  assert.ok(createCalls[0].includes("-t"));
  assert.ok(createCalls[0].includes(`ghcr.io/owner/portal-control-2-0-backend@${digest}`));
  assert.ok(createCalls[0].includes(`ghcr.io/owner/portal-control-2-0-backend@${arm64Digest}`));

  fs.copyFileSync(path.join(f.previous, "compose.yaml"), path.join(f.dir, "compose.yaml"));
  runMulti("pin");
  const composed = fs.readFileSync("compose.yaml", "utf8");
  assert.equal((composed.match(new RegExp(`@${multiDigest}`, "g")) || []).length, 3);
});

test("publish-multiarch rejects missing amd64 digest", (t) => {
  const f = fixture(t);
  assert.throws(() => f.run("publish-multiarch"), /Invalid digest reference/);
});
