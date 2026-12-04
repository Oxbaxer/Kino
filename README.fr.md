# Kino

**Le serveur multimédia des cinéphiles.** Kino est un fork open source de [Jellyfin](https://jellyfin.org), construit autour d'une idée : votre collection de films mérite un écrin beau, simple et qui vous appartient entièrement.

🇬🇧 [Read in English](README.md)

> **État :** début du développement. Vous pouvez déjà l'essayer : suivez le guide pas à pas **[Installer Kino](INSTALLATION.md)**, écrit pour les non-informaticiens.

## Règle d'or

Kino doit toujours rester **utilisable et intuitif pour le plus grand nombre** : aucune fonctionnalité n'est intégrée si elle complique l'expérience d'un utilisateur non technicien.

## Ce que Kino veut être

- **Une interface de cinéphile** : fiches de films riches, réalisateurs et filmographies, sagas, collections, et une bibliothèque qu'on a plaisir à parcourir.
- **Un partage facile** : profils, contrôle parental, invitations simples et accès à distance sécurisé pour la famille et les amis.
- **Une installation clé en main** : une seule commande Docker sur un NAS ou n'importe quel serveur.
- **Partout** : d'abord le navigateur, puis Android / Google TV, puis d'autres plateformes.
- **Compatible** : Kino conserve l'API de Jellyfin, les applications Jellyfin existantes fonctionnent donc avec un serveur Kino.

## Dépôts

| Dépôt | Contenu |
|---|---|
| [Kino](https://github.com/Oxbaxer/Kino) (celui-ci) | Client web Kino, packaging Docker, documentation |
| [Kino-Server](https://github.com/Oxbaxer/Kino-Server) | Serveur, fork de [jellyfin/jellyfin](https://github.com/jellyfin/jellyfin) gardé proche de l'original |

## Documentation

- [Installer Kino, pas à pas](INSTALLATION.md)
- [Feuille de route](docs/ROADMAP.md) (en anglais)
- [Décisions d'architecture](docs/DECISIONS.md) (en anglais)
- [Prototype d'interface](prototype/README.md) (en anglais)
- [Installer Kino avec Docker](docker/README.md) (en anglais)

## Licence

Kino est distribué sous [licence GNU GPL v2.0](LICENSE), comme Jellyfin dont il est issu. Kino n'est pas affilié au projet Jellyfin.
