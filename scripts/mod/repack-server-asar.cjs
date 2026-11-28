// Mod tooling: rebuild the installed server.asar with a patched web client.
// usage: node repack-server-asar.cjs <asarModuleDir> <installed server.asar> <web dist> <out dir>
// Writes <out>/server.asar. Native files stay "unpacked" exactly as in the original; the script
// refuses to write if the unpacked set or anything outside dist/client differs.
const path = require("node:path");
const fs = require("node:fs");
const [asarDir, original, webDist, outDir] = process.argv.slice(2);
const asar = require(path.join(asarDir, "node_modules", "@electron", "asar"));

function walk(header, prefix = "", out = new Map()) {
  for (const [name, node] of Object.entries(header.files ?? {})) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (node.files) walk(node, rel, out);
    else out.set(rel, { unpacked: Boolean(node.unpacked), size: node.size, link: node.link });
  }
  return out;
}

(async () => {
  const work = path.join(outDir, "server");
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  asar.extractAll(original, work);
  const client = path.join(work, "apps", "server", "dist", "client");
  if (!fs.existsSync(path.join(client, "index.html")))
    throw new Error("no dist/client in server.asar");
  fs.rmSync(client, { recursive: true, force: true });
  fs.cpSync(webDist, client, { recursive: true });

  const out = path.join(outDir, "server.asar");
  fs.rmSync(out, { force: true });
  fs.rmSync(`${out}.unpacked`, { recursive: true, force: true });
  await asar.createPackageWithOptions(work, out, { unpack: "*.{node,dll,exe}" });

  const before = walk(asar.getRawHeader(original).header);
  const after = walk(asar.getRawHeader(out).header);
  const isClient = (rel) => rel.startsWith("apps/server/dist/client/");
  const problems = [];
  for (const [rel, entry] of before) {
    if (isClient(rel)) continue;
    const next = after.get(rel);
    if (!next) problems.push(`missing ${rel}`);
    else if (next.unpacked !== entry.unpacked) problems.push(`unpacked changed ${rel}`);
    else if (!entry.link && next.size !== entry.size) problems.push(`size changed ${rel}`);
  }
  for (const rel of after.keys())
    if (!isClient(rel) && !before.has(rel)) problems.push(`extra ${rel}`);
  if (problems.length) {
    console.error(problems.slice(0, 20).join("\n"));
    throw new Error(`${problems.length} differences outside dist/client`);
  }
  const clientFiles = [...after.keys()].filter(isClient).length;
  console.log(`ok: ${out} (${after.size} files, ${clientFiles} client files)`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
