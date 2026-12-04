# Kino themes: art direction proposal

Status: proposal for the owner to choose from. Nothing here is implemented yet.

The prototype is a good base, but the four themes only swap colours. Each theme should be a *place* from cinema culture, with its own type, texture and lighting, so the shelf feels as if it stands somewhere. Every proposal stays CSS-only (no images), uses Google Fonts only, and keeps the existing variable names in `prototype/styles.css`.

## New variables (shared by all themes)

The current variables cannot change the *shape* of the light or the wall, so the proposals add a few. Each has a default in `:root` that reproduces today's look, so a theme that does not set one is unchanged.

| Variable | Default | Used by |
|---|---|---|
| `--font-mono` | `'IBM Plex Mono', monospace` | technical readouts (runtime, ratio, format) |
| `--accent-2` | `var(--accent)` | second ink (brass vs velvet, spot colour, gel) |
| `--amb-blur` | `120px` | `.ambient` filter |
| `--amb-radius` | `50%` | `.ambient` border-radius |
| `--amb-clip` | `none` | `.ambient` clip-path (beam shapes) |
| `--wall` | `none` | extra `background-image` layer on `body` (texture, ornament) |
| `--floor-line` | `transparent` | a rail or rule drawn across `.shelf-floor` |
| `--case-shadow` | `0 30px 60px -28px rgba(0,0,0,.9)` | `.tape .cv` box-shadow |
| `--title-shadow` | `none` | text-shadow on display titles |

The `--font-display`, `--font-ui` and `--font-spine` variables already exist in `:root`; themes override them. Theme blocks sit on `<html>` after `:root` with equal specificity, so they win.

---

## 1. Velours becomes **Palais**: the old picture palace

**Concept:** a 1930s picture palace a few minutes before the lights go down, with velvet curtains, brass rails and cream programme card.

**Palette:** velvet `#1c080c`, box seat `#2a0e14`, cream `#f2e4c9`, faded gilt `#b89b74`, seam `#4d2228`, brass `#c9a24a`, curtain red `#8e1b2a`.

**Type:** *Cormorant Garamond* 500, 600 and italic 500 for titles. Set it large and tight, and use the italic for original titles. *Jost* 400, 500 and 600 for the interface, because its geometric deco shapes suit the period. *Antonio* 600 and 700 for spines, a narrow deco sans that reads well vertically.

**Texture and ornament:**
- Curtain pleats down the left and right edges of the page: a `repeating-linear-gradient(90deg, …)` with soft dark-light-dark bands about 28px wide, faded to transparent towards the centre with a `mask-image`.
- Double brass rules (1px, 2px gap, 1px) under section headings, drawn with two `linear-gradient` background lines.
- A small centred diamond (`◆`) between the eyebrow and the title.

**Shelf, cases and light:** the floor becomes a polished brass rail, shown as a thin highlight line (`--floor-line`) above a warm shadow. Cases get a faint gold rim (`inset 0 0 0 1px` at brass 25%). The ambient light rises from below like footlights: move `.ambient` to the bottom edge and mix it 70/30 with brass, so every poster colour stays warm.

**Signature detail:** marquee bulbs. Under the caption of the title in focus, a row of 9 small radial-gradient dots lights up one after another (a 1.2s stagger, once), like the lights around a cinema sign.

```css
[data-kino-theme='palais'] {
  --bg: #1c080c; --surface: #2a0e14; --fg: #f2e4c9; --muted: #b89b74; --line: #4d2228;
  --accent: #c9a24a; --accent-fg: #1c080c; --accent-2: #8e1b2a;
  --floor: rgba(0, 0, 0, .6); --amb-opacity: .5; --amb-blur: 140px;
  --grain-blend: soft-light; --grain-opacity: .45;
  --font-display: 'Cormorant Garamond', Georgia, serif;
  --font-ui: 'Jost', system-ui, sans-serif;
  --font-spine: 'Antonio', 'Arial Narrow', sans-serif;
  --floor-line: linear-gradient(90deg, transparent, #e7c873 30%, #fff1c4 50%, #e7c873 70%, transparent);
  --wall: repeating-linear-gradient(90deg, rgba(0,0,0,.35) 0 6px, rgba(255,255,255,.035) 14px, rgba(0,0,0,.35) 28px);
  --case-shadow: 0 34px 60px -26px rgba(0, 0, 0, .95), 0 0 0 1px rgba(201, 162, 74, .22);
}
```

---

## 2. Cobalt becomes **Console**: a 1970s sci-fi control room

**Concept:** your library on the main screen of a 1970s spaceship bridge: dark slate, amber phosphor readouts, cyan graticules.

**Palette:** hull `#0a141b`, panel `#0f1f29`, readout white `#d6e4e6`, dim `#7c959d`, grid `#1d3642`, phosphor amber `#ffb000`, cyan `#4fd1d9`.

**Type:** *Michroma* 400 for titles: wide and extended, sparingly used, uppercase, letter-spacing .06em. *IBM Plex Sans Condensed* 400, 500 and 600 for the interface. *IBM Plex Mono* 400 and 500 (`--font-mono`) for all numbers: year, runtime, aspect ratio, bitrate. *Saira Condensed* 600 and 700 for spines.

**Texture and ornament:**
- Faint scanlines over the whole page: `repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0 1px, transparent 1px 3px)` in place of the paper grain.
- A graticule wall: a 48px cyan grid at 6% opacity, plus small "+" marks at the intersections using a second radial gradient.
- Corner brackets on focused cards and inputs, drawn as four 10px L-shapes with `background` gradients on the corners. They replace the focus ring.

**Shelf, cases and light:** the floor becomes a perspective grid of cyan lines (two repeating gradients on `.shelf-floor` with a `rotateX` tilt) that fades into the dark. Cases keep sharp shadows and gain a 1px cyan edge light on the left. The ambient light is tighter and harder (`--amb-blur: 70px`, a lower and wider ellipse), like CRT bloom behind the shelf. The scanlines pass over it, so it reads as a screen, not a sky.

**Signature detail:** the readout line. Under the caption, a mono line such as `REEL 01/01 · 112 MIN · 2.39:1 · 4K HDR10` types itself in (a `steps()` animation on width), ending in a blinking amber block cursor.

```css
[data-kino-theme='console'] {
  --bg: #0a141b; --surface: #0f1f29; --fg: #d6e4e6; --muted: #7c959d; --line: #1d3642;
  --accent: #ffb000; --accent-fg: #140c00; --accent-2: #4fd1d9;
  --floor: rgba(79, 209, 217, .12); --amb-opacity: .38; --amb-blur: 70px; --amb-radius: 40% / 30%;
  --grain-blend: overlay; --grain-opacity: .18;
  --font-display: 'Michroma', 'Eurostile', sans-serif;
  --font-ui: 'IBM Plex Sans Condensed', system-ui, sans-serif;
  --font-spine: 'Saira Condensed', 'Arial Narrow', sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
  --wall: repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0 1px, transparent 1px 3px),
          linear-gradient(rgba(79,209,217,.06) 1px, transparent 1px) 0 0 / 48px 48px,
          linear-gradient(90deg, rgba(79,209,217,.06) 1px, transparent 1px) 0 0 / 48px 48px;
  --case-shadow: 0 26px 40px -24px rgba(0, 0, 0, .9), -1px 0 0 rgba(79, 209, 217, .35);
  --title-shadow: 0 0 18px rgba(255, 176, 0, .25);
}
```

---

## 3. Salle becomes **Cabine**: the projection booth

**Concept:** the projectionist's booth: near-black, a beam of light through dust, stencilled film cans, a red "en cours" lamp.

**Palette:** booth `#0c0b0a`, bench `#161412`, lamp white `#ece4d4`, can grey `#8c847a`, steel `#2a2622`, tally red `#d8402a`, tungsten `#f0c987`.

**Type:** *Barlow Condensed* 500 and 700 for titles, uppercase with tight tracking, like labels on film cans. *Barlow* 400, 500 and 600 for the interface. *Stardos Stencil* 700 for spines, as if stencilled on cans. *Courier Prime* 400 (`--font-mono`) for reel and log notes.

**Texture and ornament:**
- Sprocket holes: a 14px strip on the left edge of the page, `radial-gradient` rounded rectangles repeated every 24px at 8% white.
- Dust and scratches: two layers of `repeating-linear-gradient(90deg, …)` hairlines at irregular intervals (37px, 113px, 211px), shown at 4% and shifted every 120ms with a `steps(3)` animation. Turned off under `prefers-reduced-motion`.
- A countdown-leader ring (the 3-2-1 circle with a crosshair) as the empty and loading state, using `conic-gradient` for the sweep.

**Shelf, cases and light:** the big change is the light. The ambient blob becomes a **projection beam**: `.ambient` gets a trapezoid `clip-path` from a small point at the top centre that widens towards the shelf, with less blur (`60px`) and the poster colour at 30%, so it falls *onto* the cases. Cases are lit from above, so the spine shade gradient goes darker towards the bottom. The floor is black and hard.

**Signature detail:** the changeover cue. When the title in focus changes, the beam flickers for 3 frames (opacity .3, then .9, then .6), and a small cue dot (the "cigarette burn" projectionists watch for) appears in the top-right corner for 0.4s.

```css
[data-kino-theme='cabine'] {
  --bg: #0c0b0a; --surface: #161412; --fg: #ece4d4; --muted: #8c847a; --line: #2a2622;
  --accent: #d8402a; --accent-fg: #0c0b0a; --accent-2: #f0c987;
  --floor: rgba(0, 0, 0, .75); --amb-opacity: .3; --amb-blur: 60px; --amb-radius: 0;
  --amb-clip: polygon(47% 0, 53% 0, 100% 100%, 0 100%);
  --grain-blend: screen; --grain-opacity: .4;
  --font-display: 'Barlow Condensed', 'Arial Narrow', sans-serif;
  --font-ui: 'Barlow', system-ui, sans-serif;
  --font-spine: 'Stardos Stencil', Impact, sans-serif;
  --font-mono: 'Courier Prime', 'Courier New', monospace;
  --wall: radial-gradient(4px 5px at 7px 12px, rgba(255,255,255,.08) 98%, transparent) 0 0 / 14px 24px repeat-y;
  --case-shadow: 0 40px 50px -30px rgba(0, 0, 0, 1);
}
```

---

## 4. Papier becomes **Programme**: the repertory programme on newsprint

**Concept:** the monthly programme of a repertory cinema: newsprint, black ink, one spot colour, column rules, a misregistered print run.

**Palette:** newsprint `#e8e2d1`, paper `#f2ede0`, ink `#151311`, grey ink `#57524a`, rule `#b8af99`, spot red `#d3261c`, second spot `#1d4fb8`.

**Type:** *Anton* 400 for headlines and spines: massive and condensed, the poster type of a programme. *Newsreader* 400 and 600, with italic 400, for synopses, bylines and the caption title (opsz 6–72). *Archivo* 400, 500 and 700 (width 87 for the interface) for navigation and metadata.

**Texture and ornament:**
- Newsprint fibre: keep the multiply grain, plus a very faint large-scale `radial-gradient` blotch so the page looks unevenly inked.
- Column rules: 1px vertical lines between grid columns and a thick-thin double rule (3px, 2px gap, 1px) under the masthead.
- Misregistration: headlines get a 1px offset text-shadow in spot red at 35%, like a slipped printing plate.
- Halftone: the generated covers already use a dot pattern; push it to 4px dots for this theme.

**Shelf, cases and light:** there is no glow on paper. The ambient light becomes a **halftone field**: `.ambient` is filled with a `radial-gradient` dot pattern (6px pitch) in the poster colour, with blur turned off and the edges masked to an ellipse. It looks like a spot-colour print behind the shelf. Cases cast flat, offset, unblurred shadows (`8px 8px 0`) like a printed drop shadow. The floor is a single heavy ink rule.

**Signature detail:** the listing. The caption of the title in focus reads like a programme entry: a large Anton number (`N° 042`), the title in Newsreader italic, then `1964 · 101 min · VO · Blu-ray` set in small caps and separated by red bullets.

```css
[data-kino-theme='programme'] {
  --bg: #e8e2d1; --surface: #f2ede0; --fg: #151311; --muted: #57524a; --line: #b8af99;
  --accent: #d3261c; --accent-fg: #ffffff; --accent-2: #1d4fb8;
  --floor: rgba(21, 19, 17, .9); --amb-opacity: .22; --amb-blur: 0px; --amb-radius: 50%;
  --grain-blend: multiply; --grain-opacity: .55;
  --font-display: 'Newsreader', Georgia, serif;
  --font-ui: 'Archivo', system-ui, sans-serif;
  --font-spine: 'Anton', Impact, sans-serif;
  --floor-line: linear-gradient(#151311, #151311);
  --wall: radial-gradient(120% 80% at 30% 20%, rgba(120,100,60,.06), transparent 60%);
  --case-shadow: 8px 8px 0 rgba(21, 19, 17, .85);
  --title-shadow: 1px 1px 0 rgba(211, 38, 28, .35);
}
```

Note: Programme is a light theme, so it keeps `color-scheme: light`, like `papier` today.

---

## 5. Optional bold theme: **Giallo**

**Concept:** an Italian 1970s thriller: lurid coloured gels, lacquered black, acid yellow and a single drop of red.

**Palette:** lacquer `#0a0908`, satin `#151210`, bone `#f1e8d6`, ash `#9b9182`, smoke `#2b2520`, acid yellow `#f5c400`, gel red `#c1121f`, gel green `#1f8a5b`.

**Type:** *Bodoni Moda* italic 700 for titles: huge, high-contrast and sharp. *Familjen Grotesk* 400, 500 and 600 for the interface. *Oswald* 600 for spines, since the current spine type suits the genre's video covers.

**Texture and ornament:** glossy lacquer, shown as a single diagonal `linear-gradient` sheen across the page at 3%. Section headings cut by a thin red slash (a rotated 1px line). The grain is heavier, in the style of 1970s 35mm.

**Shelf, cases and light:** the ambient light is split into **two coloured gels**. The poster colour comes from the left, and a complementary gel (red or green) comes from the right, through a `linear-gradient(100deg, var(--amb) 0 45%, var(--accent-2) 55%)` with blur. The cases are lit like a scene in a giallo. Cases have glossy black rims.

**Signature detail:** the title in focus is reflected, cut, in a thin horizontal strip under the shelf: a `-webkit-box-reflect` or a flipped copy, masked to a 6px band, like a glint on a blade.

```css
[data-kino-theme='giallo'] {
  --bg: #0a0908; --surface: #151210; --fg: #f1e8d6; --muted: #9b9182; --line: #2b2520;
  --accent: #f5c400; --accent-fg: #0a0908; --accent-2: #c1121f;
  --floor: rgba(0, 0, 0, .7); --amb-opacity: .5; --amb-blur: 110px; --amb-radius: 0;
  --grain-blend: overlay; --grain-opacity: .6;
  --font-display: 'Bodoni Moda', Didot, serif;
  --font-ui: 'Familjen Grotesk', system-ui, sans-serif;
  --font-spine: 'Oswald', 'Arial Narrow', sans-serif;
  --wall: linear-gradient(115deg, transparent 40%, rgba(255,255,255,.03) 50%, transparent 60%);
  --case-shadow: 0 30px 60px -28px rgba(0, 0, 0, .95), 0 0 0 1px rgba(255, 255, 255, .06);
  --title-shadow: none;
}
```

---

## Practical notes

- **Fonts:** load only the active theme's fonts (inject the Google Fonts `<link>` from `applyLook()`), or the five themes add about 15 font files. Use `display=swap`.
- **Names:** the `data-kino-theme` values change (`velours` becomes `palais`, and so on). `store.js` should map old saved values to the new ones.
- **Motion:** the marquee bulbs, typing readout, beam flicker and dust all stop under `prefers-reduced-motion: reduce`.
- **Contrast:** check that the accent passes AA on `--bg` for small text. Palais brass and Console amber pass. For Programme, use spot red only for 18px+ or bold text.

## Recommended order of implementation

1. **Shared plumbing:** add the new variables with defaults that change nothing, and the per-theme font loading. This is low risk and unlocks everything else.
2. **Palais:** it is the default theme, so it gives the biggest visible win, and it only needs the wall, floor line and footlight position.
3. **Cabine:** the projection beam is Kino's most cinematic idea and tests the new `--amb-clip` shape.
4. **Programme:** the only light theme. The halftone ambient light and print shadows set it apart from every media server.
5. **Console:** more ornament work (grid floor, brackets, readout), so it comes after the plumbing is proven.
6. **Giallo:** optional. Build it only if the owner wants a fifth theme. The two-gel light reuses `--accent-2`.
