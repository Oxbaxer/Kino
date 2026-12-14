<p align="center"><img src="prototype/brand/kino-logo.png" alt="Kino" width="360"></p>

# Kino

**The media server for film lovers.** Kino is an open-source fork of [Jellyfin](https://jellyfin.org), built around one idea: your film collection deserves a home that is beautiful, simple and entirely yours.

🇫🇷 [Version française et guide d'installation pas à pas](README.md)

> **Status:** early development. It works, but things may still change.

## Golden rule

Kino must always be **usable and intuitive for as many people as possible**: no feature ships if it makes the experience harder for a non-technical user.

## What Kino aims to be

- **A cinephile interface**: rich film pages, directors and filmographies, sagas, curated collections, and a library you actually enjoy browsing.
- **Easy sharing**: profiles, parental controls, simple invitations and secure remote access for family and friends.
- **Turnkey installation**: one Docker command on a NAS or any server.
- **In English or French**: the interface follows the device's language, or the one chosen in Settings › Appearance › “Langue · Language” (Administration is still French only).
- **Everywhere**: web browser first, then Android / Google TV, then more platforms.
- **Compatible**: Kino keeps Jellyfin's API, so existing Jellyfin apps keep working with a Kino server.

## Repositories

| Repository | Content |
|---|---|
| [Kino](https://github.com/Oxbaxer/Kino) (this one) | Kino web client, Docker packaging, documentation |
| [Kino-Server](https://github.com/Oxbaxer/Kino-Server) | A fork of [jellyfin/jellyfin](https://github.com/jellyfin/jellyfin), unused for now: Kino runs the official Jellyfin server ([why](docs/DECISIONS.md)) |

## Documentation

- [Step-by-step installation for non-technical users (French)](README.md)
- [Technical guide: architecture, services, security, updates](docs/TECHNICAL.md)
- [Feature summary (French)](docs/FONCTIONNALITES.md)
- [Roadmap](docs/ROADMAP.md)
- [Architecture decisions](docs/DECISIONS.md)
- [UI prototype](prototype/README.md)
- [Run Kino with Docker](docker/README.md)

## License

Kino is licensed under the [GNU General Public License v2.0](LICENSE), like Jellyfin, on which it is based. Kino is not affiliated with the Jellyfin project.
