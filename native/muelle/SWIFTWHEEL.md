# Muelle vendorizado no SwiftWheel

Cópia de [crafter-station/Muelle](https://github.com/crafter-station/Muelle) (MIT),
commit `8505a709140162534ef234206ba3dd2f9faa0b0d` (v0.1.26).

O SwiftWheel embute `muelle.exe` no instalador Windows e liga/desliga o processo
pelo módulo Dock. O utilizador não instala o Muelle à parte.

## O que foi omitido da cópia

Pasta de settings Tauri (`apps/settings`), site Astro (`muelle/`), spikes,
packaging, scripts de release/signing, CI e metadados de agentes do upstream.
O workspace Cargo ficou só com `crates/*` e `apps/dock`.

## Alterações locais (mínimas)

1. `Cargo.toml`: `members` sem `apps/settings/src-tauri` nem `spikes`.
2. `crates/muelle-config`: `MUELLE_CONFIG_DIR` aponta o `config.json` para a
   pasta de dados do SwiftWheel, em vez de `%APPDATA%\Muelle`.

A licença MIT original está em [LICENSE](LICENSE).
