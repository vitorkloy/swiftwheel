"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const lib = require("./dock-lib.cjs");
const prefs = require("./prefs.cjs");

const root = path.join(__dirname, "..");

describe("dock-lib", () => {
  it("defaults: desligada, smart hide, magnificação, embaixo, ícone 28, sem barra nem mascote", () => {
    const cfg = lib.normalizeDockSettings(undefined);
    assert.equal(cfg.enabled, false);
    assert.equal(cfg.autoHide, false);
    assert.equal(cfg.autoHideDelayMs, 80);
    assert.equal(cfg.magnification, true);
    assert.equal(cfg.iconSize, 28);
    assert.equal(cfg.magnifiedSize, undefined);
    assert.equal(cfg.position, "bottom");
    assert.equal(cfg.menuBar, false);
    assert.equal(cfg.menuBarMusic, true);
    assert.equal(cfg.menuBarIslandStyle, "notch");
    assert.equal(cfg.menuBarAutoHide, false);
    assert.equal(cfg.menuBarAllDisplays, true);
    assert.equal(cfg.menuBarNotifications, false);
    assert.equal(cfg.dockDensity, "compact");
    assert.equal(cfg.mascot, false);
    assert.equal(cfg.mascotAlwaysVisible, false);
    assert.equal(cfg.weather, false);
    assert.equal(lib.normalizeDockSettings({ position: "left" }).position, "bottom");
    assert.equal(lib.normalizeDockSettings({ position: "right" }).position, "bottom");
    assert.deepEqual(cfg.pins, []);
    assert.equal(cfg.pinsSeeded, false);
  });

  it("preset antigo 40 px / auto-hide sobe para o default do Muelle", () => {
    const cfg = lib.normalizeDockSettings({
      enabled: true,
      iconSize: 40,
      magnification: false,
      autoHide: true,
      autoHideDelayMs: 150,
      pins: [{ command: "notepad" }],
    });
    assert.equal(cfg.iconSize, 28);
    assert.equal(cfg.magnification, true);
    assert.equal(cfg.autoHide, false);
    assert.equal(cfg.autoHideDelayMs, 80);
    assert.equal(cfg.pins[0].command, "notepad");
    const custom = lib.normalizeDockSettings({
      iconSize: 64,
      magnification: false,
      autoHide: true,
      autoHideDelayMs: 150,
    });
    assert.equal(custom.iconSize, 64);
    assert.equal(custom.autoHide, true);
    assert.equal(custom.magnification, false);
  });

  it("menuBar desligada fica desligada; o estilo de ilha estreita não volta", () => {
    const mapped = lib.muelleConfigFromDock({
      enabled: true,
      menuBar: false,
      menuBarAllDisplays: false,
      menuBarIslandStyle: "bubble",
    });
    assert.equal(mapped.menuBar, false);
    assert.equal(mapped.menuBarAllDisplays, false);
    assert.equal(mapped.menuBarMusic, true);
    assert.equal(mapped.menuBarIslandStyle, "notch");
    assert.equal(mapped.menuBarAutoHide, false);
    assert.equal(mapped.aiUsage, false);
    assert.equal(lib.normalizeDockSettings({ menuBarIslandStyle: "weird" }).menuBarIslandStyle, "notch");
    assert.equal(lib.normalizeDockSettings({}).menuBar, false);
    assert.equal(lib.normalizeDockSettings({ menuBar: false }).menuBar, false);
    assert.equal(lib.normalizeDockSettings({ menuBarAllDisplays: false }).menuBarAllDisplays, false);
  });

  it("pins vazios depois de pinsSeeded não voltam à semente", () => {
    const seed = [{ id: "s1", label: "Edge", command: "msedge" }];
    assert.equal(lib.pinsForMerge({ pins: [], pinsSeeded: false }, seed).length, 1);
    assert.equal(lib.pinsForMerge({ pins: [], pinsSeeded: true }, seed).length, 0);
    assert.equal(lib.pinsForMerge({ pins: [{ command: "notepad" }], pinsSeeded: false }, seed)[0].command, "notepad");
  });

  it("preserva pins e recusa comando vazio", () => {
    const cfg = lib.normalizeDockSettings({
      enabled: true,
      pins: [
        { id: "a", label: "Edge", command: "msedge" },
        { label: "vazio", command: "  " },
      ],
    });
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.pins.length, 1);
    assert.equal(cfg.pins[0].command, "msedge");
  });
});

describe("muelle config mapping", () => {
  it("mapeia tamanho, auto-hide e magnificação; sempre embaixo; IA desligada", () => {
    const mapped = lib.muelleConfigFromDock({
      enabled: true,
      iconSize: 56,
      magnification: true,
      autoHide: true,
      autoHideDelayMs: 150,
      position: "left",
    }, { language: "pt" });
    assert.equal(mapped.iconSize, 56);
    assert.equal(mapped.magnification, true);
    assert.equal(mapped.magnifiedSize, undefined);
    assert.equal(lib.magnifiedSizeFor(56), 90);
    assert.equal(mapped.autoHide, true);
    assert.equal(mapped.smartHide, false);
    assert.equal(mapped.dockPosition, "bottom");
    assert.equal(mapped.dockDensity, "compact");
    assert.equal(mapped.dockEdgeGap, 8);
    assert.equal(mapped.dockAutoHideSpeed, "normal");
    assert.equal(mapped.menuBar, false);
    assert.equal(mapped.menuBarMusic, true);
    assert.equal(mapped.menuBarIslandStyle, "notch");
    assert.equal(mapped.menuBarAllDisplays, true);
    assert.equal(mapped.mascot, false);
    assert.equal(mapped.mascotAlwaysVisible, false);
    assert.equal(mapped.weather, false);
    assert.equal(mapped.accessoryBattery, false);
    assert.equal(mapped.aiUsage, false);
    assert.equal(mapped.checkUpdates, false);
    assert.equal(mapped.autoUpdate, false);
    assert.equal(mapped.language, "pt");
    assert.equal(mapped.pinned, undefined);
    const fresh = lib.mergeMuelleConfig(null, mapped);
    assert.equal(fresh.magnifiedSize, 90);
    assert.equal(fresh.mascotCharacter, "santa");
    assert.equal(fresh.aiUsage, false);
  });

  it("sem auto-hide clássico grava smart hide e velocidade fast, como o Muelle", () => {
    const mapped = lib.muelleConfigFromDock({ autoHide: false, autoHideDelayMs: 400 });
    assert.equal(mapped.autoHide, false);
    assert.equal(mapped.smartHide, true);
    assert.equal(mapped.dockAutoHideSpeed, "fast");
    assert.equal(mapped.iconSize, 28);
    assert.equal(mapped.magnifiedSize, undefined);
    assert.equal(lib.mergeMuelleConfig(null, mapped).magnifiedSize, lib.magnifiedSizeFor(28));
    assert.equal(mapped.aiUsage, false);
  });

  it("delay curto → fast, longo → smooth", () => {
    assert.equal(lib.muelleAutoHideSpeed(80), "fast");
    assert.equal(lib.muelleAutoHideSpeed(150), "normal");
    assert.equal(lib.muelleAutoHideSpeed(400), "smooth");
  });

  it("pinsSeeded grava pinned; merge recusa chaves de segredo e trava só a IA", () => {
    const mapped = lib.muelleConfigFromDock({
      pinsSeeded: true,
      pins: [{ command: "C:\\\\Windows\\\\notepad.exe" }],
      menuBar: false,
      menuBarIslandStyle: "bubble",
    });
    assert.deepEqual(mapped.pinned, ["C:\\\\Windows\\\\notepad.exe"]);
    assert.equal(mapped.menuBar, false);
    assert.equal(mapped.menuBarMusic, true);
    assert.equal(mapped.menuBarIslandStyle, "notch");
    assert.equal(mapped.aiUsage, false);
    const merged = lib.mergeMuelleConfig({
      mascot: true,
      menuBar: false,
      menuBarMusic: false,
      aiUsage: true,
      apiToken: "nope",
      sessionCookie: "nope",
      menuBarClockTarget: "C:\\\\Apps\\\\Calendar.lnk",
      pinned: ["old"],
    }, mapped);
    assert.equal(merged.mascot, false);
    assert.equal(merged.menuBar, false);
    assert.equal(merged.menuBarMusic, true);
    assert.equal(merged.menuBarIslandStyle, "notch");
    assert.equal(merged.menuBarAllDisplays, true);
    assert.equal(merged.weather, false);
    assert.equal(merged.dockDensity, "compact");
    assert.equal(merged.accessoryBattery, false);
    assert.equal(merged.aiUsage, false);
    assert.equal(merged.menuBarClockTarget, "C:\\\\Apps\\\\Calendar.lnk");
    assert.equal(merged.apiToken, undefined);
    assert.equal(merged.sessionCookie, undefined);
    assert.deepEqual(merged.pinned, ["C:\\\\Windows\\\\notepad.exe"]);
  });

  it("writeMuelleConfig grava JSON sem chaves de credencial", () => {
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "muelle-cfg-"));
    fs.writeFileSync(path.join(tmp, "config.json"), JSON.stringify({
      menuBar: true,
      authToken: "secret",
      iconSize: 40,
    }));
    const file = lib.writeMuelleConfig(tmp, { iconSize: 48, autoHide: false, position: "right" }, { language: "en" });
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(json.iconSize, 48);
    assert.equal(json.magnifiedSize, lib.magnifiedSizeFor(48));
    assert.equal(json.autoHide, false);
    assert.equal(json.smartHide, true);
    assert.equal(json.dockPosition, "bottom");
    assert.equal(json.dockDensity, "compact");
    assert.equal(json.menuBar, false);
    assert.equal(json.menuBarMusic, true);
    assert.equal(json.menuBarIslandStyle, "notch");
    assert.equal(json.mascot, false);
    assert.equal(json.mascotAlwaysVisible, false);
    assert.equal(json.weather, false);
    assert.equal(json.aiUsage, false);
    assert.equal(json.language, "en");
    assert.equal(json.authToken, undefined);
    assert.equal(json.checkUpdates, false);
    assert.equal(json.autoUpdate, false);
    const island = lib.writeMuelleConfig(tmp, { menuBar: false, menuBarAllDisplays: false, menuBarIslandStyle: "bubble" }, { language: "pt" });
    const islandJson = JSON.parse(fs.readFileSync(island, "utf8"));
    assert.equal(islandJson.menuBar, false);
    assert.equal(islandJson.menuBarMusic, true);
    assert.equal(islandJson.menuBarIslandStyle, "notch");
    assert.equal(islandJson.menuBarAllDisplays, false);
    const again = JSON.parse(fs.readFileSync(
      lib.writeMuelleConfig(tmp, { menuBar: false, menuBarAllDisplays: false }, { language: "pt" }),
      "utf8",
    ));
    assert.equal(again.menuBar, false);
    assert.equal(again.menuBarAllDisplays, false);
    assert.equal(again.aiUsage, false);
    assert.equal(islandJson.aiUsage, false);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("mascote, clima, tamanho e densidade do config-v2 sobrevivem ao próximo arranque", () => {
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "muelle-persist-"));
    const prefs = {
      iconSize: 28,
      magnifiedSize: 40,
      dockDensity: "compact",
      menuBar: false,
      mascot: false,
      mascotAlwaysVisible: false,
      weather: false,
    };
    const file = lib.writeMuelleConfig(tmp, prefs, { language: "pt" });
    const mid = JSON.parse(fs.readFileSync(file, "utf8"));
    mid.mascot = true;
    mid.mascotAlwaysVisible = true;
    mid.weather = true;
    mid.dockDensity = "normal";
    mid.iconSize = 48;
    mid.magnifiedSize = 77;
    mid.menuBar = true;
    mid.menuBarClockTarget = "C:\\\\Apps\\\\Calendar.lnk";
    mid.mascotCharacter = "cat";
    mid.apiToken = "nope";
    fs.writeFileSync(file, JSON.stringify(mid));
    const again = JSON.parse(fs.readFileSync(lib.writeMuelleConfig(tmp, prefs, { language: "pt" }), "utf8"));
    assert.equal(again.iconSize, 28);
    assert.equal(again.magnifiedSize, 40);
    assert.equal(again.dockDensity, "compact");
    assert.equal(again.menuBar, false);
    assert.equal(again.mascot, false);
    assert.equal(again.mascotAlwaysVisible, false);
    assert.equal(again.weather, false);
    assert.equal(again.mascotCharacter, "cat");
    assert.equal(again.menuBarClockTarget, "C:\\\\Apps\\\\Calendar.lnk");
    assert.equal(again.apiToken, undefined);
    assert.equal(again.aiUsage, false);
    assert.equal(again.checkUpdates, false);
    assert.equal(again.autoUpdate, false);
    assert.equal(again.dockPosition, "bottom");
    const on = JSON.parse(fs.readFileSync(lib.writeMuelleConfig(tmp, {
      iconSize: 64,
      magnifiedSize: 100,
      dockDensity: "spacious",
      menuBar: true,
      mascot: true,
      mascotAlwaysVisible: true,
      weather: true,
    }, { language: "pt" }), "utf8"));
    assert.equal(on.iconSize, 64);
    assert.equal(on.magnifiedSize, 100);
    assert.equal(on.dockDensity, "spacious");
    assert.equal(on.menuBar, true);
    assert.equal(on.mascot, true);
    assert.equal(on.mascotAlwaysVisible, true);
    assert.equal(on.weather, true);
    assert.equal(on.aiUsage, false);
    const kept = lib.mergeMuelleConfig({
      magnifiedSize: 60,
      mascotCharacter: "cat",
      menuBarClockTarget: "keep",
    }, lib.muelleConfigFromDock({ iconSize: 28, mascot: false, weather: false, dockDensity: "compact", menuBar: false }));
    assert.equal(kept.magnifiedSize, 60);
    assert.equal(kept.mascotCharacter, "cat");
    assert.equal(kept.menuBarClockTarget, "keep");
    assert.equal(kept.iconSize, 28);
    assert.equal(kept.mascot, false);
    assert.equal(kept.aiUsage, false);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("cidade do clima: resolução grava coordenadas; vazio não apaga cidade alheia", () => {
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "muelle-city-"));
    const city = {
      label: "São Paulo, Brasil",
      latitudeE2: -2355,
      longitudeE2: -4663,
      timezone: "America/Sao_Paulo",
    };
    const file = lib.writeMuelleConfig(tmp, { weatherCity: "São Paulo" }, { resolvedWeatherCity: city });
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(json.weatherLocationMode, "city");
    assert.equal(json.weatherCity.label, "São Paulo, Brasil");
    assert.equal(json.weatherCity.latitudeE2, -2355);
    assert.equal(json.weatherCity.longitudeE2, -4663);
    assert.equal(json.weatherCity.timezone, "America/Sao_Paulo");
    assert.equal(json.weatherCityQuery, "São Paulo");
    assert.equal(json.aiUsage, false);
    const kept = JSON.parse(fs.readFileSync(
      lib.writeMuelleConfig(tmp, { weatherCity: "São Paulo" }, {}),
      "utf8",
    ));
    assert.equal(kept.weatherCity.latitudeE2, -2355);
    assert.equal(kept.weatherLocationMode, "city");
    assert.equal(lib.weatherCityPending(tmp, { weatherCity: "São Paulo" }), false);
    assert.equal(lib.weatherCityPending(tmp, { weatherCity: "Rio" }), true);
    fs.writeFileSync(path.join(tmp, "config.json"), JSON.stringify({
      weatherLocationMode: "city",
      weatherCity: { label: "Lisboa", latitudeE2: 3872, longitudeE2: -914 },
    }));
    const foreign = JSON.parse(fs.readFileSync(
      lib.writeMuelleConfig(tmp, { weatherCity: "" }, {}),
      "utf8",
    ));
    assert.equal(foreign.weatherCity.label, "Lisboa");
    assert.equal(foreign.weatherLocationMode, "city");
    lib.writeMuelleConfig(tmp, { weatherCity: "São Paulo" }, { resolvedWeatherCity: city });
    const cleared = JSON.parse(fs.readFileSync(
      lib.writeMuelleConfig(tmp, { weatherCity: "  " }, {}),
      "utf8",
    ));
    assert.equal(cleared.weatherCity, undefined);
    assert.equal(cleared.weatherCityQuery, undefined);
    assert.equal(cleared.weatherLocationMode, "auto");
    const rejected = JSON.parse(fs.readFileSync(
      lib.writeMuelleConfig(tmp, { weatherCity: "Lugar" }, {
        resolvedWeatherCity: { label: "Lugar", latitudeE2: 99999, longitudeE2: 0 },
      }),
      "utf8",
    ));
    assert.equal(rejected.weatherLocationMode, "auto");
    assert.equal(rejected.weatherCity, undefined);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});

describe("helper pipes", () => {
  it("não escreve em stdin destruído", () => {
    assert.equal(lib.helperStdinWritable(null), false);
    assert.equal(lib.writeHelperLine(null, "x"), false);
  });

  it("guardHelperPipes engole error no stdin sem lançar", () => {
    const child = new EventEmitter();
    child.stdin = new EventEmitter();
    const seen = [];
    lib.guardHelperPipes(child, (err) => seen.push(err && err.code));
    const err = new Error("write EPIPE");
    err.code = "EPIPE";
    child.stdin.emit("error", err);
    child.emit("error", err);
    assert.deepEqual(seen, ["EPIPE", "EPIPE"]);
  });

  it("resolveNativeHelper escolhe o primeiro exe que existe", () => {
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "dock-helper-"));
    const missing = path.join(tmp, "missing");
    const present = path.join(tmp, "present");
    fs.mkdirSync(present);
    fs.writeFileSync(path.join(present, "muelle.exe"), "x");
    assert.equal(lib.resolveNativeHelper("muelle.exe", [missing, present]), path.join(present, "muelle.exe"));
    assert.equal(lib.resolveNativeHelper("muelle.exe", [missing]), null);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("timeout de aparecimento cobre o arranque nativo", () => {
    assert.equal(lib.DOCK_APPEAR_TIMEOUT_MS, 8000);
  });

  it("helperChildAlive exige processo ainda a correr", () => {
    assert.equal(lib.helperChildAlive(null), false);
    assert.equal(lib.helperChildAlive({ killed: true, exitCode: null, pid: 12 }), false);
    assert.equal(lib.helperChildAlive({ killed: false, exitCode: 1, pid: 12 }), false);
    assert.equal(lib.helperChildAlive({ killed: false, exitCode: null, pid: 12 }), true);
  });
});

describe("prefs.dock", () => {
  it("módulo Dock nasce desligado, mesmo sem chave", () => {
    const modules = prefs.normalizeModules({});
    assert.equal(modules.dock, false);
    assert.equal(prefs.moduleOn({}, "dock"), false);
    assert.equal(prefs.moduleOn({ dock: true }, "dock"), true);
  });

  it("herda dock.enabled de um config antigo sem modules.dock", () => {
    const modules = prefs.normalizeModules({}, { enabled: true }, { enabled: true }, { enabled: true });
    assert.equal(modules.dock, true);
  });
});

describe("muelle vendorizado", () => {
  const cargo = fs.readFileSync(path.join(root, "native", "muelle", "Cargo.toml"), "utf8");
  const license = fs.readFileSync(path.join(root, "native", "muelle", "LICENSE"), "utf8");
  const mainRs = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "main.rs"), "utf8");
  const configRs = fs.readFileSync(path.join(root, "native", "muelle", "crates", "muelle-config", "src", "lib.rs"), "utf8");
  const dockMain = fs.readFileSync(path.join(__dirname, "dock.cjs"), "utf8");
  const settings = fs.readFileSync(path.join(root, "src", "components", "PrecisionSettings.tsx"), "utf8");
  const buildScript = fs.readFileSync(path.join(root, "scripts", "build-muelle.cjs"), "utf8");
  const pkg = fs.readFileSync(path.join(root, "package.json"), "utf8");
  const yml = fs.readFileSync(path.join(root, ".github", "workflows", "build-windows.yml"), "utf8");
  const installer = fs.readFileSync(path.join(root, "nsis", "installer.nsh"), "utf8");

  it("traz LICENSE MIT e créditos", () => {
    assert.match(license, /MIT License/);
    assert.match(license, /Muelle contributors/);
    assert.equal(fs.existsSync(path.join(root, "THIRD_PARTY.md")), true);
    const third = fs.readFileSync(path.join(root, "THIRD_PARTY.md"), "utf8");
    assert.match(third, /Muelle/);
    assert.match(third, /MIT/);
    assert.match(third, /crafter-station\/Muelle/);
  });

  it("workspace Cargo só compila o dock, sem settings Tauri", () => {
    assert.match(cargo, /apps\/dock/);
    assert.doesNotMatch(cargo, /apps\/settings/);
    assert.doesNotMatch(cargo, /spikes/);
    assert.match(cargo, /license = "MIT"/);
    assert.match(cargo, /version = "0.1.29"/);
    const lock = fs.readFileSync(path.join(root, "native", "muelle", "Cargo.lock"), "utf8");
    assert.doesNotMatch(lock, /name = "muelle-settings"/);
    assert.doesNotMatch(lock, /name = "spikes"/);
  });

  it("CLI restaura a barra e aceita MUELLE_CONFIG_DIR", () => {
    assert.match(mainRs, /--restore/);
    assert.match(mainRs, /--quit/);
    assert.match(mainRs, /--reload/);
    assert.match(mainRs, /--guard/);
    assert.match(mainRs, /el panel de uso de IA está desactivado en esta copia/);
    assert.doesNotMatch(mainRs, /\["--usage-worker"\] => usage::worker_main\(\)/);
    assert.match(configRs, /MUELLE_CONFIG_DIR/);
    assert.doesNotMatch(mainRs, /SHAppBarMessage/);
  });

  it("o módulo liga o Muelle, restaura no crash e não usa vor-dock", () => {
    assert.match(dockMain, /muelle\.exe/);
    assert.match(dockMain, /--restore/);
    assert.match(dockMain, /--quit/);
    assert.match(dockMain, /disableDock/);
    assert.match(dockMain, /helperCrashed/);
    assert.match(dockMain, /timeout-visible/);
    assert.match(dockMain, /MUELLE_CONFIG_DIR|muelleEnv/);
    assert.match(dockMain, /--reload/);
    assert.doesNotMatch(dockMain, /--usage-worker/);
    assert.match(dockMain, /Sem janela Electron/);
    assert.match(installer, /muelle\.exe/);
    assert.doesNotMatch(dockMain, /vor-dock/);
    assert.doesNotMatch(dockMain, /BrowserWindow/);
    assert.doesNotMatch(dockMain, /helperRestarts/);
    assert.doesNotMatch(dockMain, /setTimeout\(\s*\(\)\s*=>\s*startHelper/);
    assert.equal(fs.existsSync(path.join(root, "native", "vor-dock.cs")), false);
    assert.equal(fs.existsSync(path.join(root, "scripts", "build-dock-helper.cjs")), false);
    assert.equal(fs.existsSync(path.join(root, "dock.html")), false);
    assert.equal(fs.existsSync(path.join(root, "src", "dock", "DockApp.tsx")), false);
    assert.equal(fs.existsSync(path.join(root, "native", "muelle", "apps", "dock", "src", "status_cluster.rs")), false);
    assert.equal(fs.existsSync(path.join(root, "native", "muelle", "crates", "muelle-shell", "src", "overflow.rs")), false);
    assert.equal(fs.existsSync(path.join(root, "native", "muelle", "apps", "dock", "src", "tray.rs")), true);
    const electron = fs.readFileSync(path.join(root, "backend", "electron-main.js"), "utf8");
    assert.doesNotMatch(electron, /--usage-worker/);
    assert.doesNotMatch(dockMain, /read_credentials/);
    const menubar = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "menubar.rs"), "utf8");
    assert.doesNotMatch(menubar, /fn compact_island_span/);
    assert.doesNotMatch(menubar, /ISLAND_REST_FRACTION/);
    assert.match(configRs, /ai_usage: true/);
    assert.match(configRs, /weather: true/);
    assert.match(configRs, /mascot_always_visible: true/);
    assert.match(configRs, /accessory_battery: false/);
    assert.match(configRs, /MascotCharacter::Santa/);
    const prefsRs = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "app", "preferences.rs"), "utf8");
    assert.match(prefsRs, /set_usage_enabled\(&self\.gfx, self\.config\.ai_usage\)/);
  });

  it("Definições mapeiam o que o Muelle entende e não expõem lift/monitor", () => {
    assert.match(settings, /id: 'dock'/);
    assert.match(settings, /dock-enabled/);
    assert.match(settings, /dock-icon/);
    assert.match(settings, /dock-mag/);
    assert.match(settings, /dock-autohide/);
    assert.doesNotMatch(settings, /dock-island/);
    assert.doesNotMatch(settings, /dock-island-style/);
    assert.doesNotMatch(settings, /topo-centro/);
    assert.doesNotMatch(settings, /dock-position/);
    assert.doesNotMatch(settings, /dock-lift/);
    assert.doesNotMatch(settings, /dock-monitor/);
    assert.doesNotMatch(settings, /aiUsage/);
    assert.match(settings, /Muelle/);
    assert.match(settings, /Ocultar automaticamente/);
    assert.match(settings, /barra de menu nativa/);
    assert.match(settings, /uso de IA fica desligado/);
    assert.doesNotMatch(settings, /O Iniciar e a Pesquisa/);
    assert.doesNotMatch(settings, /Mascote, tempo e uso de IA/);
  });

  it("CI Windows instala Rust e o build empacota muelle.exe", () => {
    assert.match(buildScript, /cargo/);
    assert.match(buildScript, /x86_64-pc-windows-msvc/);
    assert.match(buildScript, /muelle\.exe/);
    assert.match(pkg, /build-muelle\.cjs/);
    assert.doesNotMatch(pkg, /build-dock-helper/);
    assert.match(yml, /dtolnay\/rust-toolchain|rust-toolchain/);
    assert.match(yml, /x86_64-pc-windows-msvc/);
    assert.match(yml, /name: Unit tests\s+shell: bash/);
  });
});

describe("ci", () => {
  it("unit tests no workflow usam shell bash", () => {
    const yml = fs.readFileSync(path.join(root, ".github", "workflows", "build-windows.yml"), "utf8");
    assert.match(yml, /name: Unit tests\s+shell: bash/);
  });
});
