# Architecture decisions

A short log of the decisions that shape Kino. Newest last.

## 001: Stay close to Jellyfin on the server, build a new web client (2026-12-03)

**Decision:** Kino-Server is a fork of `jellyfin/jellyfin` that stays as close to upstream as possible. Kino-specific server features are added in isolated places (plugins, new endpoints) rather than by rewriting existing code. The web client is written from scratch.

**Why:** a fork that drifts away from upstream loses security fixes, codec updates and FFmpeg improvements. The user experience is where Kino differs, so that is where the effort goes. Keeping the API compatible means every existing Jellyfin app works with Kino from day one.

## 002: NAS and Docker first (2026-12-03)

**Decision:** the reference installation is a Docker container, primarily on a NAS.

## 003: Platform priorities (2026-12-03)

**Decision:** web browser first, then Android / Google TV. Other platforms rely on existing Jellyfin apps until Kino provides its own.

## 004: Languages (2026-12-03)

**Decision:** code, commits, issues and technical documentation are in English, to welcome contributors worldwide. The interface is multilingual, with French and English from the start.

## 005: License (2026-12-03)

**Decision:** GPL-2.0, inherited from Jellyfin.
