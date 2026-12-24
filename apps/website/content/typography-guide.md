# Shared website typography

Load `typography.css` last, after module and locale styles. Apply the same scale in VI and EN.

| Role | Token | Desktop size |
|---|---|---|
| Body and form input | --font-body | 16px |
| Table and control | --font-table / --font-control | 15px |
| Caption and supporting label | --font-caption | 14px |
| Page title | --font-h1 | 34–56px responsive |
| Section title | --font-h2 | 26–30px responsive |
| Card/subsection title | --font-h3 | 22px (20px on narrow screens) |
| Small heading | --font-h4 | 18px |

Body line height is 1.65; headings use 1.16–1.45. Keep system font family consistent. Use content-driven heights, allow wrapping in controls and cards, and scroll wide tables inside their containers. Preserve vector artwork geometry and numeral emphasis in charts.

Do not add smaller text to squeeze a layout. Reflow columns or use the compact navigation breakpoint. Check home, catalogues, service/course details, forms, tables and learning players in both languages after changing the scale.
