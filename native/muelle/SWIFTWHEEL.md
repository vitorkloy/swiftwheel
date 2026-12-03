# Muelle vendorizado no SwiftWheel

Cópia de [crafter-station/Muelle](https://github.com/crafter-station/Muelle) (MIT),
commit `e6f6e400b5886146ab29a9d0f57c0425746c68ec` (upstream v0.1.29).

O SwiftWheel embute `muelle.exe` no instalador Windows e liga/desliga o processo
pelo módulo Dock. O utilizador não instala o Muelle à parte.

## O que foi omitido da cópia

Pasta de settings Tauri (`apps/settings`), site Astro (`muelle/`), spikes,
packaging, scripts de release/signing, CI e metadados de agentes do upstream.
O workspace Cargo ficou só com `crates/*` e `apps/dock`. O `Cargo.lock` não
traz `muelle-settings` nem `spikes`. Sem `muelle-settings.exe`, o dock não
corre o actualizador mesmo com `checkUpdates` / `autoUpdate` no default.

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

A dock, a menuBar e o resto dos defaults visuais seguem o `Config::default()`
deste commit. A licença MIT original está em [LICENSE](LICENSE).
