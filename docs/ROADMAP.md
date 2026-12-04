# Roadmap

Phases are ordered by priority. Each phase must leave Kino usable.

## Phase 0: Foundations

- [x] Main repository and license
- [x] Kino-Server repository (fork of jellyfin/jellyfin)
- [x] One-command Docker setup running the server (upstream Jellyfin for now, see `docker/`)
- [ ] Kino Docker image (server + Kino web client), installable on a NAS with one command
- [ ] Continuous integration (build and tests on every change)

## Phase 1: Kino Web, first usable version

- [x] Clickable UI prototype (baseline, see `prototype/`)
- [ ] Visual identity and design system (themes still to be made more distinctive)
- [ ] Sign-in and profile selection
- [ ] Home screen, library browsing
- [ ] Film page
- [ ] Web player
- [ ] French and English, translatable from day one

## Phase 2: Cinephile interface

- [ ] People pages: directors, actors, crew, filmographies (owned and missing films)
- [ ] Sagas and collections
- [ ] Advanced search and filters (decade, country, director, format…)

## Phase 3: Sharing

- [ ] Profiles and parental controls
- [ ] Simple invitations for family and friends
- [ ] Easy and secure remote access (HTTPS)

## Phase 4: Android / Google TV

- [ ] Dedicated Kino app for phones and TV

## Later

- Editions and versions of the same film (4K / 1080p, Director's Cut, extended…)
- ISO / BDMV playback, Dolby Vision, lossless audio passthrough
- LG webOS and Samsung Tizen TVs, Apple platforms
