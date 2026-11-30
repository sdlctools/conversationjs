# Fonts bundled with @conversationjs/export

The export draws text from these files, never from the system's fonts, so a GIF looks the same on every machine.

| File                         | Font                                      | Version | Licence                                                                     | Role                                                                                      |
| ---------------------------- | ----------------------------------------- | ------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `DejaVuSansMono*.ttf`        | DejaVu Sans Mono (regular, bold, oblique) | 2.37    | Bitstream Vera licence; DejaVu changes public domain (`LICENSE-DejaVu.txt`) | the default font, and the symbols fallback behind any font (Claude Code's spinner glyphs) |
| `JetBrainsMono-*.ttf`        | JetBrains Mono (regular, bold, italic)    | 2.304   | SIL Open Font License 1.1 (`OFL-JetBrainsMono.txt`)                         | a choice of font                                                                          |
| `NotoSansHebrew-Regular.ttf` | Noto Sans Hebrew                          | 3.000   | SIL Open Font License 1.1 (`OFL-Noto.txt`)                                  | the Hebrew fallback                                                                       |
| `NotoSansArabic-Regular.ttf` | Noto Sans Arabic                          | 2.005   | SIL Open Font License 1.1 (`OFL-Noto.txt`)                                  | the Arabic fallback (Persian, Urdu, Kurdish, Pashto, Sindhi letters)                      |

JetBrains Mono comes from its official release (`JetBrainsMono-2.304.zip`, `fonts/ttf/`); the others from the Debian
packages `fonts-dejavu-core` and `fonts-noto-core`.
