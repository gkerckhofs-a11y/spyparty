"use strict";
const fs = require("node:fs");
const path = require("node:path");
const Pack = require("../functions/lib/location-qr-pack");

/** This tool never initializes Firebase, calls a network API or installs a set.
 * A new PRIVATE directory outside the repository is mandatory. */
function savePack(pack, outputDirectory) {
  const manifest = Pack.toManifest(pack);
  if (typeof outputDirectory !== "string" || !outputDirectory) throw new Error("Dossier de sortie requis.");
  const repository = fs.realpathSync(path.resolve(__dirname, ".."));
  const requested = path.resolve(outputDirectory);
  const parent = fs.realpathSync(path.dirname(requested));
  const destination = path.join(parent, path.basename(requested));
  const relative = path.relative(repository, destination);
  if (!relative || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative))) {
    throw new Error("Le paquet privé doit être enregistré hors du dépôt et du Hosting.");
  }
  // Non-recursive and exclusive: an existing directory or symlink is refused.
  fs.mkdirSync(destination, { mode: 0o700 });
  const created = [];
  try {
    const contents = [
      ["location-qr-pack.private.json", pack],
      ["location-qr-manifest.json", { manifest, manifestSha256: Pack.manifestDigest(manifest) }]
    ];
    for (const [filename, data] of contents) {
      const filenamePath = path.join(destination, filename);
      const fd = fs.openSync(filenamePath, "wx", 0o600);
      created.push(filenamePath);
      try { fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n", "utf8"); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
    }
    return { privatePackPath: created[0], manifestPath: created[1], locationCount: manifest.credentials.length };
  } catch (_) {
    for (const filename of created) { try { fs.unlinkSync(filename); } catch (_) {} }
    try { fs.rmdirSync(destination); } catch (_) {}
    throw new Error("Enregistrement interrompu. Aucun jeu n'a été installé sur Firebase.");
  }
}
function main(args) {
  const options = {};
  if (args.length !== 6) throw new Error("Arguments requis.");
  for (let i = 0; i < args.length; i += 2) {
    if (!["--catalogue", "--set-id", "--out-dir"].includes(args[i]) || options[args[i]] !== undefined || !args[i + 1]) throw new Error("Arguments invalides.");
    options[args[i]] = args[i + 1];
  }
  const input = fs.readFileSync(options["--catalogue"], "utf8");
  if (input.length > 256000) throw new Error("Catalogue trop volumineux.");
  const pack = Pack.preparePack(JSON.parse(input), options["--set-id"]);
  return savePack(pack, options["--out-dir"]);
}
if (require.main === module) {
  try {
    const result = main(process.argv.slice(2));
    console.log(`${result.locationCount} contenus de QR sauvegardés dans le dossier demandé. Aucune connexion Firebase. Ne publiez pas le paquet privé.`);
  } catch (_) {
    console.error("Préparation impossible. Vérifiez le catalogue, l'identifiant du jeu et un nouveau dossier hors dépôt. Aucun secret affiché, aucune installation Firebase.");
    process.exitCode = 1;
  }
}
module.exports = Object.freeze({ savePack, main });
