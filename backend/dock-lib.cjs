"use strict";

/**
 * Defaults e mapeamento SwiftWheel → config do Muelle (Rust, MIT).
 * Sem janela Electron: o processo nativo desenha a dock, reserva AppBar
 * e esconde/restaura a barra do Windows.
 */

const fs = require("fs");
const path = require("path");

const MUELLE_EXE = "muelle.exe";
const MUELLE_CONFIG_FILE = "config.json";

const DEFAULT_DOCK = {
  enabled: false,
  // Config::default() do Muelle 0.1.29: ícone 48, magnificação, smart hide.
  iconSize: 48,
  liftPx: 6,
  magnification: true,
  autoHide: false,
  autoHideDelayMs: 80,
  position: "bottom",
  monitor: "follow-mouse",
  menuBar: true,
  menuBarMusic: true,
  menuBarIslandStyle: "notch",
  menuBarAutoHide: false,
  menuBarAllDisplays: true,
  menuBarNotifications: false,
  pins: [],
  pinsSeeded: false,
};

/** Preset que a cópia vendorizada gravava antes de alinhar com o upstream. */
const LEGACY_DOCK_PRESET = {
  iconSize: 40,
  autoHideDelayMs: 150,
};

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function normalizeDockPin(raw, index) {
  if (!raw || typeof raw !== "object") return null;
  const command = String(raw.command || "").trim();
  if (!command) return null;
  const commandType = raw.commandType === "url" || raw.commandType === "folder" ? raw.commandType : "app";
  return {
    id: String(raw.id || `pin-${index}`),
    label: String(raw.label || command).slice(0, 120),
    command,
    commandType,
    iconPath: typeof raw.iconPath === "string" ? raw.iconPath : "",
  };
}

function isLegacyDockPreset(src) {
  if (!src || typeof src !== "object") return false;
  return Number(src.iconSize) === LEGACY_DOCK_PRESET.iconSize
    && src.magnification !== true
    && src.autoHide !== false
    && Number(src.autoHideDelayMs) === LEGACY_DOCK_PRESET.autoHideDelayMs;
}

/** O preset antigo (40 px, sem magnificação, auto-hide clássico) passa ao default do Muelle. */
function upgradeLegacyDockPreset(src) {
  if (!isLegacyDockPreset(src)) return src;
  return {
    ...src,
    iconSize: DEFAULT_DOCK.iconSize,
    magnification: true,
    autoHide: false,
    autoHideDelayMs: DEFAULT_DOCK.autoHideDelayMs,
  };
}

function normalizeDockSettings(raw) {
  const src = upgradeLegacyDockPreset(raw && typeof raw === "object" ? raw : {});
  const pins = Array.isArray(src.pins) ? src.pins.map(normalizeDockPin).filter(Boolean) : [];
  return {
    enabled: src.enabled === true,
    iconSize: clamp(src.iconSize, 24, 96, DEFAULT_DOCK.iconSize),
    liftPx: clamp(src.liftPx, 0, 24, DEFAULT_DOCK.liftPx),
    magnification: src.magnification !== false,
    autoHide: src.autoHide === true,
    autoHideDelayMs: clamp(src.autoHideDelayMs, 0, 2000, DEFAULT_DOCK.autoHideDelayMs),
    position: "bottom",
    monitor: src.monitor === "primary" ? "primary" : "follow-mouse",
    menuBar: true,
    menuBarMusic: true,
    menuBarIslandStyle: src.menuBarIslandStyle === "bubble" ? "bubble" : "notch",
    menuBarAutoHide: src.menuBarAutoHide === true,
    menuBarAllDisplays: true,
    menuBarNotifications: src.menuBarNotifications === true,
    pins,
    pinsSeeded: src.pinsSeeded === true,
  };
}

/** Pins já gravados, ou a semente só na primeira vez. */
function pinsForMerge(settings, seedPins) {
  const cfg = normalizeDockSettings(settings);
  if (cfg.pinsSeeded) return cfg.pins;
  if (cfg.pins.length) return cfg.pins;
  return Array.isArray(seedPins) ? seedPins : [];
}

function sameCommand(a, b) {
  const left = String(a || "").trim().toLowerCase();
  const right = String(b || "").trim().toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  const base = (value) => value.replace(/^"+|"+$/g, "").replace(/\//g, "\\").replace(/\.exe$/i, "");
  return base(left) === base(right);
}

/** O Muelle anima auto-hide com omega, não com milissegundos. O default upstream é fast. */
function muelleAutoHideSpeed(delayMs) {
  const n = Number(delayMs);
  if (!Number.isFinite(n) || n <= 120) return "fast";
  if (n <= 250) return "normal";
  return "smooth";
}

/** 77 px no ícone de 48 px, o par do Config::default() upstream. */
function magnifiedSizeFor(iconSize) {
  const size = Math.round(Number(iconSize) * 77 / 48);
  return Math.min(160, Math.max(iconSize, size));
}

function muelleLanguage(language) {
  const lang = String(language || "").toLowerCase();
  if (lang === "en" || lang.startsWith("en-")) return "en";
  if (lang === "pt" || lang.startsWith("pt-")) return "pt";
  return "auto";
}

/**
 * Overlay das preferências do SwiftWheel no JSON camelCase do Muelle.
 * Os valores batem com Config::default() do upstream, excepto aiUsage, que
 * fica sempre false: o painel de uso de IA não arranca e usage/auth.rs não lê
 * sessões de outros apps. A menuBar é a nativa (notch, largura cheia).
 */
function muelleConfigFromDock(settings, extras) {
  const cfg = normalizeDockSettings(settings);
  const iconSize = cfg.iconSize;
  const magnification = cfg.magnification === true;
  const mapped = {
    version: 1,
    autoHide: cfg.autoHide === true,
    smartHide: cfg.autoHide !== true,
    iconSize,
    magnification,
    magnifiedSize: magnifiedSizeFor(iconSize),
    dockPosition: "bottom",
    dockDensity: "normal",
    dockEdgeGap: 8,
    dockAutoHideSpeed: cfg.autoHide === true
      ? muelleAutoHideSpeed(cfg.autoHideDelayMs)
      : "fast",
    menuBar: true,
    menuBarAutoHide: false,
    menuBarSmartHide: false,
    menuBarMusic: true,
    menuBarIslandStyle: "notch",
    menuBarSystemMonitor: false,
    menuBarNotifications: false,
    menuBarAllDisplays: true,
    aiUsage: false,
    accessoryBattery: false,
    weather: true,
    weatherTemperatureUnit: "celsius",
    mascot: true,
    mascotCharacter: "santa",
    mascotAlwaysVisible: true,
    mascotBreakReminder: false,
    checkUpdates: true,
    autoUpdate: true,
    language: muelleLanguage(extras && extras.language),
  };
  if (cfg.pinsSeeded) {
    mapped.pinned = cfg.pins.map((pin) => pin.command).filter(Boolean);
  }
  return mapped;
}

function looksLikeSecretKey(key) {
  return /token|secret|password|cookie|session|credential|auth|apikey|api_key/i.test(String(key || ""));
}

function mergeMuelleConfig(existing, mapped) {
  const base = existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {};
  const next = {};
  for (const [key, value] of Object.entries(base)) {
    if (looksLikeSecretKey(key)) continue;
    next[key] = value;
  }
  Object.assign(next, mapped);
  next.dockPosition = "bottom";
  next.dockDensity = "normal";
  next.dockEdgeGap = 8;
  next.menuBar = true;
  next.menuBarMusic = true;
  next.menuBarIslandStyle = "notch";
  next.menuBarAutoHide = false;
  next.menuBarSmartHide = false;
  next.menuBarSystemMonitor = false;
  next.menuBarNotifications = false;
  next.menuBarAllDisplays = true;
  next.mascot = true;
  next.mascotCharacter = "santa";
  next.mascotAlwaysVisible = true;
  next.weather = true;
  next.accessoryBattery = false;
  next.checkUpdates = true;
  next.autoUpdate = true;
  // Única divergência de funcionalidade: não ler credenciais de outros apps.
  next.aiUsage = false;
  for (const key of Object.keys(next)) {
    if (looksLikeSecretKey(key)) delete next[key];
  }
  return next;
}

function muelleConfigPath(dir) {
  return path.join(String(dir || ""), MUELLE_CONFIG_FILE);
}

function writeMuelleConfig(dir, settings, extras) {
  const folder = String(dir || "").trim();
  if (!folder) throw new Error("pasta de config do Muelle ausente");
  fs.mkdirSync(folder, { recursive: true });
  const file = muelleConfigPath(folder);
  let existing = null;
  try {
    if (fs.existsSync(file)) {
      existing = JSON.parse(fs.readFileSync(file, "utf8"));
    }
  } catch {
    existing = null;
  }
  const mapped = muelleConfigFromDock(settings, extras);
  const next = mergeMuelleConfig(existing, mapped);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
  return file;
}

function helperStdinWritable(stdin) {
  return !!(stdin && stdin.destroyed !== true && stdin.writableEnded !== true && stdin.writable !== false);
}

function helperChildAlive(child) {
  if (!child || child.killed === true || child.exitCode != null) return false;
  if (typeof child.pid === "number" && child.pid > 0) return true;
  return helperStdinWritable(child.stdin);
}

function writeHelperLine(stdin, line) {
  if (!helperStdinWritable(stdin)) return false;
  try {
    stdin.write(`${line}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}

/** Muelle nativo: se o processo morrer cedo, restaurar a barra e desligar. */
const DOCK_APPEAR_TIMEOUT_MS = 8000;

function resolveNativeHelper(fileName, roots) {
  const name = String(fileName || "").trim();
  if (!name) return null;
  const list = Array.isArray(roots) ? roots : [];
  for (const root of list) {
    if (!root) continue;
    const candidate = path.join(root, name);
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* ignore */ }
  }
  return null;
}

function guardHelperPipes(child, onError) {
  if (!child) return;
  const swallow = (err) => {
    if (typeof onError === "function") {
      try { onError(err); } catch { /* ignore */ }
    }
  };
  if (child.stdin && typeof child.stdin.on === "function") child.stdin.on("error", swallow);
  if (child.stdout && typeof child.stdout.on === "function") child.stdout.on("error", swallow);
  if (child.stderr && typeof child.stderr.on === "function") child.stderr.on("error", swallow);
  if (typeof child.on === "function") child.on("error", swallow);
}

function muelleEnv(configDir) {
  const env = { ...process.env };
  if (configDir) env.MUELLE_CONFIG_DIR = String(configDir);
  return env;
}

module.exports = {
  DEFAULT_DOCK,
  MUELLE_EXE,
  MUELLE_CONFIG_FILE,
  normalizeDockSettings,
  normalizeDockPin,
  upgradeLegacyDockPreset,
  isLegacyDockPreset,
  magnifiedSizeFor,
  pinsForMerge,
  sameCommand,
  muelleAutoHideSpeed,
  muelleLanguage,
  muelleConfigFromDock,
  mergeMuelleConfig,
  muelleConfigPath,
  writeMuelleConfig,
  helperStdinWritable,
  helperChildAlive,
  writeHelperLine,
  DOCK_APPEAR_TIMEOUT_MS,
  resolveNativeHelper,
  guardHelperPipes,
  muelleEnv,
};
