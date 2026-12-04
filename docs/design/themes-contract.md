# Kino themes: contract between `styles.css` and the theme files

This is the technical contract for `prototype/themes/*.css`. The art direction lives in [themes-direction.md](themes-direction.md).

## Files and load order

`index.html` loads, in this order: Google Fonts (one request, every theme's families), `styles.css`, `themes/palais.css`, `themes/console.css`, `themes/cabine.css`, `themes/programme.css`, `player.css`.

- Theme ids (the `data-kino-theme` value on `<html>`): `palais` (default), `console`, `cabine`, `programme`.
- Every rule in a theme file is scoped under `[data-kino-theme='<id>']` (on `<html>`). Nothing unscoped.
- A theme file must not change layout (sizes, grid, positions of content), only look. It must not rely on new DOM: use the hooks below.
- `player.css` keeps the player dark and handles its own per-theme accent (`--pl-*`). Theme files must not style `.player`.

## Variables a theme MUST define (on `[data-kino-theme='<id>']`)

| Variable | Meaning |
|---|---|
| `--bg`, `--surface`, `--fg`, `--muted`, `--line` | page, raised surface, text, secondary text, hairlines |
| `--accent`, `--accent-fg` | accent and the text colour on it (buttons, pressed chips) |
| `--floor` | colour of the soft shadow pool under the shelf |
| `--amb-opacity` | opacity of the ambient light |
| `--grain-blend`, `--grain-opacity` | blend mode and opacity of the grain layer |
| `--font-display`, `--font-ui`, `--font-spine` | titles, interface, spines and generated covers |

`:root` has a neutral dark fallback for all of these (system fonts), so the app still renders if a theme file fails to load. Programme must also set `color-scheme: light`.

## Variables a theme MAY define (defaults in `:root` keep the old look)

| Variable | Default | Wired into |
|---|---|---|
| `--font-mono` | `'IBM Plex Mono', ui-monospace, monospace` | `.mono` class, `.tech dd`, `.ep-time`, `kbd` |
| `--accent-2` | `var(--accent)` | not used by the base; free second ink for the theme |
| `--amb-blur` | `120px` | `.ambient` `filter: blur()` |
| `--amb-radius` | `50%` | `.ambient` `border-radius` |
| `--amb-clip` | `none` | `.ambient` `clip-path` |
| `--wall` | `none` | `background` of the `body::before` wall layer |
| `--floor-line` | `transparent` | `background` of `.shelf-floor::after` (a 2px rule across the floor) |
| `--case-shadow` | `0 30px 60px -28px rgba(0,0,0,.9)` | `.tape .cv` `box-shadow` |
| `--title-shadow` | `none` | `text-shadow` on `.display`, `.cap-title`, `.brand-mark`, `.hero-word`, section/row `h2` |
| `--grain-image` | the SVG fractal noise | `background-image` of `body::after` (e.g. scanlines) |

`--amb` is set at runtime by `store.js` to the colour of the title in focus. Read it, never set it.

## Decoration hooks (no new DOM needed)

| Hook | State in the base | Theme may |
|---|---|---|
| `body::before` | fixed, `inset: 0`, `z-index: 0`, `pointer-events: none`, `background: var(--wall)` | restyle freely (mask-image, extra gradients, animation). Sits under `.ambient` and `#app`. |
| `body::after` | grain, fixed, `z-index: 40`, `background-image: var(--grain-image)` | change the image, size or animation. Keep `pointer-events: none`. |
| `.ambient` | fixed light, top centre; uses the `--amb-*` vars | move it (e.g. `top: auto; bottom: -40vh`), set `background-image` (halftone), animate it. It must stay at opacity 0 under `[data-ambient='off']`: put any opacity animation on a rule that also excludes that state, e.g. `[data-kino-theme='x'][data-ambient='on'] .ambient`. |
| `.shelf-floor` | soft radial pool, size and top set inline by `shelf.js` | change the `background`, add `transform` (perspective grid). |
| `.shelf-floor::before` | free (not drawn) | use for a second floor layer. Add `content: ''`. |
| `.shelf-floor::after` | 2px line at the vertical centre of the floor, full width, `background: var(--floor-line)` | restyle (height, mask, glow). |
| `.cap-item::after` | free | signature detail under the caption in focus (bulbs, readout, listing rule). The caption is recreated on every focus change, so a CSS animation on it replays each time. Leaving captions get `data-leaving="1"`. |
| `.section-head`, `.page-head` | bottom border / plain | rules and ornaments via `background` or `::after` |
| `.theme-preview` | carries its own `data-kino-theme="<id>"`; painted with `var(--wall), var(--bg)`, `--fg`, `--font-ui`; `.tp-word` uses `--font-display` + `--title-shadow`, `.tp-pill` uses `--accent`/`--accent-fg` | nothing to do: it shows your tokens automatically. That is why tokens must sit on `[data-kino-theme='<id>']`, **not** `html[data-kino-theme=…]` or `:root[…]`. Do not use `body`/`html` in token selectors. |

Note on `var()` inheritance: `--accent-2` defaults to `var(--accent)` on `:root`, which resolves on `<html>`. Inside a preview card it would show the active theme's value, so every theme should set `--accent-2` explicitly.

## Fonts (already loaded by `index.html`)

| Theme | Display | UI | Spine | Mono |
|---|---|---|---|---|
| Palais | Cormorant Garamond 500, 600, italic 500 | Jost 400, 500, 600 | Antonio 600, 700 | (default) |
| Console | Michroma 400 | IBM Plex Sans Condensed 400, 500, 600 | Saira Condensed 600, 700 | IBM Plex Mono 400, 500 |
| Cabine | Barlow Condensed 500, 700 | Barlow 400, 500, 600 | Stardos Stencil 700 | Courier Prime 400 |
| Programme | Newsreader 400, 600, italic 400 (opsz 6–72) | Archivo 400, 500, 700 at width 87 | Anton 400 | (default) |

Only these weights exist: the base uses weight 600 for UI labels and `.cover-title`/`.spine-title`; a theme whose fonts lack a weight it needs must set `font-weight` itself. Archivo is served at width 87 only (`font-stretch: 87%`). Anton and Michroma have a single weight (400): set `font-weight: 400` where they are used, or the browser fakes bold.

## Motion and contrast

- Every animation stops under `@media (prefers-reduced-motion: reduce)` (the base already forces `animation: none !important` there; do not fight it).
- `--accent` on `--bg` must reach 4.5:1 for small text; if it cannot (Programme red), keep it for 18px+ or bold text.
