"use strict";

/**
 * Módulo Dock: processo nativo do Muelle (Rust) só no Windows.
 * Desligado: --quit + --restore para a barra do Windows voltar.
 * Se o processo morrer, restaura a barra, desliga o módulo e avisa.
 * Sem janela Electron e sem injeção no explorer. O Muelle reserva AppBar.
 */

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { powerMonitor } = require("electron");
const lib = require("./dock-lib.cjs");

const DEFAULT_DOCK = lib.DEFAULT_DOCK;

function installDock(ctx) {
  let helper = null;
  let helperStopping = false;
  let helperCrashed = false;
  let helperPath = ctx.dockHelperPath;
  let appearTimer = null;
  let powerHooks = false;
  let startedAt = 0;

  const settings = () => lib.normalizeDockSettings(ctx.getDockSettings());
  const windowsOnly = () => process.platform === "win32";

  const dockLog = (msg) => {
    if (typeof ctx.diagLog === "function") ctx.diagLog(`[Dock] ${msg}`);
    try {
      const dir = typeof ctx.app?.getPath === "function" ? ctx.app.getPath("userData") : null;
      if (!dir) return;
      const file = path.join(dir, "dock.log");
      fs.appendFile(file, `[${new Date().toISOString()}] ${msg}\n`, () => {});
    } catch { /* ignore */ }
  };

  const configDir = () => {
    try {
      if (typeof ctx.app?.getPath === "function") {
        return path.join(ctx.app.getPath("userData"), "muelle");
      }
    } catch { /* ignore */ }
    return path.join(__dirname, "..", "muelle-config");
  };

  const resolveHelper = () => {
    const preferred = ctx.dockHelperPath;
    const resources = typeof process.resourcesPath === "string" ? process.resourcesPath : "";
    const unpackedDir = path.join(__dirname, "bin").replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    const found = lib.resolveNativeHelper(lib.MUELLE_EXE, [
      preferred ? path.dirname(preferred) : "",
      unpackedDir,
      path.join(__dirname, "bin"),
      resources ? path.join(resources, "app.asar.unpacked", "backend", "bin") : "",
      resources ? path.join(resources, "bin") : "",
    ]);
    helperPath = found || preferred;
    return helperPath;
  };

  const runMuelleOnce = (args, timeoutMs) => {
    const exe = resolveHelper();
    if (!exe || !fs.existsSync(exe)) return -1;
    try {
      const result = spawnSync(exe, args, {
        windowsHide: true,
        timeout: timeoutMs || 8000,
        env: lib.muelleEnv(configDir()),
        stdio: "ignore",
      });
      return typeof result.status === "number" ? result.status : -1;
    } catch (err) {
      dockLog(`muelle ${args.join(" ")} falhou (${err && err.message ? err.message : err})`);
      return -1;
    }
  };

  const restoreTaskbarOnce = () => {
    if (!windowsOnly()) return;
    const code = runMuelleOnce(["--restore"], 8000);
    dockLog(code === 0 ? "barra do Windows restaurada (--restore)" : `restore código ${code}`);
  };

  const quitMuelle = () => {
    if (!windowsOnly()) return;
    runMuelleOnce(["--quit"], 5000);
    runMuelleOnce(["--autostart", "off"], 4000);
  };

  const writeConfig = (resolvedWeatherCity) => {
    const extras = { language: typeof ctx.language === "function" ? ctx.language() : "" };
    if (resolvedWeatherCity) extras.resolvedWeatherCity = resolvedWeatherCity;
    try {
      const file = lib.writeMuelleConfig(configDir(), settings(), extras);
      dockLog(`config ${file}`);
      return true;
    } catch (err) {
      dockLog(`config falhou (${err && err.message ? err.message : err})`);
      return false;
    }
  };

  const clearAppearWatch = () => {
    if (appearTimer) {
      clearTimeout(appearTimer);
      appearTimer = null;
    }
  };

  const failDock = (why) => {
    helperCrashed = true;
    clearAppearWatch();
    helperStopping = true;
    if (helper) {
      const child = helper;
      helper = null;
      try { if (child && !child.killed) child.kill(); } catch { /* ignore */ }
    }
    quitMuelle();
    restoreTaskbarOnce();
    ctx.diagLog(`[Dock] a desligar o módulo — ${why || "muelle saiu"}`);
    if (typeof ctx.disableDock === "function") ctx.disableDock(String(why || "muelle saiu"));
  };

  const startAppearWatch = () => {
    clearAppearWatch();
    appearTimer = setTimeout(() => {
      appearTimer = null;
      if (!settings().enabled || helperStopping || helperCrashed) return;
      if (lib.helperChildAlive(helper)) {
        dockLog("muelle ainda a correr — dock nativa assumida");
        return;
      }
      dockLog(`timeout ${lib.DOCK_APPEAR_TIMEOUT_MS}ms — processo do Muelle não ficou de pé`);
      failDock("timeout-visible");
    }, lib.DOCK_APPEAR_TIMEOUT_MS);
  };

  const startHelper = () => {
    if (!windowsOnly() || helper) return false;
    const exe = resolveHelper();
    if (!exe || !fs.existsSync(exe)) {
      dockLog(`muelle.exe ausente (${exe || ctx.dockHelperPath})`);
      failDock("helper-ausente");
      return false;
    }
    if (!writeConfig()) {
      failDock("config");
      return false;
    }
    dockLog(`muelle ${exe}`);
    helperStopping = false;
    startedAt = Date.now();
    const child = spawn(exe, [], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: lib.muelleEnv(configDir()),
    });
    helper = child;
    const onGone = (why, code) => {
      if (helper !== child) return;
      helper = null;
      clearAppearWatch();
      if (helperStopping) {
        restoreTaskbarOnce();
        return;
      }
      const quickOk = code === 0 && Date.now() - startedAt < 2500;
      if (quickOk) {
        dockLog("muelle saiu cedo com 0 — instância já existente ou recover");
        return;
      }
      failDock(why);
    };
    lib.guardHelperPipes(child, (err) => {
      const code = err && err.code;
      ctx.diagLog(`[Dock] pipe ${code || (err && err.message) || "error"}`);
    });
    if (child.stdout) {
      child.stdout.on("data", (chunk) => {
        const text = String(chunk || "").trim();
        if (text) ctx.diagLog(`[Dock] stdout ${text.slice(0, 400)}`);
      });
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk) => {
        const text = String(chunk || "").trim();
        if (text) ctx.diagLog(`[Dock] stderr ${text.slice(0, 400)}`);
      });
    }
    child.on("exit", (code, signal) => onGone(`código ${code}${signal ? `/${signal}` : ""}`, code));
    child.on("close", () => {
      if (helper === child) onGone("close");
    });
    startAppearWatch();
    setTimeout(() => {
      if (helperStopping || helperCrashed) return;
      runMuelleOnce(["--autostart", "off"], 4000);
    }, 1500);
    return true;
  };

  const stopHelper = () => {
    helperStopping = true;
    clearAppearWatch();
    const child = helper;
    helper = null;
    quitMuelle();
    try { if (child && !child.killed) child.kill(); } catch { /* ignore */ }
    restoreTaskbarOnce();
  };

  const syncHelper = () => {
    const cfg = settings();
    if (!windowsOnly() || !cfg.enabled) {
      helperCrashed = false;
      clearAppearWatch();
      stopHelper();
      return;
    }
    if (helperCrashed) {
      restoreTaskbarOnce();
      return;
    }
    writeConfig();
    const query = lib.cleanCity(cfg.weatherCity);
    const pending = lib.weatherCityPending(configDir(), cfg);
    if (!lib.helperChildAlive(helper)) {
      helper = null;
      startHelper();
      if (pending && query) void resolveWeatherCity(query);
      return;
    }
    const reloaded = runMuelleOnce(["--reload"], 3000);
    dockLog(
      reloaded === 0
        ? "muelle já activo — config recarregada"
        : `muelle já activo — --reload código ${reloaded}`,
    );
    if (pending && query) void resolveWeatherCity(query);
  };

  const cityCache = new Map();
  const resolveWeatherCity = async (query) => {
    const key = query.toLowerCase();
    let resolved = cityCache.get(key) || null;
    if (!resolved) {
      try {
        resolved = await lib.geocodeWeatherCity(query);
      } catch (err) {
        dockLog(`cidade do clima (${err && err.message ? err.message : err})`);
        return;
      }
      if (resolved) cityCache.set(key, resolved);
    }
    if (!resolved) return;
    if (lib.cleanCity(settings().weatherCity).toLowerCase() !== key) return;
    if (!writeConfig(resolved)) return;
    if (!lib.helperChildAlive(helper)) return;
    runMuelleOnce(["--reload"], 3000);
  };

  const attachPower = () => {
    if (powerHooks || !windowsOnly()) return;
    powerHooks = true;
    try {
      powerMonitor.on("shutdown", () => { stopHelper(); });
      powerMonitor.on("suspend", () => { /* o Muelle trata o lock/WTS */ });
    } catch { /* ignore */ }
  };

  restoreTaskbarOnce();
  attachPower();
  process.on("exit", () => {
    try {
      helperStopping = true;
      quitMuelle();
      restoreTaskbarOnce();
    } catch { /* ignore */ }
  });
  queueMicrotask(() => {
    if (settings().enabled) syncHelper();
  });

  return {
    sync: syncHelper,
    dispose: () => {
      clearAppearWatch();
      stopHelper();
    },
  };
}

module.exports = {
  DEFAULT_DOCK,
  installDock,
};
