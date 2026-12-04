# Player visual and motion design (v1)

Status: proposal · Owner: look and motion of the Kino video player.
Behaviour, inputs, microcopy and accessibility rules live in [`player-ux.md`](player-ux.md). This document follows it: same states, same focus order, same labels. Where the two overlap (auto-hide timing, reduced motion, focus ring, contrast), the values here match the UX spec.

---

## 1. Direction

**"The house lights go down."** Everywhere else in Kino, the room is lit: theme colours, an ambient light that takes the colour of the title in focus, paper grain. The player is the moment the room goes dark. Everything about it is built from that one idea:

- **The player is always dark**, whatever the theme. The theme is present only as a *tint* in the shadows (velours wine, cobalt navy, salle charcoal) and as the *accent* on the progress bar, the focus ring and the eyebrow line. On a projected image, a light chrome would be wrong.
- **Nothing is drawn on the picture that the viewer did not ask for.** No grain over the film (Kino's grain lives in the room, not on the print), no dimming when paused (a paused frame is something a cinephile wants to look at), no logo, no rating.
- **The chrome reads like a printed programme, not a web app.** The title is set in Fraunces, the eyebrow in tracked capitals in the accent, the director in Fraunces italic ("Un film de …"), technical formats in bordered Oswald badges, the same ones as on the Blu-ray covers. Times use Inter with tabular figures so they never jitter.
- **The film's own colour opens the show.** `--amb` (already set to the film's colour by `S.setAmbient`) tints the dark room and the projector lamp during launch and while the film loads. Each film opens in its own light.

### Colour tokens (player-only)

| Token | Value | Use |
|---|---|---|
| `--pl-fg` | `#f2ede4` (the prototype player's ivory) | All text and icons |
| `--pl-muted` | ivory at 72 % | Remaining time, end time, details |
| `--pl-accent` | `var(--accent)`; **papier: `#9aa8db`** | Played bar, focus ring, eyebrow, checked track |
| `--pl-accent-rgb` | per theme | Halos and the light leak |
| `--pl-shade-rgb` | velours `16 4 8`, cobalt `4 8 26`, salle `10 9 8`, papier `8 9 14` | Scrims, panel, pills (tinted black) |

Papier's blue `#1f3fb0` measures under 3:1 on a dark scrim, so the player uses a lightened version of the same blue (`#9aa8db`, about 9:1 on black) instead of falling back to a neutral colour. The theme still reads as papier. The three other accents (gold, orange, red) all pass 3:1 on the scrim and are used as they are.

### Scrims

Two eased gradients, never a flat band. Several stops avoid the banding a two-stop gradient shows on 8-bit panels:

- **Top**: 32 % of the height, from shade 78 % down to 0.
- **Bottom**: 44 % of the height, from shade 82 % up to 0 (stops 82 / 62 / 32 / 10 / 0).

Ivory text on 72 %+ shade is well above 4.5:1 over any image, including a white sky.

---

## 2. The chrome, piece by piece

```
┌──────────────────────────────────────────────────────────────────────┐
│ (‹ RETOUR)   TOKYO MONOGATARI · 1953          ← eyebrow, accent      │
│              Voyage à Tokyo                    ← Fraunces 32 px       │
│              Un film de Yasujirō Ozu  [4K UHD] [DTS-HD MA 5.1]        │
│                                                                      │
│                              ( ▶ )            ← touch only, 72 px    │
│                                                                      │
│                                   ┌────────┐                         │
│                                   │ 1:12:05│  ← hover preview        │
│                                   └───┬────┘                         │
│ 1:02:14  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┿━━━━━━━━━━━━━━━━━━━━  −38:20  │
│ ⟲10  (▶❚❚)  10⟳  🔈━━━          Fin à 22 h 47  (AUDIO ET SOUS-TITRES) ⛶ │
└──────────────────────────────────────────────────────────────────────┘
```

**Title card** (`.player-titlecard`, top left, next to `Retour`). Three lines: eyebrow (original title · year, or `S1 · É3` for an episode) in 12 px tracked capitals in the accent; title in Fraunces 400, 32 px (40 / 48 px on large screens / TV), balanced; meta line in Fraunces italic, muted, followed by format badges. This is the opening card of the UX spec (shown 4 s) and also the paused state; it is one component with one size.

**Control bar** (`.player-dock`). No background, no box: the buttons stand directly on the scrim. Round 48 px ghost buttons, 24 px line icons (1.75 stroke, round caps). The play / pause button is larger (60 px) and the only one with a permanent ring, so it reads as the centre of the bar. The track button is a pill with a text label (`Audio et sous-titres`), like the `Retour` pill: text pills are for places you go, round icons are for actions.

**Seek bar** (`.player-seek`):
- A 4 px rail in ivory at 20 %, buffered range at 34 %, played range in the accent. All three are full-width layers scaled with `transform: scaleX()`; nothing in the bar ever changes width or position through layout.
- On hover or focus, the rail swells to 1.6× its height (scaleY) and the knob grows in from 0. On touch, the knob is always visible.
- **Hover preview**: a small dark pill with the target time, in tabular figures, and a 1 px needle pointing down at the rail. When trickplay images exist (v2), a 16:9 frame with a hairline border sits above the pill, and the chapter name in Fraunces italic between them.
- **Chapter ticks** (v2-ready): 2 px notches cut into the rail in the shade colour, like splices in a print.
- **Resume mark** (UX spec): a 2 px ivory hairline standing a little above and below the rail at the saved position.

**Track panel** (`.player-panel`). A tall sheet on the right, 40 % of the width, in tinted black at 78 % with a 20 px backdrop blur (solid 95 % on TV, where blur over video is too expensive). Header in Fraunces (`Audio et sous-titres`). Two columns, each headed by an accent eyebrow (`AUDIO`, `SOUS-TITRES`). Each option is a 48 px row: a check mark column (accent, shown only on the current track), the language in Inter 500, and a detail line in muted 12 px (format, role, or the hints *"Les passages en langue étrangère restent sous-titrés."* / *"Le serveur devra convertir la vidéo"* in Fraunces italic). Unselected rows are muted, the selected one is full ivory: the choice is legible at a glance from the sofa. On a phone it becomes a bottom sheet with one column.

**Loading indicator** (`.player-loader`). See §3.5. The label (`Chargement…`, `Chargement de la suite…`) sits under it in small tracked capitals.

**Subtitles** (`.player-subs`, `::cue`). Inter 500, white, at 4.4 % of the screen height (minimum 18 px), with a four-way 2 px dark outline plus a soft shadow: the classic Blu-ray look, readable on snow and on night. When the controls are visible, subtitles rise above the bar (`--pl-lift`) instead of hiding under it.

**End card** and **dialogs** reuse the same parts: Fraunces title, accent eyebrow, buttons that copy the film page's `.btn` (2 px radius, accent outline, accent fill for the primary).

---

## 3. Motion

Rules for the whole player:
- **Only `transform` and `opacity` animate.** `visibility` is switched with a delay so hidden controls cannot be focused, but it is never interpolated. Nothing animates width, height, top/left, colour, filter or blur.
- One easing vocabulary, shared with the rest of Kino:

| Name | Curve | Used for |
|---|---|---|
| `--pl-ease` | `cubic-bezier(.2, .8, .2, 1)` (Kino's `--ease`) | Most entrances, hovers |
| `--pl-ease-out` | `cubic-bezier(.16, 1, .3, 1)` | Things that land: the picture, the panel, the swell of a ripple |
| `--pl-ease-in` | `cubic-bezier(.4, 0, 1, 1)` | Things that leave |
| `--pl-ease-io` | `cubic-bezier(.45, 0, .55, 1)` | The house lights (symmetric, like a dimmer) |

### 3.1 Launch: "Extinction des feux" (≤ 700 ms)

The box you pressed Play on turns to face you, the room goes dark around it, the lamp flashes, and the box dissolves into the picture.

| Time (ms) | Element | What happens | Easing |
|---|---|---|---|
| 0 → 360 | `.player-veil` | The room dims: opacity 0 → 1. The veil is black with a soft radial glow in the **film's colour** (`--amb`, 22 %) and a faint grain. | `--pl-ease-io` |
| 0 → 420 | `.player-launch-cover` | A clone of the film page's cover flies from its exact position (FLIP) to the centre, at 62 vh tall. On the way it un-tilts from the page's `rotateY(-10deg) rotateZ(-2deg)` to face the viewer. | `cubic-bezier(.2, .8, .2, 1)` |
| 420 → 600 | `.player-launch-cover` | Holds the centre, swells 1 → 1.08 and fades out. | `--pl-ease-in` |
| 300 → 640 | `.player-lamp` | The projector lamp: a radial flash (warm white core → film colour → transparent) scales 0.6 → 1.25, opacity 0 → 0.5 → 0. | `--pl-ease` |
| 380 → 700 | `.player-stage` | The picture (or the black screen, if the first frame is not there yet) fades in from 0 and settles from scale 1.02 → 1. | `--pl-ease-out` |
| 380 → 620 | top / bottom chrome, scrims | Fade in. | `--pl-ease` |
| 400 → 700 | title card lines | Like opening credits: eyebrow, title, meta rise 10 px and fade in, staggered by 40 ms (220 ms each). | `--pl-ease-out` |

**Without a source cover** (`data-launch="plain"`, e.g. a resume card or an episode row) there is no flight: veil 0 → 300 ms, lamp 160 → 500 ms, picture 200 → 520 ms, chrome from 280 ms.

**Skippable.** Any key, click or tap during the launch sets `data-phase="play"`: the keyframes stop and every element snaps to its final state (the CSS is written so the final keyframe of each launch animation equals the element's base style; there is no jump). That press is consumed and does nothing else (UX §3, "the waking press is not passed to the film").

**Reduced motion.** The player starts directly in `data-phase="play"`. Nothing flies, flashes or fades; the player is simply there.

**Not ready at 700 ms?** The video stays at opacity 0 (`data-state="opening"`) and the stage's black backing is hidden, so the viewer sees the dark room with the film's colour glowing and the loading reel. When the first frame arrives, the black backing and the picture fade in together over 400 ms (`--pl-ease-out`).

### 3.2 Controls in and out

| | Duration | Easing | What moves |
|---|---|---|---|
| Show | 140 ms | `--pl-ease` | Opacity 0 → 1; top bar slides down 8 px, bottom bar up 8 px; subtitles rise by `--pl-lift` (240 ms) |
| Hide (after 3 s, UX) | 200 ms | `--pl-ease-in` | The reverse; `visibility: hidden` lands at 200 ms; the cursor hides with them |

Showing is fast because it answers an input; hiding is calm because nobody asked for it. Scrims fade with the controls, never on their own.

### 3.3 Hover, focus, press

- Buttons: a soft ivory disc fades in behind the icon (opacity of a `::before`, 140 ms). Press: scale 0.94. Focus: the UX ring (2 px dark + 3 px accent) appears instantly.
- Play ↔ pause icon: the new icon scales in from 0.7 with a fade (160 ms), so the change is felt without a morph.
- Seek bar: rail scaleY 1 → 1.6 and knob scale 0 → 1, 160 ms `--pl-ease`. Hover preview: fade + 6 px rise, 120 ms.
- Track panel: opens in 280 ms (slide 24 px from the right with `--pl-ease-out`, fade with `--pl-ease`), closes in 200 ms with `--pl-ease-in`. Bottom sheet on phones: rises 32 px instead.

### 3.4 Seek feedback (±10 s)

A half-moon of light swells from the edge of the screen on the side of the jump, with three chevrons sweeping in the direction of travel and the total in an Oswald pill (`−10 s`, then `−20 s`, `−30 s` as presses add up).

| Element | Motion |
|---|---|
| `.player-ripple` | Opacity 0 → 1 in 90 ms (`--pl-ease`), held while presses keep coming, then 1 → 0 in 240 ms (`--pl-ease-in`) |
| `::before` (the light) | scaleX 0.7 → 1 from the screen edge, 420 ms `--pl-ease-out` |
| Chevrons | Each pulses opacity 0.25 → 1 → 0.25 over 600 ms, staggered 90 ms, looping while held; towards the left for −10, the right for +10 |
| Label | A 220 ms "bump" (scale 1 → 1.12 → 1) each time the total changes |

The script adds `.is-active` on each press and removes it 650 ms after the last one; it adds `.is-bump` (remove, reflow, add) on the label when the total changes. The ripple shows for touch double-taps, arrow keys and the remote alike.

### 3.5 Loading and buffering: the reel and the light leak

- **The reel** (`.player-reel`): a 40 px silhouette of a 35 mm reel (solid disc, five round windows, spindle hole) in ivory at 80 %. It turns at one revolution per 2.4 s, linear: slow enough to read as a reel rather than a spinner.
- **The light leak** (`.player-leak`): a large, very soft warm blob (amber core, accent edge) in the top-left corner of the frame, breathing between 12 % and 38 % opacity and drifting a few vmax over 5.2 s, alternating. It is what a projectionist sees when the film is threading: barely there, but warm.
- Both appear with a 320 ms fade when `data-state` is `opening` or `buffering` (the script waits the UX's 2 s before setting `buffering`), and leave in 240 ms. Their animations are paused the rest of the time, so they cost nothing.

### 3.6 Exit: "Lumières" (500 ms)

The film fades out, then the house lights come back up on the film page.

| Time (ms) | Element | What happens | Easing |
|---|---|---|---|
| 0 → 120 | chrome, subtitles, panel, loader, end card | Fade out | `--pl-ease-in` |
| 0 → 220 | `.player-stage` | Opacity 1 → 0, scale 1 → 0.985 (the picture recedes) | `--pl-ease-in` |
| 200 → 500 | `.player-veil` | Opacity 1 → 0: the film page reappears through the dark, its own ambient light already in place | `cubic-bezier(0, 0, .2, 1)` |

The script removes the player on the `animationend` of `player-veil-out` (safety timeout 650 ms). With reduced motion it removes it at once.

### 3.7 End of film

When the video ends, the end card fades in over 600 ms (`--pl-ease`) on a tinted-black radial background: the screen goes dark and the card is "lit". Credits themselves are never touched (UX §6).

---

## 4. Proposed DOM

Matches the UX focus order: `Retour` → seek bar → −10 s → play / pause → +10 s → mute → volume → `Audio et sous-titres` → full-screen. Text is French, as in the rest of the client. Icons are 24×24 line icons, `stroke="currentColor"`, `stroke-width="1.75"`, round caps and joins, `fill="none"`.

```html
<div class="player" role="dialog" aria-modal="true" aria-label="Lecteur : Voyage à Tokyo"
     data-phase="launch" data-launch="cover" data-chrome="shown" data-state="opening">

  <!-- The dark room. Behind everything. -->
  <div class="player-veil" aria-hidden="true"></div>

  <!-- The picture -->
  <div class="player-stage">
    <video class="player-video" playsinline preload="auto"></video>
  </div>

  <!-- Launch only (removed or hidden after the launch) -->
  <div class="player-lamp" aria-hidden="true"></div>
  <div class="player-launch-cover" aria-hidden="true"
       style="--from-x: -312px; --from-y: 48px; --from-s: .62; --from-ry: -10deg; --from-rz: -2deg">
    <!-- clone of .film-cover .thumb (UI.thumb(f)) -->
  </div>

  <!-- Scrims -->
  <div class="player-scrim player-scrim--top player-chrome" aria-hidden="true"></div>
  <div class="player-scrim player-scrim--bottom player-chrome" aria-hidden="true"></div>

  <!-- Subtitles drawn by Kino (image or styled text tracks); native cues use ::cue -->
  <div class="player-subs" aria-hidden="true">
    <p class="player-cue">Il fait beau aujourd'hui.</p>
  </div>

  <!-- Seek feedback -->
  <div class="player-ripple player-ripple--back" aria-hidden="true">
    <span class="player-chevrons">
      <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>
      <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>
      <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>
    </span>
    <span class="player-ripple-label">−10 s</span>
  </div>
  <div class="player-ripple player-ripple--fwd" aria-hidden="true">
    <span class="player-chevrons">
      <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>
      <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>
      <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>
    </span>
    <span class="player-ripple-label">+10 s</span>
  </div>

  <!-- Loading -->
  <div class="player-loader">
    <span class="player-leak" aria-hidden="true"></span>
    <svg class="player-reel" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <mask id="player-reel-holes">
          <rect width="48" height="48" fill="#fff"/>
          <g fill="#000">
            <circle cx="24" cy="11.5" r="5.5"/><circle cx="35.89" cy="20.14" r="5.5"/>
            <circle cx="31.35" cy="34.11" r="5.5"/><circle cx="16.65" cy="34.11" r="5.5"/>
            <circle cx="12.11" cy="20.14" r="5.5"/><circle cx="24" cy="24" r="2.2"/>
          </g>
        </mask>
      </defs>
      <circle cx="24" cy="24" r="22" fill="currentColor" mask="url(#player-reel-holes)"/>
    </svg>
    <p class="player-loader-label">Chargement…</p>
  </div>

  <!-- Polite announcements (UX §7) -->
  <p class="visually-hidden" aria-live="polite" data-player-announce></p>

  <!-- Top bar -->
  <header class="player-top player-chrome">
    <button class="player-btn player-btn--pill" type="button" data-player="back">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
      <span>Retour</span>
    </button>
    <div class="player-titlecard">
      <p class="player-eyebrow">Tokyo monogatari · 1953</p>
      <h2 class="player-title">Voyage à Tokyo</h2>
      <p class="player-meta">
        <span>Un film de Yasujirō Ozu</span>
        <span class="player-badge">4K UHD</span>
        <span class="player-badge">DTS-HD MA 5.1</span>
      </p>
    </div>
  </header>

  <!-- Centre play button (coarse pointers only) -->
  <div class="player-center player-chrome">
    <button class="player-btn player-btn--center" type="button" aria-label="Pause" data-player="toggle">
      <svg class="player-icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>
      <svg class="player-icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>
    </button>
  </div>

  <!-- Bottom bar -->
  <footer class="player-bottom player-chrome">
    <div class="player-timeline">
      <span class="player-time">1:02:14</span>

      <div class="player-seek">
        <!-- Native range first: its :focus-visible drives the visuals through ~ -->
        <input class="player-range" type="range" min="0" max="8160" step="1" value="3734"
               aria-label="Position dans le film"
               aria-valuetext="1 heure 2 minutes sur 2 heures 16">
        <div class="player-track" aria-hidden="true">
          <div class="player-rail">
            <span class="player-buffered"></span>
            <span class="player-hover"></span>
            <span class="player-played"></span>
            <!-- v2: one per chapter -->
            <span class="player-tick" style="--at: .184"></span>
          </div>
          <span class="player-mark" style="--at: .53"></span>
          <div class="player-head"><span class="player-knob"></span></div>
          <div class="player-preview-anchor">
            <div class="player-preview"> <!-- add .has-frame when a trickplay image exists -->
              <img class="player-preview-frame" alt="">
              <span class="player-preview-chapter">Le départ d'Onomichi</span>
              <span class="player-preview-time">1:12:05</span>
            </div>
          </div>
        </div>
      </div>

      <span class="player-time player-time--remaining">−1:13:46</span>
    </div>

    <div class="player-dock">
      <button class="player-btn player-btn--seek" type="button" aria-label="Reculer de 10 secondes" data-player="back10">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>
        <span class="player-btn-num" aria-hidden="true">10</span>
      </button>
      <button class="player-btn player-btn--main" type="button" aria-label="Pause" data-player="toggle">
        <svg class="player-icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>
        <svg class="player-icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>
      </button>
      <button class="player-btn player-btn--seek" type="button" aria-label="Avancer de 10 secondes" data-player="fwd10">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4"/></svg>
        <span class="player-btn-num" aria-hidden="true">10</span>
      </button>

      <button class="player-btn player-btn--mute" type="button" aria-label="Couper le son" data-player="mute">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6"/></svg>
      </button>
      <div class="player-volume">
        <input class="player-range" type="range" min="0" max="1" step=".05" value=".8" aria-label="Volume">
        <div class="player-volume-rail" aria-hidden="true"><span class="player-volume-level"></span></div>
      </div>

      <span class="player-dock-spacer"></span>

      <span class="player-transcode" hidden>Converti par le serveur</span>
      <span class="player-endtime">Fin à 22 h 47</span>
      <button class="player-btn player-btn--pill player-btn--tracks" type="button"
              aria-label="Audio et sous-titres : Japonais, sous-titres Français" data-player="tracks">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 14h4M13 14h4M7 10h10"/></svg>
        <span class="player-btn-label">Audio et sous-titres</span>
      </button>
      <button class="player-btn player-btn--fullscreen" type="button" aria-label="Plein écran" data-player="fullscreen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>
      </button>
    </div>
  </footer>

  <!-- Track panel (add data-open to show) -->
  <section class="player-panel" role="dialog" aria-label="Audio et sous-titres">
    <div class="player-panel-head">
      <h3 class="player-panel-title">Audio et sous-titres</h3>
      <button class="player-btn" type="button" aria-label="Fermer" data-player="close-panel">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
    <div class="player-panel-cols">
      <div class="player-panel-group" role="radiogroup" aria-labelledby="pl-audio">
        <p class="player-panel-label" id="pl-audio">Audio</p>
        <button class="player-option" type="button" role="radio" aria-checked="true">
          <svg class="player-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          <span class="player-option-name">Japonais (VO)</span>
          <span class="player-option-detail">DTS-HD Master Audio <span class="player-badge">5.1</span></span>
        </button>
        <p class="player-panel-lang">Français</p>
        <button class="player-option" type="button" role="radio" aria-checked="false">
          <svg class="player-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          <span class="player-option-name">Français</span>
          <span class="player-option-detail">Dolby Digital Plus <span class="player-badge">7.1</span></span>
        </button>
        <button class="player-option" type="button" role="radio" aria-checked="false">
          <svg class="player-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          <span class="player-option-name">Français · Audiodescription</span>
          <span class="player-option-detail">Stéréo</span>
        </button>
      </div>
      <div class="player-panel-group" role="radiogroup" aria-labelledby="pl-subs">
        <p class="player-panel-label" id="pl-subs">Sous-titres</p>
        <button class="player-option" type="button" role="radio" aria-checked="false">
          <svg class="player-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          <span class="player-option-name">Aucun</span>
          <span class="player-option-detail player-option-hint">Les passages en langue étrangère restent sous-titrés.</span>
        </button>
        <button class="player-option" type="button" role="radio" aria-checked="true">
          <svg class="player-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          <span class="player-option-name">Français</span>
          <span class="player-option-detail"><span class="player-badge">PGS</span>
            <span class="player-option-hint">Le serveur devra convertir la vidéo</span></span>
        </button>
      </div>
    </div>
  </section>

  <!-- End card (shown when data-state="ended") -->
  <section class="player-endcard" aria-labelledby="pl-end-title">
    <p class="player-eyebrow">Tokyo monogatari · 1953</p>
    <h2 class="player-title" id="pl-end-title">Voyage à Tokyo</h2>
    <p class="player-meta"><span>Un film de Yasujirō Ozu</span></p>
    <p class="player-seen">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg> Vu
    </p>
    <div class="player-endcard-actions">
      <button class="player-action player-action--primary" type="button">Retour à la fiche</button>
      <button class="player-action" type="button">Revoir depuis le début</button>
    </div>
  </section>

  <!-- Error dialog (role="alertdialog", only one at a time) -->
  <!--
  <section class="player-dialog" role="alertdialog" aria-labelledby="pl-err" aria-describedby="pl-err-text">
    <h2 class="player-dialog-title" id="pl-err">Connexion au serveur perdue.</h2>
    <p id="pl-err-text">Ta position est enregistrée à 1:12:05.</p>
    <div class="player-endcard-actions">
      <button class="player-action player-action--primary" type="button">Réessayer</button>
      <button class="player-action" type="button">Retour à la fiche</button>
    </div>
  </section>
  -->
</div>
```

### State hooks (set by the player script on `.player`)

| Attribute | Values | Effect |
|---|---|---|
| `data-phase` | `launch` → `play` → `exit` | Runs the launch and exit choreography |
| `data-launch` | `cover` \| `plain` | Whether a cover clone flies in |
| `data-chrome` | `shown` \| `hidden` | Controls, scrims, cursor, subtitle lift |
| `data-state` | `opening` \| `playing` \| `paused` \| `buffering` \| `ended` | Picture visibility, loader, play/pause icon, end card |
| `data-muted` | present / absent | Dims the volume level |
| `data-open` on `.player-panel` | present / absent | Track panel |

### Custom properties (set by the script)

| Property | On | Value |
|---|---|---|
| `--played`, `--buffered` | `.player` | 0 → 1 (update `--played` in `requestAnimationFrame` while playing) |
| `--hover` | `.player` | 0 → 1, pointer position over the seek bar |
| `--preview-at` | `.player` | `--hover` clamped so the preview never leaves the screen: `clamp(half, hover, 1 − half)` where `half = preview width / 2 / track width` |
| `--volume` | `.player` | 0 → 1 |
| `--at` | `.player-tick`, `.player-mark` | 0 → 1 |
| `--from-x`, `--from-y`, `--from-s`, `--from-ry`, `--from-rz` | `.player-launch-cover` | FLIP start (see §6) |

---

## 5. Stylesheet

Paste at the end of `prototype/styles.css` (and later the Kino web client). **Delete the prototype placeholder block** (`.player`, `.player-screen`, `.player-bar`, `.player .small`, `.player .progress`, `.player-times`, `.player-controls`, `.player-note`, currently lines 445–456): this stylesheet replaces it and reuses the `.player` root name.

Notes:
- The player sits at `z-index: 60`, above `.overlay` (50) and the page grain (`body::after`, 40). That is deliberate: no grain on the picture.
- The `.player` element must not also carry `.overlay` (which sets `overflow: auto`).
- Only `[data-input='remote']` turns on the full TV layout: Google TV web views often report a CSS width of 960 px, so a width query cannot detect a TV. The `min-width: 1600px` query is a milder bump for large desktop screens.

```css
/* ==========================================================================
   KINO PLAYER
   The house lights go down: always dark, tinted by the theme, accent on
   progress and focus. Animates transform and opacity only.
   States on .player: data-phase (launch|play|exit), data-launch (cover|plain),
   data-chrome (shown|hidden), data-state (opening|playing|paused|buffering|ended),
   data-muted. Panel: .player-panel[data-open].
   ========================================================================== */

/* ---------- Tokens ---------- */

.player {
  --pl-fg: #f2ede4;
  --pl-fg-rgb: 242 237 228;
  --pl-muted: rgb(242 237 228 / .72);
  --pl-accent: var(--accent);
  --pl-accent-fg: var(--accent-fg);
  --pl-accent-rgb: 233 180 76;
  --pl-shade-rgb: 12 8 8;
  --pl-amb: var(--amb, var(--accent));

  --pl-ease: cubic-bezier(.2, .8, .2, 1);
  --pl-ease-out: cubic-bezier(.16, 1, .3, 1);
  --pl-ease-in: cubic-bezier(.4, 0, 1, 1);
  --pl-ease-io: cubic-bezier(.45, 0, .55, 1);
  --pl-t-show: 140ms;
  --pl-t-hide: 200ms;

  --pl-pad-x: 40px;
  --pl-pad-y: 28px;
  --pl-btn: 48px;
  --pl-btn-main: 60px;
  --pl-btn-center: 72px;
  --pl-icon: 24px;
  --pl-icon-main: 30px;
  --pl-title: 32px;
  --pl-text: 14px;
  --pl-small: 12px;
  --pl-rail: 4px;
  --pl-knob: 14px;
  --pl-hit: 28px;
  --pl-reel: 40px;
  --pl-frame-w: 192px;
  --pl-lift: 132px;
  --pl-cover-h: min(62vh, 135vw);
  --pl-ring: 0 0 0 2px rgb(0 0 0 / .85), 0 0 0 5px var(--pl-accent);
}

[data-kino-theme='velours'] .player { --pl-accent-rgb: 233 180 76; --pl-shade-rgb: 16 4 8; }
[data-kino-theme='cobalt'] .player { --pl-accent-rgb: 255 122 69; --pl-shade-rgb: 4 8 26; }
[data-kino-theme='salle'] .player { --pl-accent-rgb: 232 85 63; --pl-shade-rgb: 10 9 8; }
[data-kino-theme='papier'] .player {
  --pl-accent: #9aa8db; --pl-accent-fg: #0b1030; --pl-accent-rgb: 154 168 219; --pl-shade-rgb: 8 9 14;
}

/* ---------- Root and layers ---------- */

.player {
  position: fixed; inset: 0; z-index: 60;
  display: block; overflow: hidden; isolation: isolate;
  background: transparent; color: var(--pl-fg); color-scheme: dark;
  font-family: var(--font-ui); font-size: var(--pl-text); line-height: 1.4;
  -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent;
  user-select: none; -webkit-user-select: none;
}
.player[data-chrome='hidden'] { cursor: none; }
.player[data-phase='exit'] { pointer-events: none; }
.player svg { stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; fill: none; }

/* The dark room */
.player-veil { position: absolute; inset: 0; z-index: 0; background: #000; pointer-events: none; }
.player-veil::before {
  content: ''; position: absolute; inset: -10%;
  background: radial-gradient(60% 55% at 50% 45%, var(--pl-amb), transparent 70%);
  opacity: .22;
}
.player-veil::after {
  content: ''; position: absolute; inset: 0; opacity: .14;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .46 0 0 0 0 .42 0 0 0 .5 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}

/* The picture */
.player-stage { position: absolute; inset: 0; z-index: 1; }
.player-stage::before {
  content: ''; position: absolute; inset: 0; background: #000;
  transition: opacity 400ms var(--pl-ease-out);
}
.player-video {
  position: relative; display: block; width: 100%; height: 100%;
  object-fit: contain; background: transparent;
  transition: opacity 400ms var(--pl-ease-out);
}
.player[data-state='opening'] .player-stage::before,
.player[data-state='opening'] .player-video { opacity: 0; }

/* Launch-only layers */
.player-lamp {
  position: absolute; inset: 8% 12%; z-index: 2; pointer-events: none; opacity: 0;
  background: radial-gradient(closest-side, #fff6e6 0%, var(--pl-amb) 45%, transparent 100%);
}
.player-launch-cover {
  position: absolute; left: 50%; top: 50%; z-index: 3; pointer-events: none; opacity: 0;
  width: calc(var(--pl-cover-h) * 2 / 3); height: var(--pl-cover-h);
  margin: calc(var(--pl-cover-h) / -2) 0 0 calc(var(--pl-cover-h) / -3);
  container-type: inline-size;
}
.player-launch-cover > .thumb { width: 100%; height: 100%; }
.player-launch-cover .cover { box-shadow: 0 40px 80px -30px rgb(0 0 0 / .8); }
.player:not([data-phase='launch']) .player-lamp,
.player:not([data-phase='launch']) .player-launch-cover,
.player[data-launch='plain'] .player-launch-cover { display: none; }

/* ---------- Scrims ---------- */

.player-scrim { position: absolute; left: 0; right: 0; z-index: 4; pointer-events: none; }
.player-scrim--top {
  top: 0; height: 32%;
  background: linear-gradient(to bottom,
    rgb(var(--pl-shade-rgb) / .78) 0%, rgb(var(--pl-shade-rgb) / .55) 30%,
    rgb(var(--pl-shade-rgb) / .22) 65%, rgb(var(--pl-shade-rgb) / 0) 100%);
}
.player-scrim--bottom {
  bottom: 0; height: 44%;
  background: linear-gradient(to top,
    rgb(var(--pl-shade-rgb) / .82) 0%, rgb(var(--pl-shade-rgb) / .62) 25%,
    rgb(var(--pl-shade-rgb) / .32) 55%, rgb(var(--pl-shade-rgb) / .1) 80%, rgb(var(--pl-shade-rgb) / 0) 100%);
}

/* ---------- Chrome show / hide ---------- */

.player-chrome {
  visibility: visible;
  transition: opacity var(--pl-t-show) var(--pl-ease), transform var(--pl-t-show) var(--pl-ease), visibility 0s;
}
.player[data-chrome='hidden'] .player-chrome {
  opacity: 0; visibility: hidden; pointer-events: none;
  transition: opacity var(--pl-t-hide) var(--pl-ease-in), transform var(--pl-t-hide) var(--pl-ease-in),
    visibility 0s linear var(--pl-t-hide);
}
.player[data-chrome='hidden'] .player-top { transform: translate3d(0, -8px, 0); }
.player[data-chrome='hidden'] .player-bottom { transform: translate3d(0, 8px, 0); }

/* ---------- Subtitles ---------- */

.player-subs {
  position: absolute; z-index: 5; left: var(--pl-pad-x); right: var(--pl-pad-x);
  bottom: calc(var(--pl-pad-y) + 5vh + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; align-items: center; gap: .1em;
  text-align: center; pointer-events: none;
  transition: transform 240ms var(--pl-ease);
}
.player[data-chrome='shown'] .player-subs { transform: translate3d(0, calc(-1 * var(--pl-lift)), 0); }
.player-cue {
  margin: 0; max-width: 34em;
  font-family: var(--font-ui); font-weight: 500; font-size: clamp(18px, 4.4vh, 64px); line-height: 1.22;
  color: #fff; text-wrap: balance;
  text-shadow: 2px 0 0 #000, -2px 0 0 #000, 0 2px 0 #000, 0 -2px 0 #000,
    0 2px 6px rgb(0 0 0 / .8), 0 4px 18px rgb(0 0 0 / .5);
}
.player-video::cue {
  font-family: var(--font-ui); font-weight: 500; font-size: clamp(18px, 4.4vh, 64px); line-height: 1.22;
  color: #fff; background: transparent;
  text-shadow: 2px 0 0 #000, -2px 0 0 #000, 0 2px 0 #000, 0 -2px 0 #000, 0 2px 6px rgb(0 0 0 / .8);
}

/* ---------- Buttons ---------- */

.player-btn {
  position: relative; flex: none;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  width: var(--pl-btn); height: var(--pl-btn); padding: 0;
  border: 0; border-radius: 50%; background: none; color: var(--pl-fg); cursor: pointer;
  font: inherit; -webkit-tap-highlight-color: transparent;
  transition: transform 160ms var(--pl-ease);
}
.player-btn::before {
  content: ''; position: absolute; inset: 0; border-radius: inherit;
  background: rgb(var(--pl-fg-rgb) / .14); opacity: 0;
  transition: opacity 140ms var(--pl-ease);
}
.player-btn > * { position: relative; }
.player-btn svg { width: var(--pl-icon); height: var(--pl-icon); flex: none; }
.player-btn:active { transform: scale(.94); }
.player-btn:focus { outline: none; }
.player-btn:focus-visible { box-shadow: var(--pl-ring); }
.player-btn:focus-visible::before { opacity: 1; }

.player-btn--main { width: var(--pl-btn-main); height: var(--pl-btn-main); }
.player-btn--main::before {
  opacity: 1; background: rgb(var(--pl-fg-rgb) / .08);
  box-shadow: inset 0 0 0 1.5px rgb(var(--pl-fg-rgb) / .55);
}
.player-btn--main svg, .player-btn--center svg { width: var(--pl-icon-main); height: var(--pl-icon-main); }
.player-btn--center { width: var(--pl-btn-center); height: var(--pl-btn-center); }
.player-btn--center::before {
  opacity: 1; background: rgb(var(--pl-shade-rgb) / .5);
  box-shadow: inset 0 0 0 1.5px rgb(var(--pl-fg-rgb) / .6);
}

/* Play icon is filled, pause is stroked; the shown one scales in */
.player-icon-play { fill: currentColor !important; stroke-width: 1.25 !important; }
.player-icon-pause { display: none; stroke-width: 2.5 !important; }
.player[data-state='playing'] .player-icon-play,
.player[data-state='buffering'] .player-icon-play { display: none; }
.player[data-state='playing'] .player-icon-pause,
.player[data-state='buffering'] .player-icon-pause { display: block; }
.player-icon-play, .player-icon-pause { animation: player-icon-in 160ms var(--pl-ease) both; }

.player-btn-num {
  position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-46%);
  font-family: var(--font-spine); font-size: calc(var(--pl-icon) * .38); font-weight: 600;
  line-height: 1; text-align: center; pointer-events: none;
}

.player-btn--pill {
  width: auto; padding: 0 18px 0 12px; border-radius: 999px;
  font-size: var(--pl-small); font-weight: 600; letter-spacing: .12em; text-transform: uppercase; white-space: nowrap;
}
.player-btn--pill::before { opacity: 1; background: transparent; box-shadow: inset 0 0 0 1px rgb(var(--pl-fg-rgb) / .32); }
.player-btn--pill svg { width: calc(var(--pl-icon) * .8); height: calc(var(--pl-icon) * .8); }

@media (hover: hover) {
  .player-btn:hover::before { opacity: 1; }
  .player-btn--main:hover::before { background: rgb(var(--pl-fg-rgb) / .16); }
  .player-btn--pill:hover::before { background: rgb(var(--pl-fg-rgb) / .1); box-shadow: inset 0 0 0 1px rgb(var(--pl-fg-rgb) / .7); }
}

/* ---------- Top bar and title card ---------- */

.player-top {
  position: absolute; top: 0; left: 0; right: 0; z-index: 8;
  display: flex; align-items: flex-start; gap: 24px;
  padding: calc(var(--pl-pad-y) + env(safe-area-inset-top)) calc(var(--pl-pad-x) + env(safe-area-inset-right))
    0 calc(var(--pl-pad-x) + env(safe-area-inset-left));
}
.player-titlecard { min-width: 0; max-width: min(64%, 42em); padding-top: 2px; }
.player-eyebrow {
  margin: 0; font-size: var(--pl-small); font-weight: 600; letter-spacing: .16em; text-transform: uppercase;
  color: var(--pl-accent);
}
.player-title {
  margin: 4px 0 6px;
  font-family: var(--font-display); font-weight: 400; font-size: var(--pl-title); line-height: 1.05;
  letter-spacing: -.015em; font-optical-sizing: auto; text-wrap: balance;
  text-shadow: 0 1px 18px rgb(0 0 0 / .45);
}
.player-meta {
  margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
  font-family: var(--font-display); font-style: italic; font-size: calc(var(--pl-text) + 1px); color: var(--pl-muted);
}
.player-badge {
  display: inline-flex; align-items: center; height: 1.7em; padding: 0 .5em;
  border: 1px solid currentColor; border-radius: 2px;
  font-family: var(--font-spine); font-style: normal; font-weight: 500; font-size: var(--pl-small);
  letter-spacing: .06em; line-height: 1; text-transform: uppercase; color: var(--pl-fg); opacity: .85;
}

/* ---------- Centre button (touch) ---------- */

.player-center {
  position: absolute; inset: 0; z-index: 8;
  display: none; align-items: center; justify-content: center; pointer-events: none;
}
.player-center > * { pointer-events: auto; }

/* ---------- Bottom bar ---------- */

.player-bottom {
  position: absolute; left: 0; right: 0; bottom: 0; z-index: 8;
  display: flex; flex-direction: column; gap: 6px;
  padding: 0 calc(var(--pl-pad-x) + env(safe-area-inset-right))
    calc(var(--pl-pad-y) + env(safe-area-inset-bottom)) calc(var(--pl-pad-x) + env(safe-area-inset-left));
}
.player-timeline {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 16px;
}
.player-time {
  min-width: 5ch; font-size: var(--pl-text); font-weight: 500; letter-spacing: .01em;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.player-time--remaining { color: var(--pl-muted); text-align: right; }

.player-dock { display: flex; align-items: center; gap: 4px; }
.player-dock-spacer { flex: 1; }
.player-endtime, .player-transcode {
  margin-right: 12px; font-size: var(--pl-small); color: var(--pl-muted);
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.player-transcode { font-family: var(--font-display); font-style: italic; font-size: calc(var(--pl-small) + 1px); }
.player-transcode[hidden] { display: none; }

/* ---------- Seek bar ---------- */

.player-seek {
  position: relative; display: flex; align-items: center;
  height: var(--pl-hit); touch-action: none;
}
/* Native range on top, invisible: it owns input and accessibility */
.player-range {
  position: absolute; inset: 0; z-index: 2; width: 100%; height: 100%; margin: 0;
  opacity: 0; cursor: pointer; -webkit-appearance: none; appearance: none; background: transparent;
}
.player-range:focus { outline: none; }

.player-track { position: relative; width: 100%; height: var(--pl-rail); }
.player-rail {
  position: absolute; inset: 0; overflow: hidden; border-radius: var(--pl-rail);
  background: rgb(var(--pl-fg-rgb) / .2); box-shadow: 0 0 0 .5px rgb(0 0 0 / .3);
  transition: transform 160ms var(--pl-ease);
}
.player-buffered, .player-hover, .player-played {
  position: absolute; inset: 0; transform-origin: 0 50%;
}
.player-buffered { background: rgb(var(--pl-fg-rgb) / .34); transform: scaleX(var(--buffered, 0)); }
.player-hover {
  background: rgb(var(--pl-fg-rgb) / .3); transform: scaleX(var(--hover, 0));
  opacity: 0; transition: opacity 120ms var(--pl-ease);
}
.player-played { background: var(--pl-accent); transform: scaleX(var(--played, 0)); }
.player-tick {
  position: absolute; top: 0; bottom: 0; left: calc(var(--at) * 100%);
  width: 2px; margin-left: -1px; background: rgb(var(--pl-shade-rgb) / .9);
}
.player-mark {
  position: absolute; top: 50%; left: calc(var(--at) * 100%);
  width: 2px; height: calc(var(--pl-rail) + 8px); margin: calc((var(--pl-rail) + 8px) / -2) 0 0 -1px;
  border-radius: 1px; background: var(--pl-fg); opacity: .7; pointer-events: none;
}

.player-head {
  position: absolute; inset: 0; pointer-events: none;
  transform: translate3d(calc(var(--played, 0) * 100%), 0, 0);
}
.player-knob {
  position: absolute; left: 0; top: 50%;
  width: var(--pl-knob); height: var(--pl-knob);
  margin: calc(var(--pl-knob) / -2) 0 0 calc(var(--pl-knob) / -2);
  border-radius: 50%; background: var(--pl-fg);
  box-shadow: 0 0 0 1px rgb(0 0 0 / .25), 0 2px 8px rgb(0 0 0 / .5);
  transform: scale(0); transition: transform 160ms var(--pl-ease);
}

.player-preview-anchor {
  position: absolute; inset: 0; pointer-events: none;
  transform: translate3d(calc(var(--preview-at, var(--hover, 0)) * 100%), 0, 0);
}
.player-preview {
  position: absolute; left: 0; bottom: calc(100% + 12px);
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  opacity: 0; transform: translate3d(-50%, 6px, 0);
  transition: opacity 120ms var(--pl-ease), transform 160ms var(--pl-ease);
}
.player-preview::after { content: ''; width: 1px; height: 8px; background: rgb(var(--pl-fg-rgb) / .6); }
.player-preview-frame {
  display: none; width: var(--pl-frame-w); aspect-ratio: 16 / 9; object-fit: cover;
  border-radius: 3px; background: #000;
  box-shadow: 0 0 0 1px rgb(var(--pl-fg-rgb) / .25), 0 12px 30px -8px rgb(0 0 0 / .8);
}
.player-preview.has-frame .player-preview-frame { display: block; }
.player-preview-chapter {
  max-width: var(--pl-frame-w); overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-family: var(--font-display); font-style: italic; font-size: calc(var(--pl-small) + 1px);
  text-shadow: 0 1px 8px rgb(0 0 0 / .8);
}
.player-preview-chapter:empty { display: none; }
.player-preview-time {
  padding: 3px 9px; border-radius: 3px;
  background: rgb(var(--pl-shade-rgb) / .9); box-shadow: 0 0 0 1px rgb(var(--pl-fg-rgb) / .14);
  font-size: var(--pl-small); font-weight: 600; letter-spacing: .02em; font-variant-numeric: tabular-nums;
}

/* Seek bar: engaged (hover, keyboard focus, dragging) */
.player-range:focus-visible ~ .player-track .player-rail,
.player-seek.is-scrubbing .player-rail { transform: scaleY(1.6); }
.player-range:focus-visible ~ .player-track .player-knob { transform: scale(1); box-shadow: var(--pl-ring); }
.player-seek.is-scrubbing .player-knob { transform: scale(1.15); }
.player-seek.is-scrubbing .player-preview,
.player-range:focus-visible ~ .player-track .player-preview { opacity: 1; transform: translate3d(-50%, 0, 0); }
.player-range:focus-visible ~ .player-track .player-preview-anchor { transform: translate3d(calc(var(--preview-at, var(--played, 0)) * 100%), 0, 0); }
@media (hover: hover) {
  .player-seek:hover .player-rail { transform: scaleY(1.6); }
  .player-seek:hover .player-knob { transform: scale(1); }
  .player-seek:hover .player-hover { opacity: 1; }
  .player-seek:hover .player-preview { opacity: 1; transform: translate3d(-50%, 0, 0); }
}

/* ---------- Volume (web only) ---------- */

.player-volume {
  position: relative; display: flex; align-items: center;
  width: 88px; height: var(--pl-btn); margin-right: 8px;
}
.player-volume-rail {
  position: relative; width: 100%; height: 3px; border-radius: 3px; overflow: hidden;
  background: rgb(var(--pl-fg-rgb) / .24);
}
.player-volume-level {
  position: absolute; inset: 0; transform-origin: 0 50%; transform: scaleX(var(--volume, 1));
  background: var(--pl-fg);
}
.player[data-muted] .player-volume-level { opacity: .35; }
.player-volume .player-range:focus-visible ~ .player-volume-rail { box-shadow: var(--pl-ring); }

/* ---------- Seek feedback (±10 s) ---------- */

.player-ripple {
  position: absolute; top: 0; bottom: 0; z-index: 6; width: 36%;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  pointer-events: none; opacity: 0;
  transition: opacity 240ms var(--pl-ease-in);
}
.player-ripple::before {
  content: ''; position: absolute; inset: 0; transform: scaleX(.7);
  transition: transform 300ms var(--pl-ease-in);
}
.player-ripple--back { left: 0; }
.player-ripple--back::before {
  transform-origin: 0 50%; border-radius: 0 50% 50% 0 / 0 50% 50% 0;
  background: radial-gradient(farthest-side at 0% 50%, rgb(var(--pl-fg-rgb) / .16), rgb(var(--pl-fg-rgb) / .05) 65%, transparent);
}
.player-ripple--fwd { right: 0; }
.player-ripple--fwd::before {
  transform-origin: 100% 50%; border-radius: 50% 0 0 50% / 50% 0 0 50%;
  background: radial-gradient(farthest-side at 100% 50%, rgb(var(--pl-fg-rgb) / .16), rgb(var(--pl-fg-rgb) / .05) 65%, transparent);
}
.player-ripple.is-active { opacity: 1; transition: opacity 90ms var(--pl-ease); }
.player-ripple.is-active::before { transform: scaleX(1); transition: transform 420ms var(--pl-ease-out); }
.player-ripple > * { position: relative; }

.player-chevrons { display: flex; gap: 0; }
.player-ripple--back .player-chevrons { flex-direction: row-reverse; }
.player-chevrons svg { width: 20px; height: 20px; stroke-width: 2.25; opacity: .25; }
.player-ripple.is-active .player-chevrons svg { animation: player-chevron 600ms linear infinite; }
.player-ripple.is-active .player-chevrons svg:nth-child(2) { animation-delay: 90ms; }
.player-ripple.is-active .player-chevrons svg:nth-child(3) { animation-delay: 180ms; }
.player-ripple-label {
  padding: 3px 12px; border-radius: 999px; background: rgb(var(--pl-shade-rgb) / .55);
  font-family: var(--font-spine); font-weight: 500; font-size: calc(var(--pl-text) * 1.35);
  letter-spacing: .04em; font-variant-numeric: tabular-nums;
}
.player-ripple-label.is-bump { animation: player-bump 220ms var(--pl-ease); }

/* ---------- Loading: reel and light leak ---------- */

.player-loader {
  position: absolute; inset: 0; z-index: 7;
  display: grid; place-content: center; justify-items: center; gap: 14px;
  pointer-events: none; opacity: 0; visibility: hidden;
  transition: opacity 240ms var(--pl-ease-in), visibility 0s linear 240ms;
}
.player[data-state='opening'] .player-loader,
.player[data-state='buffering'] .player-loader {
  opacity: 1; visibility: visible; transition: opacity 320ms var(--pl-ease), visibility 0s;
}
.player-reel {
  width: var(--pl-reel); height: var(--pl-reel); color: var(--pl-fg); opacity: .8;
  stroke: none !important; fill: initial !important;
  animation: player-reel-spin 2.4s linear infinite paused;
}
.player-leak {
  position: absolute; top: -24vmax; left: -24vmax; width: 72vmax; height: 72vmax; border-radius: 50%;
  background: radial-gradient(closest-side, rgb(255 168 92 / .55), rgb(var(--pl-accent-rgb) / .22) 55%, transparent);
  opacity: 0;
  animation: player-leak 5.2s ease-in-out infinite alternate paused;
}
.player[data-state='opening'] :is(.player-reel, .player-leak),
.player[data-state='buffering'] :is(.player-reel, .player-leak) { animation-play-state: running; }
.player-loader-label {
  margin: 0; font-size: var(--pl-small); font-weight: 600; letter-spacing: .16em; text-transform: uppercase;
  color: var(--pl-muted); text-shadow: 0 1px 8px rgb(0 0 0 / .8);
}

/* ---------- Track panel ---------- */

.player-panel {
  position: absolute; top: 0; right: 0; bottom: 0; z-index: 9;
  width: clamp(360px, 40%, 720px);
  display: flex; flex-direction: column;
  padding: calc(var(--pl-pad-y) + env(safe-area-inset-top)) calc(var(--pl-pad-x) + env(safe-area-inset-right))
    calc(var(--pl-pad-y) + env(safe-area-inset-bottom)) 32px;
  overflow-y: auto; overscroll-behavior: contain;
  background: rgb(var(--pl-shade-rgb) / .95);
  box-shadow: -1px 0 0 rgb(var(--pl-fg-rgb) / .08), -40px 0 80px -20px rgb(0 0 0 / .6);
  opacity: 0; visibility: hidden; transform: translate3d(24px, 0, 0);
  transition: opacity 200ms var(--pl-ease-in), transform 200ms var(--pl-ease-in), visibility 0s linear 200ms;
}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .player-panel {
    background: rgb(var(--pl-shade-rgb) / .78);
    -webkit-backdrop-filter: blur(20px) saturate(1.1); backdrop-filter: blur(20px) saturate(1.1);
  }
}
.player-panel[data-open] {
  opacity: 1; visibility: visible; transform: none;
  transition: opacity 280ms var(--pl-ease), transform 280ms var(--pl-ease-out), visibility 0s;
}
.player-panel-head {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid rgb(var(--pl-fg-rgb) / .12);
}
.player-panel-title {
  margin: 0; font-family: var(--font-display); font-weight: 400;
  font-size: calc(var(--pl-title) * .8); line-height: 1.1; letter-spacing: -.01em;
}
.player-panel-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px; align-items: start; }
.player-panel-group { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.player-panel-label {
  margin: 0 0 10px; font-size: var(--pl-small); font-weight: 600; letter-spacing: .16em; text-transform: uppercase;
  color: var(--pl-accent);
}
.player-panel-lang {
  margin: 14px 0 4px 46px; font-family: var(--font-display); font-style: italic;
  font-size: calc(var(--pl-small) + 1px); color: var(--pl-muted);
}

.player-option {
  position: relative; width: 100%; min-height: 48px;
  display: grid; grid-template-columns: 22px minmax(0, 1fr); column-gap: 12px; align-items: start;
  padding: 12px; border: 0; border-radius: 6px; background: none; cursor: pointer;
  font: inherit; text-align: left; color: var(--pl-muted);
}
.player-option::before {
  content: ''; position: absolute; inset: 0; border-radius: inherit;
  background: rgb(var(--pl-fg-rgb) / .08); opacity: 0; transition: opacity 140ms var(--pl-ease);
}
.player-option > * { position: relative; }
.player-option:focus { outline: none; }
.player-option:focus-visible { box-shadow: inset 0 0 0 3px var(--pl-accent); }
.player-option:focus-visible::before { opacity: 1; }
@media (hover: hover) { .player-option:hover::before { opacity: 1; } }
.player-option-check {
  grid-row: 1 / span 2; width: 20px; height: 20px; margin-top: 1px;
  color: var(--pl-accent); stroke-width: 2.25 !important; opacity: 0;
}
.player-option[aria-checked='true'] { color: var(--pl-fg); }
.player-option[aria-checked='true'] .player-option-check { opacity: 1; }
.player-option-name { font-size: calc(var(--pl-text) + 1px); font-weight: 500; line-height: 1.3; }
.player-option-detail {
  grid-column: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 4px;
  font-size: var(--pl-small); color: var(--pl-muted);
}
.player-option-hint { font-family: var(--font-display); font-style: italic; font-size: calc(var(--pl-small) + 1px); }

/* ---------- End card and dialogs ---------- */

.player-endcard {
  position: absolute; inset: 0; z-index: 9;
  display: grid; place-content: center; justify-items: center; gap: 6px;
  padding: var(--pl-pad-y) var(--pl-pad-x); text-align: center;
  background: radial-gradient(70% 60% at 50% 45%, rgb(var(--pl-shade-rgb) / .7), rgb(var(--pl-shade-rgb) / .96));
  opacity: 0; visibility: hidden;
  transition: opacity 240ms var(--pl-ease-in), visibility 0s linear 240ms;
}
.player[data-state='ended'] .player-endcard {
  opacity: 1; visibility: visible; transition: opacity 600ms var(--pl-ease), visibility 0s;
}
.player-endcard .player-title { font-size: calc(var(--pl-title) * 1.5); }
.player-endcard .player-meta { justify-content: center; }
.player-seen {
  display: inline-flex; align-items: center; gap: 8px; margin: 14px 0 0;
  font-size: var(--pl-small); font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: var(--pl-accent);
}
.player-seen svg { width: 18px; height: 18px; stroke-width: 2.25; }
.player-endcard-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 22px; }
.player-action {
  display: inline-flex; align-items: center; min-height: 48px; padding: 0 22px;
  border: 1px solid var(--pl-accent); border-radius: 2px; background: transparent; color: var(--pl-accent);
  font: inherit; font-size: var(--pl-small); font-weight: 600; letter-spacing: .12em; text-transform: uppercase;
  cursor: pointer; transition: transform 160ms var(--pl-ease);
}
.player-action--primary { background: var(--pl-accent); color: var(--pl-accent-fg); }
.player-action:active { transform: scale(.97); }
.player-action:focus { outline: none; }
.player-action:focus-visible { box-shadow: var(--pl-ring); }

.player-dialog {
  position: absolute; left: 50%; top: 50%; z-index: 10;
  width: min(520px, calc(100% - 32px)); padding: 28px 28px 24px;
  transform: translate(-50%, -50%); border-radius: 12px;
  background: rgb(var(--pl-shade-rgb) / .97);
  box-shadow: 0 0 0 1px rgb(var(--pl-fg-rgb) / .1), 0 30px 80px -20px #000;
  animation: player-dialog-in 240ms var(--pl-ease-out) both;
}
.player-dialog-title { margin: 0 0 8px; font-family: var(--font-display); font-weight: 400; font-size: 26px; line-height: 1.15; }
.player-dialog p { margin: 0; color: var(--pl-muted); }
.player-dialog .player-endcard-actions { justify-content: flex-start; }

/* ==========================================================================
   Launch: "Extinction des feux" (700 ms)
   Final keyframe of each animation = the element's base style, so skipping
   (data-phase -> play) never jumps.
   ========================================================================== */

.player[data-phase='launch'] .player-veil { animation: player-fade-in 360ms var(--pl-ease-io) both; }
.player[data-phase='launch'] .player-launch-cover { animation: player-cover-in 600ms both; }
.player[data-phase='launch'] .player-lamp { animation: player-lamp 340ms var(--pl-ease) 300ms both; }
.player[data-phase='launch'] .player-stage { animation: player-stage-in 320ms var(--pl-ease-out) 380ms both; }
.player[data-phase='launch'] :is(.player-scrim, .player-top, .player-bottom, .player-center) {
  animation: player-fade-in 240ms var(--pl-ease) 380ms both;
}
.player[data-phase='launch'] .player-titlecard > * { animation: player-credit 220ms var(--pl-ease-out) 400ms both; }
.player[data-phase='launch'] .player-titlecard > :nth-child(2) { animation-delay: 440ms; }
.player[data-phase='launch'] .player-titlecard > :nth-child(3) { animation-delay: 480ms; }

/* No source cover: shorter, no flight */
.player[data-phase='launch'][data-launch='plain'] .player-veil { animation-duration: 300ms; }
.player[data-phase='launch'][data-launch='plain'] .player-lamp { animation-delay: 160ms; }
.player[data-phase='launch'][data-launch='plain'] .player-stage { animation-delay: 200ms; }
.player[data-phase='launch'][data-launch='plain'] :is(.player-scrim, .player-top, .player-bottom, .player-center) { animation-delay: 280ms; }
.player[data-phase='launch'][data-launch='plain'] .player-titlecard > * { animation-delay: 300ms; }
.player[data-phase='launch'][data-launch='plain'] .player-titlecard > :nth-child(2) { animation-delay: 340ms; }
.player[data-phase='launch'][data-launch='plain'] .player-titlecard > :nth-child(3) { animation-delay: 380ms; }

/* ==========================================================================
   Exit: "Lumières" (500 ms)
   ========================================================================== */

.player[data-phase='exit'] :is(.player-chrome, .player-subs, .player-panel, .player-loader, .player-endcard, .player-ripple) {
  opacity: 0; transition: opacity 120ms var(--pl-ease-in);
}
.player[data-phase='exit'] .player-stage { animation: player-stage-out 220ms var(--pl-ease-in) both; }
.player[data-phase='exit'] .player-veil { animation: player-veil-out 300ms cubic-bezier(0, 0, .2, 1) 200ms both; }

/* ---------- Keyframes ---------- */

@keyframes player-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes player-veil-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes player-cover-in {
  0% {
    opacity: 1;
    transform: perspective(1400px) translate3d(var(--from-x, 0px), var(--from-y, 0px), 0)
      scale(var(--from-s, .6)) rotateY(var(--from-ry, -10deg)) rotateZ(var(--from-rz, -2deg));
    animation-timing-function: cubic-bezier(.2, .8, .2, 1);
  }
  70% {
    opacity: 1;
    transform: perspective(1400px) translate3d(0, 0, 0) scale(1) rotateY(0deg) rotateZ(0deg);
    animation-timing-function: cubic-bezier(.4, 0, 1, 1);
  }
  100% {
    opacity: 0;
    transform: perspective(1400px) translate3d(0, 0, 0) scale(1.08) rotateY(0deg) rotateZ(0deg);
  }
}
@keyframes player-lamp {
  0% { opacity: 0; transform: scale(.6); }
  45% { opacity: .5; }
  100% { opacity: 0; transform: scale(1.25); }
}
@keyframes player-stage-in { from { opacity: 0; transform: scale(1.02); } to { opacity: 1; transform: none; } }
@keyframes player-stage-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: scale(.985); } }
@keyframes player-credit { from { opacity: 0; transform: translate3d(0, 10px, 0); } to { opacity: 1; transform: none; } }
@keyframes player-icon-in { from { opacity: 0; transform: scale(.7); } to { opacity: 1; transform: none; } }
@keyframes player-chevron { 0%, 100% { opacity: .25; } 35% { opacity: 1; } }
@keyframes player-bump { 0%, 100% { transform: scale(1); } 40% { transform: scale(1.12); } }
@keyframes player-reel-spin { to { transform: rotate(360deg); } }
@keyframes player-leak {
  from { opacity: .12; transform: translate3d(0, 0, 0) scale(1); }
  to { opacity: .38; transform: translate3d(6vmax, 4vmax, 0) scale(1.12); }
}
@keyframes player-dialog-in {
  from { opacity: 0; transform: translate(-50%, calc(-50% + 12px)); }
  to { opacity: 1; transform: translate(-50%, -50%); }
}

/* ==========================================================================
   Sizes: large desktop, TV (remote), touch, phone
   ========================================================================== */

@media (min-width: 1600px) {
  .player {
    --pl-pad-x: 56px; --pl-pad-y: 36px;
    --pl-btn: 56px; --pl-btn-main: 68px; --pl-icon: 28px; --pl-icon-main: 34px;
    --pl-title: 40px; --pl-text: 16px; --pl-small: 13px;
    --pl-rail: 5px; --pl-knob: 16px; --pl-hit: 32px; --pl-reel: 48px; --pl-frame-w: 240px; --pl-lift: 156px;
  }
}

/* 10-foot: set data-input="remote" on <html> (or on .player) when a D-pad is the input */
[data-input='remote'] .player,
.player[data-input='remote'] {
  --pl-pad-x: 5vw; --pl-pad-y: 5vh;
  --pl-btn: 64px; --pl-btn-main: 80px; --pl-icon: 32px; --pl-icon-main: 40px;
  --pl-title: 48px; --pl-text: 20px; --pl-small: 16px;
  --pl-rail: 6px; --pl-knob: 22px; --pl-hit: 40px; --pl-reel: 56px; --pl-frame-w: 288px; --pl-lift: 210px;
  --pl-ring: 0 0 0 3px rgb(0 0 0 / .85), 0 0 0 7px var(--pl-accent);
}
/* Focus must read from the sofa: the focused button becomes a filled ivory chip */
[data-input='remote'] .player .player-btn:focus-visible,
.player[data-input='remote'] .player-btn:focus-visible { transform: scale(1.12); color: #0b0b0b; }
[data-input='remote'] .player .player-btn:focus-visible::before,
.player[data-input='remote'] .player-btn:focus-visible::before { background: var(--pl-fg); box-shadow: none; }
[data-input='remote'] .player .player-option:focus-visible,
.player[data-input='remote'] .player-option:focus-visible { transform: scale(1.02); }
[data-input='remote'] .player .player-panel,
.player[data-input='remote'] .player-panel {
  -webkit-backdrop-filter: none; backdrop-filter: none; background: rgb(var(--pl-shade-rgb) / .95);
}
/* System volume and always full-screen on TV */
[data-input='remote'] .player :is(.player-btn--mute, .player-volume, .player-btn--fullscreen),
.player[data-input='remote'] :is(.player-btn--mute, .player-volume, .player-btn--fullscreen) { display: none; }

/* Touch */
@media (pointer: coarse) {
  .player { --pl-hit: 44px; }
  .player-center { display: flex; }
  .player-knob { transform: scale(1); }
  .player-volume, .player-btn--mute { display: none; }
}

/* Phone */
@media (max-width: 640px) {
  .player {
    --pl-pad-x: 16px; --pl-pad-y: 12px;
    --pl-btn-main: 56px; --pl-title: 22px; --pl-text: 13px; --pl-small: 11px;
    --pl-frame-w: 160px; --pl-lift: 150px; --pl-cover-h: min(52vh, 110vw);
  }
  .player-top { gap: 12px; }
  .player-titlecard { max-width: none; }
  .player-meta .player-badge { display: none; }
  /* Pills become round icon buttons; their text stays readable by screen readers */
  .player-btn--pill { width: var(--pl-btn); padding: 0; border-radius: 50%; }
  .player-btn--pill > span {
    position: absolute; width: 1px; height: 1px; overflow: hidden;
    clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
  }
  .player-timeline { gap: 10px; }
  .player-dock { flex-wrap: wrap; row-gap: 2px; }
  .player-endtime { display: none; }
  .player-volume, .player-btn--mute { display: none; }
  .player-panel {
    top: auto; left: 0; width: auto; max-height: 72%;
    padding: 20px 16px calc(16px + env(safe-area-inset-bottom));
    border-radius: 14px 14px 0 0; transform: translate3d(0, 32px, 0);
  }
  .player-panel-cols { grid-template-columns: 1fr; gap: 20px; }
}

/* Landscape phone: keep the picture */
@media (max-height: 480px) and (orientation: landscape) {
  .player { --pl-pad-y: 10px; --pl-title: 20px; --pl-lift: 104px; }
  .player-meta { display: none; }
}

/* ==========================================================================
   Reduced motion: nothing fades, slides, flies or spins.
   The script also starts in data-phase="play" and removes the player
   at once on exit.
   ========================================================================== */

@media (prefers-reduced-motion: reduce) {
  .player, .player *, .player *::before, .player *::after {
    animation: none !important; transition: none !important;
  }
  .player-lamp, .player-launch-cover { display: none; }
  .player[data-chrome='hidden'] :is(.player-top, .player-bottom) { transform: none; }
  .player-ripple::before { transform: none; }
  .player-chevrons svg { opacity: .8; }
  .player-leak { opacity: .2; }
}
```

---

## 6. Script hooks for the motion (reference)

Short and framework-free, to show how the CSS is meant to be driven. The behaviour itself (auto-hide timer, inputs) follows `player-ux.md`.

```js
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAUNCH_MS = 700;
const EXIT_SAFETY_MS = 650;

/** Starts the launch from the film page. `sourceThumb` is `.film-cover .thumb`, or null. */
function launch(player, sourceThumb) {
  const cover = player.querySelector('.player-launch-cover');
  if (reduce) { player.dataset.phase = 'play'; return; }
  if (sourceThumb && cover) {
    cover.replaceChildren(sourceThumb.cloneNode(true));
    const from = sourceThumb.getBoundingClientRect();
    const toH = cover.offsetHeight; // final size, laid out once
    const flat = getComputedStyle(sourceThumb).transform === 'none'; // phones: no tilt
    cover.style.setProperty('--from-x', `${from.left + from.width / 2 - innerWidth / 2}px`);
    cover.style.setProperty('--from-y', `${from.top + from.height / 2 - innerHeight / 2}px`);
    cover.style.setProperty('--from-s', String(from.height / toH));
    cover.style.setProperty('--from-ry', flat ? '0deg' : '-10deg');
    cover.style.setProperty('--from-rz', flat ? '0deg' : '-2deg');
    player.dataset.launch = 'cover';
  } else {
    player.dataset.launch = 'plain';
  }
  player.dataset.phase = 'launch';
  const finish = () => { if (player.dataset.phase === 'launch') player.dataset.phase = 'play'; };
  const timer = setTimeout(finish, LAUNCH_MS);
  const skip = (e) => { e.preventDefault(); e.stopPropagation(); clearTimeout(timer); finish(); };
  ['pointerdown', 'keydown'].forEach((type) => player.addEventListener(type, skip, { capture: true, once: true }));
  // Remove the unused listener when the launch ends naturally
  setTimeout(() => ['pointerdown', 'keydown'].forEach((type) => player.removeEventListener(type, skip, { capture: true })), LAUNCH_MS);
}

/** Leaves the player with the "Lumières" transition. */
function exit(player, remove) {
  if (reduce) { remove(); return; }
  player.dataset.phase = 'exit';
  const safety = setTimeout(remove, EXIT_SAFETY_MS);
  player.addEventListener('animationend', function onEnd(e) {
    if (e.animationName !== 'player-veil-out') return;
    clearTimeout(safety);
    player.removeEventListener('animationend', onEnd);
    remove();
  });
}
```

Progress: write `--played` on `.player` from a `requestAnimationFrame` loop while `data-state="playing"` (not from `timeupdate`, which fires about 4 times a second and makes the bar step). Because the bar is drawn with `scaleX`, this costs a composite per frame, not a layout.

---

## 7. Do and don't

- **Do** keep every animated property to `transform` and `opacity`. On Google TV, a single animated `filter`, `clip-path` or gradient position drops frames on the video layer.
- **Do** keep `backdrop-filter` to the track panel on desktop, and only there.
- **Don't** put grain, vignettes or colour washes over the playing picture. The room has texture; the film doesn't get any.
- **Don't** dim the picture on pause.
- **Don't** add a logo, a "now playing" toast or a rating to the title card.
- **Don't** animate the play / pause swap with a morph: a 160 ms scale-in is enough and never stutters.
