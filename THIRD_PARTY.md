# Software de terceiros

O SwiftWheel inclui código e binários de outros projectos. Licenças completas
ficam junto da cópia vendorizada.

## Muelle

- Projecto: [crafter-station/Muelle](https://github.com/crafter-station/Muelle)
- Autores: Muelle contributors
- Licença: MIT (ver [native/muelle/LICENSE](native/muelle/LICENSE))
- Uso: dock nativa Windows (Rust), compilada no CI (`cargo build --release
  --target x86_64-pc-windows-msvc`) e empacotada como `backend/bin/muelle.exe`
  no instalador. O módulo Dock do SwiftWheel liga e desliga esse processo.
- Cópia: `native/muelle` (commit `8505a709140162534ef234206ba3dd2f9faa0b0d`),
  com as alterações mínimas descritas em [native/muelle/SWIFTWHEEL.md](native/muelle/SWIFTWHEEL.md).
