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
  iconSize: 40,
  liftPx: 6,
  magnification: false,
  autoHide: true,
  autoHideDelayMs: 150,
  position: "bottom",
  monitor: "follow-mouse",
  menuBar: false,
  menuBarMusic: false,
  menuBarIslandStyle: "notch",
  menuBarAutoHide: false,
  menuBarAllDisplays: false,
  menuBarNotifications: false,
  pins: [],
  pinsSeeded: false,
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

function normalizeDockSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const pins = Array.isArray(src.pins) ? src.pins.map(normalizeDockPin).filter(Boolean) : [];
  return {
    enabled: src.enabled === true,
    iconSize: clamp(src.iconSize, 32, 96, DEFAULT_DOCK.iconSize),
    liftPx: clamp(src.liftPx, 0, 24, DEFAULT_DOCK.liftPx),
    magnification: src.magnification === true,
    autoHide: src.autoHide !== false,
    autoHideDelayMs: clamp(src.autoHideDelayMs, 0, 2000, DEFAULT_DOCK.autoHideDelayMs),
    position: "bottom",
    monitor: src.monitor === "primary" ? "primary" : "follow-mouse",
    menuBar: src.menuBar === true,
    menuBarMusic: src.menuBar === true,
    menuBarIslandStyle: src.menuBarIslandStyle === "bubble" ? "bubble" : "notch",
    menuBarAutoHide: src.menuBarAutoHide === true,
    menuBarAllDisplays: src.menuBarAllDisplays === true,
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

/** O Muelle anima auto-hide com omega, não com milissegundos. */
function muelleAutoHideSpeed(delayMs) {
  const n = Number(delayMs);
  if (!Number.isFinite(n) || n <= 120) return "fast";
  if (n <= 250) return "normal";
  return "smooth";
}

function muelleLanguage(language) {
  const lang = String(language || "").toLowerCase();
  if (lang === "en" || lang.startsWith("en-")) return "en";
  if (lang === "pt" || lang.startsWith("pt-")) return "pt";
  return "auto";
}

/**
 * Overlay das preferências do SwiftWheel no JSON camelCase do Muelle.
 * Ilha/barra superior é opt-in (música + bandeja). Mascote, extras, updates
 * e uso de IA ficam desligados: o Muelle não deve ler tokens/sessões.
 */
function muelleConfigFromDock(settings, extras) {
  const cfg = normalizeDockSettings(settings);
  const iconSize = cfg.iconSize;
  const magnification = cfg.magnification === true;
  const magnifiedSize = magnification
    ? Math.min(160, Math.max(iconSize, Math.round(iconSize * 1.6)))
    : iconSize;
  const island = cfg.menuBar === true;
  const mapped = {
    version: 1,
    autoHide: cfg.autoHide === true,
    smartHide: false,
    iconSize,
    magnification,
    magnifiedSize,
    dockPosition: "bottom",
    dockDensity: "compact",
    dockAutoHideSpeed: muelleAutoHideSpeed(cfg.autoHideDelayMs),
    menuBar: island,
    menuBarAutoHide: island && cfg.menuBarAutoHide === true,
    menuBarSmartHide: false,
    menuBarMusic: island,
    menuBarIslandStyle: cfg.menuBarIslandStyle === "bubble" ? "bubble" : "notch",
    menuBarSystemMonitor: false,
    menuBarNotifications: island && cfg.menuBarNotifications === true,
    menuBarAllDisplays: island && cfg.menuBarAllDisplays === true,
    aiUsage: false,
    accessoryBattery: false,
    weather: false,
    weatherLocation: null,
    weatherAutoCity: null,
    weatherCity: null,
    mascot: false,
    mascotAlwaysVisible: false,
    mascotBreakReminder: false,
    checkUpdates: false,
    autoUpdate: false,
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
  next.dockDensity = "compact";
  next.mascot = false;
  next.mascotAlwaysVisible = false;
  next.aiUsage = false;
  next.checkUpdates = false;
  next.autoUpdate = false;
  next.weather = false;
  next.weatherLocation = null;
  next.weatherAutoCity = null;
  next.weatherCity = null;
  next.accessoryBattery = false;
  next.menuBarSystemMonitor = false;
  delete next.menuBarClockTarget;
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
