# UX benchmark: movix.cash (December 2026)

A read-only look at a popular French streaming front-end, to find interface ideas for Kino.
Only the interface was studied: its remote streaming sources, ads and VIP features are out of scope and
nothing here is to be copied (no branding, assets or wording). Kino takes ideas, adapted to a personal
media server.

## What the site offers

- **Navigation**: top bar with Films / Séries / Anime / Rechercher / Explorer, a search field always visible,
  a notifications bell, sign-in. "Explorer" opens a mega-menu grouped by intent, each entry with a one-line
  description: Découvrir (sagas, top 10, 4K, suggestions, roulette, film-relations map), Communauté
  (watch party, shared lists, title requests), En direct & à venir (live TV, release calendar), apps, help.
- **Home**: hero carousel (type, year, rating badges, synopsis, "Plus d'infos", pause/prev/next),
  seasonal section with a countdown and mood chips (family, comedy, romance), numbered "trending today"
  ranking, providers row, "Ajouter à ma liste" on cards.
- **Catalogue page**: hero, "browse by genre" chips, numbered trending ranking, then shelves.
- **Title page** (one long page, large backdrop on top; the old tabbed page is still an option):
  badges (type, year, age rating, rating, status), runtime · genres · director, main actions
  (Regarder, Bande-annonce), personal actions (À voir, Favoris, Vu, Ajouter à une liste, Partager),
  tagline, synopsis, a facts block (direction, writing, runtime, release date, rating with vote count),
  cast with roles, videos and images, "details" (budget, box office, profit, studio), comments.
- **Roulette**: filters (kind, genre, minimum rating, language, year range, platform), 1/3/5/10 draws,
  a wheel with optional sounds.
- **Film-relations map**: pick a film, series or person; a graph shows what is linked to it, and why.
- **Settings**: left-hand sections (Apparence, Sous-titres, Performance, Langue, …) plus a search field
  across all settings. Notable options:
  - hero transition style; poster-driven ambient colours (auto / fixed / none) with a live preview and
    an "improve text readability" toggle;
  - keep scroll position between pages and on "back";
  - choose between the new and old title page; square corners; background effects; accent colour;
  - screensaver after inactivity; seasonal decorations; interface sounds; hide comments;
  - **subtitles**: live preview over a frame, ready-made styles, size, colour, font (including
    Atkinson Hyperlegible, Lexend, OpenDyslexic for readers who mix up letters), weight, background
    strength, outline, vertical position (drag the text in the preview);
  - **performance**: "light mode" with Auto (detects a TV, ≤ 2 cores, ≤ 2 GB memory or the system
    "reduce motion"), image quality (auto / data saver / high), and one switch per effect family
    (background animations, loading animations, auto-rotating carousels, blur, transitions);
  - **language**: French / English interface.

## What works for users

1. Every option says what it does in one plain sentence, often with a live preview.
2. "Auto" is the default almost everywhere, and the user can still override it.
3. Discovery by intent (surprise me / I have 90 minutes / with the family) instead of by database field.
4. Personal actions are one click from the title page (seen, favourite, to watch, add to a list).
5. TV and weak devices are handled explicitly (light mode, hide the hero).

## What to avoid

- The settings page is very long and sometimes technical (episode-list providers, hosters, regex):
  against Kino's golden rule. Kino keeps few settings, each with a sensible default.
- Gimmicks that cost performance (falling snow, cursor halos, several smooth-scroll inertia levels).
- Public comments and anything tied to ads or remote sources.

## Proposed directions for Kino

Ordered by value for the effort. "Server" notes what the Jellyfin API already provides.

### Quick wins

| # | Idea | Why for Kino | Server |
|---|---|---|---|
| 1 | **Subtitle appearance** in Réglages: size, colour, background, outline, position, readable fonts (Atkinson Hyperlegible, OpenDyslexic), live preview on a still | Accessibility, VO viewers, TV distance | client only (cues styled in the player) |
| 2 | **Light mode "Auto"** for TV and weak devices: no blur, no auto carousels, short transitions; honours "reduce motion" | Google TV is a priority | client only |
| 3 | **Personal actions on the film page**: Vu / Pas vu, Favori, À voir | One click instead of the dashboard | `/UserPlayedItems`, `/UserFavoriteItems` |
| 4 | **Technical badges** on hero and film page: 4K, HDR10 / Dolby Vision, Atmos / DTS:X, audio languages | A Blu-ray / UHD collection: this is what a cinephile checks first | `MediaStreams`, already fetched |
| 5 | **Scroll position kept on "back"** to a shelf or the library | Avoids losing one's place in a big library | client only |
| 6 | **Genre chips** on the library page and a numbered "most watched at home" row | Faster browsing | `/Items?SortBy=PlayCount` |

### Next features

| # | Idea | Why for Kino | Server |
|---|---|---|---|
| 7 | **"Ce soir…" roulette** on the user's own library: filters "not seen yet", genre, max runtime, decade, format (4K), 1 or 3 draws | Answers "what do we watch tonight?" in one gesture | `/Items` filters + random sort |
| 8 | **Sagas** page from collections (box sets), with watch order and progress ("3 / 8 vus") | Natural for a physical collection | `BoxSet` items |
| 9 | **Mood shelves** generated from local data: "Moins de 1 h 30", "En famille" (age rating), "Jamais vus", "Ajoutés cette semaine", a seasonal shelf in December | A fresh home page with no curation work | `/Items` filters |
| 10 | **Facts block** on the film page: direction, writing, music, cinematography, studio, original title, release date; cast with roles, each person clickable | Cinephile depth, extends the director pages | `People`, `Studios` |
| 11 | **Searchable settings** with a left-hand section list (user settings, then the admin pages) | Settings grow with each feature | client only |
| 12 | **Household wish list "À acheter"**: titles not owned yet, to buy on Blu-ray | Matches a collector's use | a playlist now, Kino-Server later |

### Bigger projects

| # | Idea | Why for Kino | Server |
|---|---|---|---|
| 13 | **Film-relations map**: a film, director or actor at the centre, links through shared crew, cast and collections, each link labelled | A distinctive cinephile feature built on the user's own library | `People` per item (cached client-side) |
| 14 | **Watch together** between two devices or two homes, with synced play/pause | Movie nights at a distance | SyncPlay API exists upstream |
| 15 | **Cinema screensaver** on TV after inactivity: backdrops with title and director | Makes the TV feel like a cinema foyer | `Backdrop` images |
| 16 | **English interface** | Open-source audience | client only |
| 17 | **Shared lists** between profiles | Social use within the household | playlists with shared access |
