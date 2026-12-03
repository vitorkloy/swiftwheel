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
  // Dock só, menor: ícone 28, densidade compacta, sem barra, sem mascote, sem clima.
  iconSize: 28,
  liftPx: 6,
  magnification: true,
  autoHide: false,
  autoHideDelayMs: 80,
  position: "bottom",
  monitor: "follow-mouse",
  menuBar: false,
  menuBarMusic: true,
  menuBarIslandStyle: "notch",
  menuBarAutoHide: false,
  menuBarAllDisplays: true,
  menuBarNotifications: false,
  /** compact | normal | spacious — o mesmo vocabulário serde do Muelle. */
  dockDensity: "compact",
  mascot: false,
  mascotAlwaysVisible: false,
  weather: false,
  /** Cidade do clima na barra. Vazio: não apaga uma cidade que o Muelle já tenha. */
  weatherCity: "",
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

function cleanCity(value) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 80);
}

function validWeatherCity(city) {
  if (!city || typeof city !== "object") return null;
  const latitudeE2 = Math.round(Number(city.latitudeE2));
  const longitudeE2 = Math.round(Number(city.longitudeE2));
  const label = cleanCity(city.label).slice(0, 160);
  if (!label || !Number.isFinite(latitudeE2) || !Number.isFinite(longitudeE2)) return null;
  if (latitudeE2 < -9000 || latitudeE2 > 9000 || longitudeE2 < -18000 || longitudeE2 > 18000) return null;
  const next = { label, latitudeE2, longitudeE2 };
  const timezone = typeof city.timezone === "string" ? city.timezone.trim() : "";
  if (timezone && timezone.length <= 80 && !/[\u0000-\u001f]/.test(timezone)) next.timezone = timezone;
  return next;
}

function dockDensityValue(value) {
  return value === "normal" || value === "spacious" || value === "compact" ? value : DEFAULT_DOCK.dockDensity;
}

function explicitMagnifiedSize(src, iconSize) {
  if (!src || typeof src !== "object" || !Object.prototype.hasOwnProperty.call(src, "magnifiedSize")) return undefined;
  const n = Number(src.magnifiedSize);
  if (!Number.isFinite(n)) return undefined;
  return clamp(Math.round(n), iconSize, 160, magnifiedSizeFor(iconSize));
}

function normalizeDockSettings(raw) {
  const src = upgradeLegacyDockPreset(raw && typeof raw === "object" ? raw : {});
  const pins = Array.isArray(src.pins) ? src.pins.map(normalizeDockPin).filter(Boolean) : [];
  const iconSize = clamp(src.iconSize, 24, 96, DEFAULT_DOCK.iconSize);
  const magnifiedSize = explicitMagnifiedSize(src, iconSize);
  return {
    enabled: src.enabled === true,
    iconSize,
    ...(magnifiedSize == null ? {} : { magnifiedSize }),
    liftPx: clamp(src.liftPx, 0, 24, DEFAULT_DOCK.liftPx),
    magnification: src.magnification !== false,
    autoHide: src.autoHide === true,
    autoHideDelayMs: clamp(src.autoHideDelayMs, 0, 2000, DEFAULT_DOCK.autoHideDelayMs),
    position: "bottom",
    monitor: src.monitor === "primary" ? "primary" : "follow-mouse",
    menuBar: src.menuBar === true,
    menuBarMusic: src.menuBarMusic !== false,
    menuBarIslandStyle: src.menuBarIslandStyle === "bubble" ? "bubble" : "notch",
    menuBarAutoHide: src.menuBarAutoHide === true,
    menuBarAllDisplays: src.menuBarAllDisplays !== false,
    menuBarNotifications: src.menuBarNotifications === true,
    dockDensity: dockDensityValue(src.dockDensity),
    mascot: src.mascot === true,
    mascotAlwaysVisible: src.mascotAlwaysVisible === true,
    weather: src.weather === true,
    weatherCity: cleanCity(src.weatherCity),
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
 * O config-v2 é a fonte: iconSize, magnifiedSize (quando definido),
 * dockDensity, menuBar, menuBarAllDisplays, mascot, mascotAlwaysVisible e
 * weather saem das Definições. Chave ausente usa o padrão (dock compacta,
 * sem barra, sem mascote, sem clima). Não há segundo passe a repor true.
 * Travas que continuam: dockPosition bottom, aiUsage false, checkUpdates e
 * autoUpdate false. A menuBar, quando ligada, é a nativa (notch).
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
    dockPosition: "bottom",
    dockDensity: cfg.dockDensity,
    dockEdgeGap: 8,
    dockAutoHideSpeed: cfg.autoHide === true
      ? muelleAutoHideSpeed(cfg.autoHideDelayMs)
      : "fast",
    menuBar: cfg.menuBar === true,
    menuBarAutoHide: cfg.menuBarAutoHide === true,
    menuBarSmartHide: false,
    menuBarMusic: cfg.menuBarMusic !== false,
    menuBarIslandStyle: "notch",
    menuBarSystemMonitor: false,
    menuBarNotifications: cfg.menuBarNotifications === true,
    menuBarAllDisplays: cfg.menuBarAllDisplays === true,
    aiUsage: false,
    accessoryBattery: false,
    weather: cfg.weather === true,
    weatherTemperatureUnit: "celsius",
    mascot: cfg.mascot === true,
    mascotAlwaysVisible: cfg.mascotAlwaysVisible === true,
    mascotBreakReminder: false,
    checkUpdates: false,
    autoUpdate: false,
    language: muelleLanguage(extras && extras.language),
  };
  if (cfg.magnifiedSize != null) mapped.magnifiedSize = cfg.magnifiedSize;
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
  // Travas. O resto do que o config-v2 (ou o JSON já gravado) definiu fica.
  next.dockPosition = "bottom";
  next.checkUpdates = false;
  next.autoUpdate = false;
  next.aiUsage = false;
  if (!Number.isFinite(Number(next.magnifiedSize))) {
    next.magnifiedSize = magnifiedSizeFor(Number(next.iconSize) || DEFAULT_DOCK.iconSize);
  }
  if (typeof next.mascotCharacter !== "string" || !next.mascotCharacter.trim()) {
    next.mascotCharacter = "santa";
  }
  for (const key of Object.keys(next)) {
    if (looksLikeSecretKey(key)) delete next[key];
  }
  return next;
}

/**
 * Cidade manual do clima. Sem resolução nova, uma query igual à já gravada
 * mantém as coordenadas. Query vazia só apaga a cidade que o SwiftWheel
 * escreveu (weatherCityQuery). Uma cidade do próprio Muelle, sem essa marca,
 * fica intacta.
 */
function applyWeatherCity(next, settings, extras) {
  const query = cleanCity(settings && settings.weatherCity);
  const resolved = validWeatherCity(extras && extras.resolvedWeatherCity);
  if (resolved) {
    next.weatherLocationMode = "city";
    next.weatherCity = resolved;
    next.weatherCityQuery = query || resolved.label;
    return;
  }
  const savedQuery = cleanCity(next.weatherCityQuery);
  const saved = validWeatherCity(next.weatherCity);
  if (!query) {
    if (savedQuery) {
      delete next.weatherCity;
      delete next.weatherCityQuery;
      next.weatherLocationMode = "auto";
    }
    return;
  }
  if (saved && (savedQuery === query || saved.label.toLowerCase() === query.toLowerCase())) {
    next.weatherLocationMode = "city";
    next.weatherCity = saved;
    next.weatherCityQuery = query;
  }
}

/** True quando a cidade digitada ainda não tem coordenadas gravadas. */
function weatherCityPending(dir, settings) {
  const query = cleanCity(settings && settings.weatherCity);
  if (!query) return false;
  let existing = null;
  try {
    existing = JSON.parse(fs.readFileSync(muelleConfigPath(dir), "utf8"));
  } catch {
    existing = null;
  }
  const savedQuery = cleanCity(existing && existing.weatherCityQuery);
  const saved = validWeatherCity(existing && existing.weatherCity);
  return !(saved && (savedQuery === query || saved.label.toLowerCase() === query.toLowerCase()));
}

/** Open-Meteo, sem chave. Devolve a cidade no formato do Muelle ou null. */
async function geocodeWeatherCity(query) {
  const name = cleanCity(query);
  if (!name || typeof fetch !== "function") return null;
  const url = `https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&format=json&name=${encodeURIComponent(name)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const data = await response.json();
  const hit = data && Array.isArray(data.results) ? data.results[0] : null;
  if (!hit) return null;
  const parts = [hit.name, hit.admin1, hit.country].filter((part) => typeof part === "string" && part.trim());
  return validWeatherCity({
    label: parts.join(", ") || name,
    latitudeE2: Math.round(Number(hit.latitude) * 100),
    longitudeE2: Math.round(Number(hit.longitude) * 100),
    timezone: hit.timezone,
  });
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
  applyWeatherCity(next, settings, extras);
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
  cleanCity,
  applyWeatherCity,
  weatherCityPending,
  geocodeWeatherCity,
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
