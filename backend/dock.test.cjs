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
  it("defaults: desligada, auto-hide, sem magnificação, embaixo, ícone 40", () => {
    const cfg = lib.normalizeDockSettings(undefined);
    assert.equal(cfg.enabled, false);
    assert.equal(cfg.autoHide, true);
    assert.equal(cfg.autoHideDelayMs, 150);
    assert.equal(cfg.magnification, false);
    assert.equal(cfg.iconSize, 40);
    assert.equal(cfg.position, "bottom");
    assert.equal(cfg.menuBar, false);
    assert.equal(cfg.menuBarMusic, false);
    assert.equal(cfg.menuBarIslandStyle, "notch");
    assert.equal(cfg.menuBarAutoHide, false);
    assert.equal(cfg.menuBarAllDisplays, false);
    assert.equal(cfg.menuBarNotifications, false);
    assert.equal(lib.normalizeDockSettings({ position: "left" }).position, "bottom");
    assert.equal(lib.normalizeDockSettings({ position: "right" }).position, "bottom");
    assert.deepEqual(cfg.pins, []);
    assert.equal(cfg.pinsSeeded, false);
  });

  it("ilha nasce desligada em config antiga e aceita notch/bubble", () => {
    const legacy = lib.normalizeDockSettings({ enabled: true, iconSize: 32 });
    assert.equal(legacy.menuBar, false);
    assert.equal(legacy.menuBarMusic, false);
    const on = lib.normalizeDockSettings({
      menuBar: true,
      menuBarIslandStyle: "bubble",
      menuBarAutoHide: true,
      menuBarAllDisplays: true,
      menuBarNotifications: true,
    });
    assert.equal(on.menuBar, true);
    assert.equal(on.menuBarMusic, true);
    assert.equal(on.menuBarIslandStyle, "bubble");
    assert.equal(on.menuBarAutoHide, true);
    assert.equal(on.menuBarAllDisplays, true);
    assert.equal(on.menuBarNotifications, true);
    assert.equal(lib.normalizeDockSettings({ menuBarIslandStyle: "weird" }).menuBarIslandStyle, "notch");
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
  it("mapeia tamanho, auto-hide e magnificação; sempre embaixo; extras desligados", () => {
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
    assert.equal(mapped.magnifiedSize, 90);
    assert.equal(mapped.autoHide, true);
    assert.equal(mapped.smartHide, false);
    assert.equal(mapped.dockPosition, "bottom");
    assert.equal(mapped.dockDensity, "compact");
    assert.equal(mapped.dockAutoHideSpeed, "normal");
    assert.equal(mapped.menuBar, false);
    assert.equal(mapped.menuBarMusic, false);
    assert.equal(mapped.menuBarIslandStyle, "notch");
    assert.equal(mapped.mascot, false);
    assert.equal(mapped.aiUsage, false);
    assert.equal(mapped.weather, false);
    assert.equal(mapped.checkUpdates, false);
    assert.equal(mapped.autoUpdate, false);
    assert.equal(mapped.language, "pt");
    assert.equal(mapped.pinned, undefined);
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
      menuBar: true,
      menuBarIslandStyle: "bubble",
    });
    assert.deepEqual(mapped.pinned, ["C:\\\\Windows\\\\notepad.exe"]);
    assert.equal(mapped.menuBar, true);
    assert.equal(mapped.menuBarMusic, true);
    assert.equal(mapped.menuBarIslandStyle, "bubble");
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
    assert.equal(merged.menuBar, true);
    assert.equal(merged.menuBarMusic, true);
    assert.equal(merged.menuBarIslandStyle, "bubble");
    assert.equal(merged.aiUsage, false);
    assert.equal(merged.menuBarClockTarget, undefined);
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
    assert.equal(json.autoHide, false);
    assert.equal(json.dockPosition, "bottom");
    assert.equal(json.dockDensity, "compact");
    assert.equal(json.menuBar, false);
    assert.equal(json.menuBarMusic, false);
    assert.equal(json.aiUsage, false);
    assert.equal(json.language, "en");
    assert.equal(json.authToken, undefined);
    const island = lib.writeMuelleConfig(tmp, { menuBar: true, menuBarIslandStyle: "notch" }, { language: "pt" });
    const islandJson = JSON.parse(fs.readFileSync(island, "utf8"));
    assert.equal(islandJson.menuBar, true);
    assert.equal(islandJson.menuBarMusic, true);
    assert.equal(islandJson.menuBarIslandStyle, "notch");
    assert.equal(islandJson.menuBarAllDisplays, false);
    assert.equal(islandJson.aiUsage, false);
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
    const lock = fs.readFileSync(path.join(root, "native", "muelle", "Cargo.lock"), "utf8");
    assert.doesNotMatch(lock, /name = "muelle-settings"/);
    assert.doesNotMatch(lock, /name = "spikes"/);
  });

  it("CLI restaura a barra e aceita MUELLE_CONFIG_DIR", () => {
    assert.match(mainRs, /--restore/);
    assert.match(mainRs, /--quit/);
    assert.match(mainRs, /--reload/);
    assert.match(mainRs, /--guard/);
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
    assert.equal(fs.existsSync(path.join(root, "native", "muelle", "apps", "dock", "src", "status_cluster.rs")), true);
    const tracker = fs.readFileSync(path.join(root, "native", "muelle", "crates", "muelle-shell", "src", "tracker.rs"), "utf8");
    const events = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "app", "events.rs"), "utf8");
    const activation = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "app", "activation.rs"), "utf8");
    const cluster = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "status_cluster.rs"), "utf8");
    assert.match(tracker, /fn start_menu_window/);
    assert.match(tracker, /fn win_key_down/);
    assert.match(events, /EVENT_OBJECT_UNCLOAKED/);
    assert.match(events, /start_menu_opened/);
    assert.match(events, /HSHELL_TASKMAN/);
    assert.match(activation, /START_GRACE/);
    assert.match(cluster, /glyph_or_text/);
    assert.match(cluster, /forget_tree/);
    assert.match(cluster, /0x8000_0013/);
    assert.match(cluster, /fn click_action/);
    assert.match(cluster, /overflow_anchor/);
    const drag = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "app", "drag.rs"), "utf8");
    assert.match(drag, /status_press\.take\(\)/);
    assert.match(drag, /click_action\(action\)/);
    assert.doesNotMatch(drag, /status\.click\(point\)/);
    const launcher = fs.readFileSync(path.join(root, "native", "muelle", "crates", "muelle-shell", "src", "launcher.rs"), "utf8");
    const overflow = fs.readFileSync(path.join(root, "native", "muelle", "crates", "muelle-shell", "src", "overflow.rs"), "utf8");
    assert.match(overflow, /request_native_overflow/);
    assert.match(overflow, /IUIAutomation/);
    assert.match(overflow, /NotifyIconOverflowButton/);
    assert.match(overflow, /Mostrar ícones ocultos/);
    assert.match(overflow, /is_overflow_target/);
    assert.match(overflow, /Quick settings/);
    assert.doesNotMatch(overflow, /VK_LWIN,\s*VK_A/);
    assert.doesNotMatch(launcher, /tap\(\&\[VK_SPACE\]\)/);
    assert.doesNotMatch(launcher, /tap\(\&\[VK_LWIN, VK_B\]\)/);
    assert.match(launcher, /overflow::request_native_overflow/);
    const menubar = fs.readFileSync(path.join(root, "native", "muelle", "apps", "dock", "src", "menubar.rs"), "utf8");
    assert.match(menubar, /Action::HiddenIcons/);
    assert.match(menubar, /toggle_hidden_icons/);
    assert.match(menubar, /fn compact_island_span/);
    assert.match(menubar, /ISLAND_REST_FRACTION: f32 = 0\.18/);
    assert.match(menubar, /look\.light = false/);
    assert.match(menubar, /fn reserves\(&self\) -> bool \{\s*false/);
    assert.doesNotMatch(menubar, /Theme::for_bar/);
  });

  it("Definições mapeiam o que o Muelle entende e não expõem lift/monitor", () => {
    assert.match(settings, /id: 'dock'/);
    assert.match(settings, /dock-enabled/);
    assert.match(settings, /dock-icon/);
    assert.match(settings, /dock-mag/);
    assert.match(settings, /dock-autohide/);
    assert.match(settings, /dock-island/);
    assert.match(settings, /dock-island-style/);
    assert.match(settings, /Notch/);
    assert.match(settings, /Bubble/);
    assert.doesNotMatch(settings, /dock-position/);
    assert.doesNotMatch(settings, /dock-lift/);
    assert.doesNotMatch(settings, /dock-monitor/);
    assert.doesNotMatch(settings, /aiUsage/);
    assert.match(settings, /Muelle/);
    assert.match(settings, /Ocultar automaticamente/);
    assert.match(settings, /O Iniciar e a Pesquisa/);
    assert.match(settings, /Ilha \/ barra superior/);
    assert.match(settings, /topo-centro/);
    assert.match(settings, /Mascote, tempo e uso de IA/);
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
