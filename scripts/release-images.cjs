const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const services = ["backend", "frontend", "gateway"];
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
function validateReference(ref, service, owner) {
  const prefix = `ghcr.io/${owner.toLowerCase()}/portal-control-2-0-${service}@sha256:`;
  if (!ref?.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(ref.slice(prefix.length))) throw new Error(`Invalid digest reference for ${service}`);
  return ref;
}
function verifyManifest(manifest, expected, runDocker = docker) {
  if (manifest.source !== expected.source) throw new Error("Candidate source does not match checkout");
  if (manifest.owner !== expected.owner) throw new Error("Candidate owner does not match repository");
  for (const service of services) {
    const image = manifest.images?.[service];
    if (!image?.local || !image.id) throw new Error(`Missing candidate image: ${service}`);
    if (image.local !== expected.images[service]) throw new Error(`Candidate tag does not match: ${service}`);
    if (runDocker("image", "inspect", "--format", "{{.Id}}", image.local) !== image.id) throw new Error(`Tested image was replaced: ${service}`);
  }
}
function main(command, filename = "release-images.json", runDocker = docker) {
  const owner = (process.env.GITHUB_REPOSITORY_OWNER || process.env.IMAGE_OWNER || "").toLowerCase();
  if (command === "validate") {
    for (const service of services) validateReference(process.env[`${service.toUpperCase()}_IMAGE`], service, owner);
    return;
  }
  if (command === "record") {
    const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const images = Object.fromEntries(
      services.map((service) => {
        const local = process.env[`${service.toUpperCase()}_IMAGE`];
        return [service, { local, id: runDocker("image", "inspect", "--format", "{{.Id}}", local) }];
      }),
    );
    fs.writeFileSync(filename, JSON.stringify({ source, owner, images }, null, 2));
    return;
  }
  const manifest = JSON.parse(fs.readFileSync(filename, "utf8"));
  if (command === "verify") {
    verifyManifest(manifest, {
      source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      owner,
      images: Object.fromEntries(services.map((service) => [service, process.env[`${service.toUpperCase()}_IMAGE`]])),
    }, runDocker);
    return;
  }
  if (command === "publish" || command === "publish-amd64") {
    const tag = process.env.TAG_INPUT;
    if (tag && !/^[\w][\w.-]{0,127}$/.test(tag)) throw new Error("Invalid release tag");
    // Verify every image before the first push, so a replaced candidate fails closed.
    for (const image of Object.values(manifest.images)) if (runDocker("image", "inspect", "--format", "{{.Id}}", image.local) !== image.id) throw new Error("Tested image was replaced");
    const suffix = command === "publish-amd64" ? "-amd64" : "";
    for (const service of services) {
      const image = manifest.images[service];
      const repo = `ghcr.io/${manifest.owner}/portal-control-2-0-${service}`;
      const target = `${repo}:sha-${manifest.source}${suffix}`;
      runDocker("tag", image.local, target);
      const output = runDocker("push", target);
      const digest = output.match(/digest:\s*(sha256:[a-f0-9]{64})/i)?.[1] ?? output.match(/^sha256:[a-f0-9]{64}$/m)?.[0];
      if (!digest) throw new Error("Registry did not return a digest");
      if (command === "publish-amd64") image.amd64 = `${repo}@${digest}`;
      else image.published = `${repo}@${digest}`;
    }
    if (command === "publish") {
      for (const service of services) {
        const image = manifest.images[service];
        const repo = image.published.split("@")[0];
        for (const alias of new Set([tag, "latest"].filter(Boolean))) {
          runDocker("tag", image.local, `${repo}:${alias}`);
          runDocker("push", `${repo}:${alias}`);
        }
      }
      manifest.publishedAt = new Date().toISOString();
      if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Validated source: ${manifest.source}\n\n` + services.map((s) => `- ${s}: \`${manifest.images[s].published}\``).join("\n") + "\n");
    }
    fs.writeFileSync(filename, JSON.stringify(manifest, null, 2));
  } else if (command === "publish-multiarch") {
    const tag = process.env.TAG_INPUT;
    if (tag && !/^[\w][\w.-]{0,127}$/.test(tag)) throw new Error("Invalid release tag");
    const aliases = [...new Set([`sha-${manifest.source}`, tag, "latest"].filter(Boolean))];
    for (const service of services) {
      const image = manifest.images?.[service];
      const repo = `ghcr.io/${manifest.owner}/portal-control-2-0-${service}`;
      const amd64Ref = validateReference(image?.amd64, service, manifest.owner);
      const arm64Tag = `${repo}:sha-${manifest.source}-arm64`;
      const arm64Info = runDocker("buildx", "imagetools", "inspect", arm64Tag);
      const arm64Digest = arm64Info.match(/Digest:\s*(sha256:[a-f0-9]{64})/i)?.[1];
      if (!arm64Digest) throw new Error(`Missing arm64 digest for ${service}`);
      const arm64Ref = `${repo}@${arm64Digest}`;
      const tagArgs = aliases.flatMap((alias) => ["-t", `${repo}:${alias}`]);
      runDocker("buildx", "imagetools", "create", ...tagArgs, amd64Ref, arm64Ref);
      const multiInfo = runDocker("buildx", "imagetools", "inspect", `${repo}:sha-${manifest.source}`);
      const multiDigest = multiInfo.match(/Digest:\s*(sha256:[a-f0-9]{64})/i)?.[1];
      if (!multiDigest) throw new Error(`Missing multi-arch digest for ${service}`);
      image.arm64 = arm64Ref;
      image.published = `${repo}@${multiDigest}`;
    }
    manifest.publishedAt = new Date().toISOString();
    fs.writeFileSync(filename, JSON.stringify(manifest, null, 2));
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Validated source (multi-arch amd64+arm64): ${manifest.source}\n\n` + services.map((s) => `- ${s}: \`${manifest.images[s].published}\``).join("\n") + "\n");
  } else if (command === "pin") {
    if (!manifest.publishedAt) throw new Error("Manifest is not published");
    let compose = fs.readFileSync("compose.yaml", "utf8");
    for (const service of services) {
      const ref = validateReference(manifest.images[service].published, service, manifest.owner);
      const pattern = new RegExp(String.raw`image: \$\{${service.toUpperCase()}_IMAGE:-[^}]+\}(?::[^\s]+)?`);
      if (!pattern.test(compose)) throw new Error(`Missing compose image: ${service}`);
      compose = compose.replace(pattern, `image: \${${service.toUpperCase()}_IMAGE:-${ref}}`);
    }
    fs.writeFileSync("compose.yaml", compose);
  } else throw new Error("Unknown command");
}
module.exports = { validateReference, verifyManifest, main };
if (require.main === module) main(...process.argv.slice(2));
