# Muelle vendorizado no SwiftWheel

Cópia de [crafter-station/Muelle](https://github.com/crafter-station/Muelle) (MIT),
commit `8505a709140162534ef234206ba3dd2f9faa0b0d` (upstream v0.1.26; SwiftWheel 0.1.30).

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
3. Iniciar/Pesquisar revelam a dock e reservam AppBar; Start não conta como
   ecrã inteiro.
4. Genie/bounce cobrem a união da janela e da dock (qualquer monitor).
5. Área de estado à direita: relógio (Win+N), rede/volume/bateria (Win+A),
   `^` abre a bandeja de ícones ocultos (chevron nativo; flyout próprio se o
   Explorer não expuser). Relógio 1×/minuto; resto por evento.
6. menuBar nativa do Muelle (largura cheia): relógio/rede/volume/bateria/`^`
   à direita e Now Playing no centro. Sem ilha estreita custom. Sem `aiUsage`
   e sem ler tokens/sessões de outros apps (`usage/auth.rs` não é activado).
7. `muelle --reload` pede à instância a correr que releia o `config.json`.

A licença MIT original está em [LICENSE](LICENSE).
