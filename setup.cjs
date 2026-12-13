const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  cp = require("node:child_process");

const base = path.resolve(process.argv[2] || "release/win-unpacked");
if (!fs.existsSync(path.join(base, "ShdwnCraft.exe")))
  throw Error("Build Windows directory first");

function findMakensis() {
  const candidates = [
    "makensis",
    "C:\\Program Files (x86)\\NSIS\\makensis.exe",
    "C:\\Program Files\\NSIS\\makensis.exe",
  ];
  for (const bin of candidates) {
    if (bin === "makensis") {
      const probe = cp.spawnSync("makensis", ["/VERSION"], { stdio: "ignore" });
      if (probe.status === 0) return bin;
    } else if (fs.existsSync(bin)) {
      return bin;
    }
  }
  throw Error("NSIS makensis not found. Install NSIS 3.");
}

const lines = [];
function visit(folder) {
  for (const f of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, f.name),
      local = path.relative(base, full).split(path.sep).join("\\");
    if (/["$\r\n]/.test(local) || f.isSymbolicLink())
      throw Error("Unexpected package filename");
    if (f.isDirectory()) visit(full);
    lines.push(`${f.isDirectory() ? "RMDir" : "Delete"} "$INSTDIR\\${local}"`);
  }
}
visit(base);
lines.push('Delete "$INSTDIR\\Uninstall ShdwnCraft.exe"');
fs.writeFileSync("uninstall-files.nsh", lines.join("\r\n"));

const version = require("./package.json").version;
const flag = process.platform === "win32" ? "/" : "-";
try {
  cp.execFileSync(
    findMakensis(),
    [flag + "DSource=" + base, flag + "DVersion=" + version, "setup.nsi"],
    { stdio: "inherit" },
  );
} finally {
  fs.unlinkSync("uninstall-files.nsh");
}

const name = `ShdwnCraft-Setup-${version}.exe`;
const raw = fs.readFileSync(name);
const sha512 = crypto.createHash("sha512").update(raw).digest("base64");
const sha256 = crypto.createHash("sha256").update(raw).digest("hex");

fs.writeFileSync(
  "latest.yml",
  `version: ${version}
files:
  - url: ${name}
    sha512: ${sha512}
    size: ${raw.length}
path: ${name}
sha512: ${sha512}
releaseDate: '${new Date().toISOString()}'
`,
);

fs.writeFileSync("SHA256SUMS", `${sha256} *${name}\n`);
