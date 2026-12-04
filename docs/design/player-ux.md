# Player UX specification (v1)

Status: proposal · Scope: Kino web client (mouse, touch, keyboard) and Android / Google TV (touch, remote: arrows, OK, back).
Golden rule: always usable and intuitive for the greatest number. One behaviour per situation, identical on every device where possible.

## 1. Principles

1. **The film first.** Nothing is drawn over the image unless the viewer asked for it or it is needed to keep the film playing.
2. **One mental model for arrows.** Controls hidden: arrows act on the film. Controls visible: arrows move focus. That rule is shared by the TV remote and the keyboard.
3. **Back always means "leave".** Back, Escape and the remote back button close the open panel if there is one, otherwise they leave the player. They never do anything else.
4. **No surprises.** No autoplay, no countdowns, no pop-ups during the film.

## 2. Entry and exit

**Entry.** The film page is the only way in. The resume choice is made there, not in a modal inside the player (the prototype already has these two buttons):

| Saved position? | Primary button | Secondary button |
|---|---|---|
| No | `▶ Lecture` | none |
| Yes | `▶ Reprendre à 1 h 12` | `Depuis le début` |

The position comes from the server. Below 2 minutes it is ignored. Above the "watched" threshold the film counts as seen, so only `Lecture` is shown. Pressing the button opens the player full-window, and full-screen where the platform allows it (always on Android and TV; on the web, a mouse click or a tap also requests browser full-screen).

**Exit.** Back / Escape / remote back, or the `Retour` button at the top left:
- The position is saved immediately. No confirmation is asked.
- Browser full-screen is left.
- The film page is shown again with focus on its primary button, which now reads `Reprendre à 1 h 34`.
- Screen-reader announcement: "Position enregistrée à 1 heure 34."

## 3. Layout

```
┌──────────────────────────────────────────────────────────────┐
│ ‹ Retour      Le Phare · 1962 · Ana Arakawa                  │  top bar (gradient scrim)
│                                                              │
│                          ( ▶ )                               │  centre button, touch only, 72 px
│                                                              │
│ 1:12:05 ━━━━━━━━━━━━━━━●─────────────────────  −38:20       │  seek bar
│ ⟲10   ▶❚❚   10⟳   🔊━━        Fin à 22 h 47    [Audio et sous-titres] [⛶] │
└──────────────────────────────────────────────────────────────┘
```

| Control | Behaviour |
|---|---|
| Play / pause | The largest button in the bar. The icon shows the action, the label is "Lecture" or "Pause". |
| Seek bar | Elapsed time on the left (`1:12:05`), remaining time on the right (`−38:20`). Hover (mouse) or drag (touch) shows the target time above the cursor. A thin marker shows the saved resume point. |
| −10 s / +10 s | Fixed 10-second jumps. Repeated presses add up and the total is shown briefly ("+30 s"). |
| Volume | Web only: a mute button plus a slider. On Android and TV the system volume is used. |
| Audio et sous-titres | A single button that opens the track panel (§5). |
| Plein écran | Web only. Android and TV are always full-screen. |
| "Fin à 22 h 47" | When the film will end at the current position, in muted text. Hidden in compact layouts. |

**Sizes.** Every touch target is at least 48 × 48 px. The centre play button is 72 px. On a phone the bar wraps into two rows and the volume control is hidden.

**Auto-hide.**
- Controls hide **3 s** after the last input while the film is playing. They fade out over 200 ms; with reduced motion they disappear instantly.
- They never hide while the film is paused, while the track panel is open, during loading or buffering, or while the mouse pointer is over the bar.
- The mouse cursor hides together with the controls.
- **What wakes them:** a mouse move, a tap, any key or remote button. The waking press is not also passed to the film, except for the actions in §4 marked "acts and shows".

**Opening card.** At start, the top bar shows the title, year and director in the display font for **4 s**, then hides with the rest of the controls. Nothing else appears: no logo, no rating, no "you are watching".

## 4. Input mapping

### Controls hidden (film playing)

| Action | Mouse | Touch | Keyboard | TV remote |
|---|---|---|---|---|
| Show controls | Move the mouse | Tap anywhere | Any key not listed below | Up or Down |
| Play / pause (acts and shows) | Click on the image | Centre button (after a tap) | Space or K | OK |
| −10 s / +10 s (acts and shows the bar only) | — | Double-tap the left or right third of the screen | ← / → | ← / → |
| Leave | `Retour` button | `Retour` button | Escape or Backspace | Back |

### Controls visible

| Action | Mouse | Touch | Keyboard | TV remote |
|---|---|---|---|---|
| Move focus | — | — | Tab / Shift+Tab, arrows | Arrows |
| Activate | Click | Tap | Enter or Space | OK |
| Seek | Click or drag the bar | Drag the bar | ← / → with the bar focused (±10 s); Home / End | ← / → with the bar focused (±10 s); hold for ×3 speed |
| Play / pause | Button | Button | K anywhere; Space on the button | OK on the button |
| Volume | Slider, mouse wheel over the bar | — | ↑ / ↓ with the slider focused; M to mute | System volume |
| Full-screen | Button, double-click the image | — | F | — |
| Track panel | Button | Button | A (opens it) | OK on the button |
| Hide controls | Leave the mouse still for 3 s | Tap the image | Wait 3 s | Wait 3 s |
| Leave | `Retour` | `Retour` | Escape or Backspace | Back |

**Conflict rules**
- The arrow keys never seek and move focus at the same time. When the controls are visible, ← / → seek only while the seek bar has focus. That is the native behaviour of a slider, so screen readers already expect it.
- When the controls appear because of an arrow or OK press, focus goes to **play / pause**. Up from the button row moves focus to the seek bar; Up again moves it to `Retour`.
- Letter shortcuts (K, F, M, A) are not used while a text field has focus. There are none in v1.
- With the track panel open, every key belongs to the panel. Back closes the panel and returns focus to the `Audio et sous-titres` button.

## 5. Audio and subtitle panel

A side panel opens on the right and takes 40 % of the width; on a phone it is a bottom sheet. The film keeps playing behind it. It has two sections side by side: **Audio** and **Sous-titres**. On the TV remote, ← / → move between the columns and ↑ / ↓ move within a column.

**Selection.**
- Choosing a track applies it at once. A ✓ marks the current track, and the panel stays open.
- Choices are remembered per film. The preferred language is also remembered per profile, so the next film starts with the same language when it has one.

**Order and grouping.**
1. Original language first, with the suffix `(VO)`.
2. Then the profile's language.
3. Then the other languages in alphabetical order.

A language heading is shown only when that language has two or more tracks.

**Label format:** `Language · Format channels`, followed by a role when there is one.

| Audio examples | Subtitle examples |
|---|---|
| `Japonais (VO) · DTS-HD Master Audio 5.1` | `Aucun` (always first) |
| `Français · Dolby Digital Plus 7.1` | `Français` |
| `Français · Audiodescription · Stéréo` | `Français · Forcés` |
| `Anglais · Commentaire · Stéréo` | `Français · Sourds et malentendants` |

**Forced subtitles.**
- Forced subtitles translate only the foreign passages of a film, such as a sign or a line in another language.
- When `Aucun` is selected and a forced track exists in the audio language, it is shown automatically. A hint under `Aucun` says: *"Les passages en langue étrangère restent sous-titrés."*
- Selecting `Français · Forcés` explicitly does the same thing.

**Costly choices.** Image-based subtitles (PGS / VobSub) on devices that cannot draw them carry the note *"Le serveur devra convertir la vidéo"*. The panel does not block the choice.

## 6. States and microcopy

The UI uses "tu", as the prototype does.

| State | What is shown | Text |
|---|---|---|
| Opening | Film colour + title card + spinner | `Chargement…` |
| Opening > 10 s | Same | `Le serveur prend plus de temps que prévu…` |
| Buffering < 2 s | Nothing (avoids flashing) | — |
| Buffering ≥ 2 s | Spinner in the centre, controls visible | `Chargement de la suite…` |
| Transcoding, opening | Spinner | `Le serveur prépare la vidéo pour cet appareil…` |
| Transcoding, playing | Muted label next to the end time, shown only when the controls are visible | `Converti par le serveur`; tooltip / focus description: `Ce format n'est pas lu directement par cet appareil : le serveur le convertit en temps réel.` |
| Network lost | The film pauses; 3 silent retries over about 15 s, then a dialog | **Connexion au serveur perdue.** `Ta position est enregistrée à 1:12:05.` Buttons: `Réessayer` (focused), `Retour à la fiche` |
| Format unsupported | Dialog | **Ce film ne peut pas être lu sur cet appareil.** `Le serveur n'a pas pu convertir ce fichier (HEVC 10 bits · TrueHD).` Button: `Retour à la fiche` |
| Server stopped | Dialog | **Le serveur Kino ne répond plus.** `Vérifie que ton NAS est allumé, puis réessaie.` Buttons: `Réessayer`, `Retour à la fiche` |
| Paused | Controls stay visible, title and year in the top bar | — |

The technical detail in the "format unsupported" message is useful to a cinephile and costs nothing.

**End of film.**
- **Credits play in full.** No shrinking, no "next" overlay, no countdown.
- **Marking as watched:** the server marks the film as seen once the viewer passes its "watched" threshold (Jellyfin default: 90 %). Leaving during the credits therefore still counts as seen, and the film leaves the "Reprendre" row.
- **When the video ends**, an end card replaces the image:
  - Title, year, director.
  - A ✓ followed by `Vu`.
  - Buttons: `Retour à la fiche` (focused) and `Revoir depuis le début`.
  - Back also returns to the film page.
- **For a series episode**, the card adds an `Épisode suivant · S2 É5` button. It is never started automatically.

## 7. Accessibility

- **Structure.**
  - The player is `role="dialog"` with `aria-modal="true"` and `aria-label="Lecteur : Le Phare"`. Focus is trapped inside it.
  - The controls are real `<button>` elements, each with a French `aria-label` (`Reculer de 10 secondes`, `Avancer de 10 secondes`, `Pause`, `Plein écran`).
  - The `Audio et sous-titres` button's label includes the current choice: `Audio et sous-titres : Japonais, sous-titres Français`.
- **Seek bar.** A native `input type="range"` with `aria-label="Position dans le film"` and `aria-valuetext="1 heure 12 minutes sur 1 heure 50"`.
- **Track panel.** `role="dialog"` with `aria-label="Audio et sous-titres"`. Each column is a `radiogroup` with a visible heading.
- **Focus order.** `Retour` → seek bar → −10 s → play / pause → +10 s → mute → volume → `Audio et sous-titres` → full-screen. Focus is visible on every device: a 3 px ring in the theme accent with a 2 px dark outline, so it shows on any image.
- **Announcements.**
  - One `aria-live="polite"` region announces "Lecture", "Pause", "Reculé de 10 secondes", track changes and "Chargement de la suite".
  - Errors use `role="alertdialog"`, so they are announced at once.
  - The current time is never announced continuously.
- **Keeping controls on screen.** For screen-reader users and keyboard users who have pressed Tab, the controls do not auto-hide while focus is inside them.
- **Reduced motion.** With `prefers-reduced-motion`, nothing fades or slides: the controls, the panel and the title card appear and disappear instantly, and the seek bar does not animate.
- **Contrast.**
  - The player always uses a dark palette, whatever the app theme (a light "paper" theme around a film would be wrong).
  - Text is drawn over a black gradient scrim (0 → 75 %) and must meet 4.5:1 against the scrim.
  - The theme accent is used for the progress bar and the focus ring only when it meets 3:1 on the scrim. Otherwise the player falls back to the theme's `--fg` colour (this applies to the light theme's blue).
- **Subtitles.** Rendered at least 4 % of the screen height, white with a dark outline.

## 8. Out of scope for v1

- Automatic skip of intros and credits, and automatic next-episode countdowns.
- Chapters and chapter menus.
- Thumbnail previews on the seek bar (trickplay).
- Playback speed, audio delay and subtitle delay.
- Subtitle styling (font, size, colour) beyond the default.
- Manual quality or bitrate selection (the server decides).
- Picture-in-picture, Chromecast / casting, background audio.
- Watching together (SyncPlay).
- Downloading subtitles (OpenSubtitles) from the player.
- Swipe gestures for brightness, volume or seeking.
- Starting playback from anywhere other than the film page.
