# Architecture decisions

A short log of the decisions that shape Kino. Newest last. A decision that no longer holds stays here, marked with
what replaced it, so the reasoning is not lost.

## 001: Stay close to Jellyfin on the server, build a new web client (2026-12-03)

**Status:** the server part is replaced by 006; the web client part still holds.

**Decision:** Kino-Server is a fork of `jellyfin/jellyfin` that stays as close to upstream as possible. Kino-specific server features are added in isolated places (plugins, new endpoints) rather than by rewriting existing code. The web client is written from scratch.

**Why:** a fork that drifts away from upstream loses security fixes, codec updates and FFmpeg improvements. The user experience is where Kino differs, so that is where the effort goes. Keeping the API compatible means every existing Jellyfin app works with Kino from day one.

## 002: Docker first (2026-12-03)

**Decision:** the reference installation is Docker Compose. It was planned primarily for a NAS; in practice the
reference machine is a Windows PC with Docker Desktop and an NVIDIA graphics card, and the same files work on a NAS
or a Linux machine (see 006 and [TECHNICAL.md](TECHNICAL.md) section 2).

## 003: Platform priorities (2026-12-03)

**Decision:** web browser first, then Android / Google TV. Other platforms rely on existing Jellyfin apps until Kino provides its own.

## 004: Languages (2026-12-03)

**Decision:** code, commits, issues and technical documentation are in English, to welcome contributors worldwide. The interface is multilingual, with French and English from the start.

**Update (2026-12-14):** the interface is French only so far (written for its first household, in « tu »). Making it
translatable, with English first, is on the [roadmap](ROADMAP.md).

**Update (2026-12-14, later):** the interface is translatable (`prototype/i18n.js`): the French sentence written in the
code is the key, English lives in `prototype/i18n/en-*.js`, French shows when a sentence has no translation yet, and a
test fails if a marked sentence has no English. Everything but Administration is in English.

## 005: License (2026-12-03)

**Decision:** GPL-2.0, inherited from Jellyfin.

## 006: Run upstream Jellyfin, add Kino's features beside it (2026-12-04)

**Decision:** the stack runs the official `jellyfin/jellyfin` image, pinned by Kino (`KINO_SERVER_VERSION`), never
modified. What the server does not do is done by small Kino services next to it (`services/`: keys, ratings,
requests, backups, cleanup, updates, invitations), which talk to the server through its public API with its own
users and sessions. The Kino-Server fork (`Oxbaxer/Kino-Server`) is kept but unused; it would come back only for a
change that cannot be made outside the server.

**Why:** every feature so far fitted outside the server, so a fork would only add work (merging each Jellyfin
release, building images) and delay security fixes. Updating the server stays a version number to change, and
every Jellyfin app keeps working.

## 007: No framework, no build step, no dependencies (2026-12-04)

**Decision:** the web client is plain HTML, CSS and JavaScript, loaded as is by the browser; the services use only
Node's standard library.

**Why:** anyone can read and change it, a `git pull` and a page reload update the client, and there is no package to
keep up to date or audit.

## 008: Settings for everyone without a new database (2026-12-06)

**Decision:** the owner's switches are stored in the server's branding CSS (a `/* kino-features:{…} */` comment);
each person's data (journal, wishes) in the server's display preferences; each service keeps its own small JSON
files in a Docker volume.

**Why:** the server's own backups already hold the switches and each person's data, and there is no database to
install, migrate or repair.
