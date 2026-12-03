# Muelle vendorizado no SwiftWheel

Cópia de [crafter-station/Muelle](https://github.com/crafter-station/Muelle) (MIT),
commit `e6f6e400b5886146ab29a9d0f57c0425746c68ec` (upstream v0.1.29).

O SwiftWheel embute `muelle.exe` no instalador Windows e liga/desliga o processo
pelo módulo Dock. O utilizador não instala o Muelle à parte.

## O que foi omitido da cópia

Pasta de settings Tauri (`apps/settings`), site Astro (`muelle/`), spikes,
packaging, scripts de release/signing, CI e metadados de agentes do upstream.
O workspace Cargo ficou só com `crates/*` e `apps/dock`. O `Cargo.lock` não
traz `muelle-settings` nem `spikes`. O SwiftWheel grava `checkUpdates: false`
e `autoUpdate: false`, por isso o actualizador não corre.

## Alterações locais

1. `Cargo.toml`: `members` sem `apps/settings/src-tauri` nem `spikes`.
2. `crates/muelle-config`: `MUELLE_CONFIG_DIR` aponta o `config.json` para a
   pasta de dados do SwiftWheel (`%APPDATA%\SwiftWheel\muelle`), em vez de
   `%APPDATA%\Muelle`.
3. `muelle --reload` pede à instância a correr que releia o `config.json`
   (`Muelle.ConfigChanged`, que o upstream já trata).
4. O SwiftWheel grava `aiUsage: false`. O `MenuBar::create` /
   `set_usage_enabled` só constroem o monitor de uso quando essa flag está
   ligada, por isso `usage/auth.rs` não lê credenciais. `muelle --usage-worker`
   responde com erro e não chama `usage::worker_main`.
5. `checkUpdates` e `autoUpdate` ficam `false` no JSON que o SwiftWheel grava.
6. Tecla Win / Start (`HSHELL_TASKMAN`): com auto-ocultar, a dock volta a
   aparecer por cima da janela, sem reservar AppBar (não redimensiona o
   app maximizado). Graça de 450 ms. Enquanto o Iniciar está aberto, o
   fantasma da barra do Windows (`WS_EX_LAYERED`, alpha 0) é reaplicado.
7. `menuBar`, `menuBarAllDisplays`, `mascot`, `mascotAlwaysVisible`,
   `weather`, `iconSize`, `magnifiedSize` e `dockDensity` seguem o
   config-v2. O padrão, quando a chave falta, é dock compacta (ícone 28),
   sem barra, sem mascote e sem clima. Um valor já gravado não é reposto
   ao reiniciar. `aiUsage`, `checkUpdates` e `autoUpdate` continuam `false`
   e a dock continua embaixo.
8. A janela do mascote (`MuelleMascot`) não usa `WS_EX_LAYERED` (com essa
   flag o compositor deixava a janela topmost vazia) nem um `WS_EX_TOPMOST`
   próprio quando tem dono. O companheiro fica acima da janela da dock.
9. O cartão de clima, quando a menuBar está visível, fica na barra à
   esquerda do relógio. A cidade vem de Definições (`weatherCity`), geocodificada
   pelo SwiftWheel para `weatherLocationMode: city`.

A dock e a menuBar seguem o `Config::default()` deste commit, com as
excepções acima. A licença MIT original está em [LICENSE](LICENSE).
