"use strict";
/** Compila native/muelle (Rust, MIT) para backend/bin/muelle.exe — Windows x64. */
const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const srcDir = path.join(root, "native", "muelle");
const out = path.join(root, "backend", "bin", "muelle.exe");
const target = "x86_64-pc-windows-msvc";

if (process.platform !== "win32") {
  console.log("[muelle] fora do Windows, a saltar");
  process.exit(0);
}

if (!fs.existsSync(path.join(srcDir, "Cargo.toml"))) {
  throw new Error("native/muelle/Cargo.toml ausente");
}

function which(cmd) {
  const probe = spawnSync(cmd, ["--version"], { encoding: "utf8", windowsHide: true });
  return probe.status === 0;
}

if (!which("cargo") || !which("rustc")) {
  throw new Error("Rust (cargo/rustc) é necessário para compilar o Muelle no Windows");
}

try {
  execFileSync("rustup", ["target", "add", target], { stdio: "inherit", windowsHide: true });
} catch {
  console.log(`[muelle] rustup target add ${target} falhou — a tentar o target já instalado`);
}

fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync("cargo", [
  "build",
  "--release",
  "--locked",
  "-p",
  "muelle",
  "--target",
  target,
], {
  cwd: srcDir,
  stdio: "inherit",
  env: { ...process.env, CARGO_TERM_COLOR: "always" },
  windowsHide: true,
});

const built = path.join(srcDir, "target", target, "release", "muelle.exe");
const builtHost = path.join(srcDir, "target", "release", "muelle.exe");
const exe = fs.existsSync(built) ? built : builtHost;
if (!fs.existsSync(exe)) {
  throw new Error(`muelle.exe não apareceu em ${built}`);
}
fs.copyFileSync(exe, out);
console.log(`[muelle] ${out}`);
