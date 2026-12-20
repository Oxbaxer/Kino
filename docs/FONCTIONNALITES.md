# Kino en un coup d'œil

Tout ce que fait Kino, en bref. Pour l'installer, suivez le [guide pas à pas](../README.md) ; pour le détail technique,
voyez le [guide technique](TECHNICAL.md) (en anglais).

Kino est un cinéma à la maison : vos films et vos séries, rangés comme une belle collection, regardés sur
l'ordinateur, le téléphone, la tablette ou la télé, chez vous comme ailleurs. Il repose sur Jellyfin : toutes les
applications Jellyfin continuent de fonctionner avec votre serveur.

## Pour tous ceux qui regardent

### Parcourir la collection

- **L'étagère** : les films rangés comme des Blu-ray sur une étagère en relief, avec leurs tranches et leurs
  jaquettes ; un geste, une flèche ou la télécommande suffit pour passer d'un film à l'autre.
- **Une vraie fiche de cinéphile** pour chaque film : résumé, réalisateur, distribution, durée, notes IMDb et Rotten
  Tomatoes, format de l'image et du son (4K, HDR, Dolby Vision, Atmos…), films de la même saga.
- **Plusieurs versions d'un même film** (4K et 1080p, version longue, version du réalisateur…) : un seul film dans la
  collection, et sur sa fiche le choix de la version à lire, avec son image, son son et sa taille. Le choix est retenu
  sur chaque appareil (navigateur, application Android et TV, Cast, films emportés).
- **Les séries** saison par saison, avec l'épisode à reprendre en évidence.
- **Les personnes** : la fiche d'un acteur ou d'un réalisateur montre ce que vous avez de lui dans votre collection.
- **La recherche** dans toute la collection, et au-delà pour demander un film qu'on n'a pas encore.
- **Les Sagas** : les films d'une même série réunis dans l'ordre.
- **La Carte des liens** : un dessin qui relie les films par leurs acteurs et leurs réalisateurs, pour découvrir de
  proche en proche (avec sa version en liste).
- **La bibliothèque filtrable et triable** : parcourez par catégorie, décennie, genre ou format, avec des filtres
  rapides (**Non vus**, **Moins d'1 h 45**, **HDR**) et un tri par **Année**, **Ajouts récents**, **Durée** ou
  **Titre**.
- **Ce soir** : un film proposé selon l'humeur et le temps qu'on a, quand on ne sait pas quoi regarder.

### Regarder

- **Un lecteur pensé pour le cinéma** : reprise là où vous vous étiez arrêté, navigation par **chapitres**, choix de
  la langue et des sous-titres avec **style, taille, police, fond, position (En bas / Plus haut / Très haut) et
  décalage (±0,5 s) réglables en direct**, épisode précédent et suivant pour les séries avec décompte en fin
  d'épisode, et raccourcis clavier (`C` sous-titres, `G`/`H` décalage, `N`/`P` épisode suivant/précédent).
- **La meilleure image possible** : 4K et HDR quand l'appareil sait les lire, conversion automatique quand il ne sait
  pas ; le menu Qualité dit ce que donne « Auto » (par exemple « Auto · 4K ») et permet de réduire la qualité sur une
  connexion faible.
- **Séance commune** : regarder le même film en même temps que des proches, chacun chez soi, la pause et l'avance
  partagées.
- **Diffuser sur la télé (Cast+ et Cast classique)** : envoyez le film en **Cast+** directement vers l'application
  Kino TV en qualité originale (4K, HDR, MKV) avec télécommande depuis le téléphone, ou en **Cast classique** vers
  n'importe quel Chromecast du réseau Wi-Fi.
- **Télécharger pour plus tard** : garder un film sur le téléphone ou l'ordinateur pour le regarder sans connexion
  (dans le train, en avion). Dans l'application Android, le téléphone télécharge tout seul, même écran éteint, et le
  film se regarde dans le lecteur de l'application.
- **Partout** : à la maison et, si le propriétaire l'a activé, depuis l'extérieur, avec une adresse sécurisée
  (HTTPS).

### Sur Android, Android TV et Google TV

- **Une application dédiée (APK) pour téléphones, tablettes et télés Android / Google TV** : une seule application qui
  s'adapte automatiquement à l'écran (tactile sur téléphone/tablette, télécommande en plein écran sur TV) et intègre
  **ExoPlayer** habillé au style cinéma Kino (lecture fluide 4K, HDR, MKV, audio natif, chapitres, sous-titres
  personnalisés et synchronisation 24p sur TV).
- **Le film dans un coin, le catalogue à côté** : pendant un film, « Réduire » le met dans un coin de Kino et vous
  continuez à parcourir le catalogue, sur le téléphone comme sur l'ordinateur. Toucher l'image le remet en grand ; la
  petite fenêtre a aussi lecture / pause et un bouton pour arrêter. Quand vous quittez Kino pendant la lecture, le film
  passe dans la petite fenêtre du téléphone, au-dessus des autres applications. Sur l'ordinateur, la petite fenêtre
  peut aussi passer au-dessus des autres fenêtres quand le navigateur sait le faire.
- **Le son intact jusqu'à votre télé ou votre ampli** : l'application demande à la télé (ou à l'ampli branché derrière)
  ce qu'elle accepte par le câble HDMI. Dolby Digital, Dolby Digital+ et **Dolby Atmos** lui arrivent tels quels ; avec
  un ampli, le son **sans perte** (TrueHD, DTS-HD) et le **7.1** aussi. Ce qu'elle ne sait pas lire est converti, en
  5.1 quand c'est possible. Rien à régler.
- **Mise à jour en un clic dans l'application** : dès qu'une nouvelle version est publiée sur votre serveur, un bouton
  **Mettre à jour** télécharge et installe la mise à jour directement sans rien désinstaller.
- **Tout se fait à la télécommande sur la télé** : les flèches déplacent le repère, OK ouvre, Retour revient.
- **Le mode léger** pour les petites box et les télés peu puissantes.
- **L'écran de veille** : les affiches de la collection défilent quand personne ne touche à rien.

### Garder la trace

- **Le Journal** : les films que vous avez vus, avec la date et votre note ; il se remplit tout seul quand vous
  finissez un film, et vous suit sur tous vos appareils.
- **Souhaits et demandes** : notez les films et séries que vous aimeriez voir ; s'ils ne sont pas dans la collection,
  demandez-les au propriétaire. Un bandeau « Nouveau » vous prévient quand ils arrivent, avec un bouton **Ouvrir**
  direct dès que le film ou les premiers épisodes sont disponibles. Si le serveur tarde à repérer un titre téléchargé,
  Kino lui demande lui-même d'analyser les médiathèques.
- **Catalogues** (premier onglet de Souhaits, avant « Mes demandes ») : en haut, les plateformes de streaming avec leur logo (Netflix, Prime Video,
  Disney+, Apple TV+, Max, Paramount+, Canal+, Crunchyroll, ADN, Arte, Hulu, Peacock) ; cliquer sur l'une d'elles ouvre
  tout son catalogue de films ou de séries, à trier (populaires, plus récents, plus anciens, mieux notés) et à filtrer par
  genre. Puis les tendances de la semaine et un rayon par genre (films, séries ou animés japonais) ; chaque rangée se fait
  glisser à la souris (clic maintenu, comme sur l'accueil) ou avec les flèches ‹ ›, du doigt ou à la télécommande, et
  continue de se remplir au fil du défilement. Choisissez un titre pour le demander ; ceux déjà dans la collection ou déjà
  demandés sont signalés.

### À votre goût

- **Profil et avatar personnalisé** : choisissez parmi 12 avatars cinéphiles Kino ou importez votre propre photo avec
  recadrage interactif (les métadonnées personnelles de l'image sont effacées automatiquement).
- **En français ou en anglais** : l'interface suit la langue de l'appareil ; on peut la choisir dans Réglages ›
  Apparence › « Langue · Language ». L'application Android suit la langue du téléphone. L'Administration aussi
  est traduite ; les messages venant des programmes (Radarr, Sonarr…) restent dans leur langue.
- **Quatre ambiances** : Palais (salle de cinéma classique), Console, Cabine (la cabine de projection) et
  Programme (le programme papier).
- **Accessible** : utilisable au clavier et à la télécommande, contrastes soignés, animations réduites si l'appareil
  le demande.

## Pour le propriétaire du serveur

Tout se règle dans Kino, menu **Administration**, sans ligne de commande.

### Installer et démarrer

- **Installation guidée** : le premier compte, puis les dossiers de films et de séries, directement dans Kino.
- **Clés et services** : les clés des services de notes et de recherche (OMDb, MDBList, TMDb) se collent et
  s'essaient dans Kino ; la clé du serveur se crée en un clic. Aucune clé n'est jamais montrée ni publiée.
- **État du serveur** : tout ce qui fait marcher Kino vérifié d'un coup (serveur, services, espace disque, VPN…), avec
  un lien pour corriger chaque point.

### Gérer la collection et les personnes

- **Utilisateurs** : créer les comptes de la famille et des amis, choisir ce que chacun peut faire et voir.
- **Invitations** : un lien à envoyer à un proche. Il choisit lui-même son nom et son mot de passe, et reçoit les
  limites que vous avez choisies (Adulte, Enfant ou Invité). Un lien ne sert qu'une fois, pendant 7 jours, et ne
  donne jamais le rôle d'administrateur.
- **Bibliothèques** : ajouter des dossiers de films et de séries, relancer une recherche des nouveautés.
- **Notes des critiques** : suivre la collecte des notes IMDb et Rotten Tomatoes.
- **Fonctionnalités** : allumer ou éteindre pour tout le monde le Journal, la Carte des liens, la Séance commune, la
  diffusion sur la télé, les téléchargements hors connexion…
- **Lecture et conversion** : la qualité maximale que reçoit chaque lecteur (originale, 1080p ou 720p), la
  conversion par la carte graphique, le HDR sur les écrans qui ne l'affichent pas, la limite de débit depuis
  l'extérieur.

### Demandes et téléchargements (module facultatif)

- **Demandes (films et séries multi-saisons)** : les membres demandent un film ou une série ; vous choisissez la
  source proposée ou validez en un clic, et Kino s'occupe du reste (recherche, téléchargement, rangement au bon
  endroit, ajout à la collection). Pour les séries : barre de pilules par saison avec les épisodes déjà sur disque,
  bouton **« Tout rechercher »** espacé automatiquement pour éviter les blocages des sites, détection intelligente des
  **packs multi-saisons / Intégrales** (avec exclusion saison par saison et zéro doublon), et mode **« Choisir épisode
  par épisode »** pour les saisons en cours. Les membres cochent directement les saisons voulues (seules celles-là sont
  demandées) ; de votre côté, **« Tout ignorer »** puis « Inclure cette saison » sur les quelques saisons à garder. Une série déjà complète sur le disque n'est pas retéléchargée : Kino le
  dit et propose de clore la demande comme disponible. Une série pas encore sortie est signalée avec la date de son premier
  épisode, et quand Radarr ou Sonarr refuse une source, la raison est dite en clair dans la demande.
- **Qualité voulue** : 720p, 1080p ou « 4K, sinon 1080p », et la taille maximale d'un film.
- **Catégories** : ranger les arrivées dans des dossiers à part (mangas, documentaires…).
- **Sources** : ajouter, essayer, désactiver ou retirer les sites de téléchargement, sans ouvrir d'autre programme.
- **Téléchargements** : tableau de bord en direct (vitesse réception/envoi, espace disque libre, état VPN et bouton
  **« Débit réduit (soirée) »**), filtres (*Tout*, *En cours*, *Bloqués*, *Partagés*), recherche, tri, regroupement
  automatique des épisodes par série, actions globales (*Tout en pause*, *Tout reprendre*, *Arrêter les partages*),
  actions unitaires (*Prioritaire*, *Relancer*, *Changer de source*, *Retirer*), et durée de partage configurable.
- **Toujours à travers le VPN** : les téléchargements n'ont aucun accès à Internet si le VPN est coupé.

### Entretien

- **Sauvegarde** : un bouton pour tout sauvegarder, une sauvegarde automatique chaque nuit, semaine ou mois (seules
  les plus récentes sont gardées), un retour en arrière guidé, et un rappel quand la dernière sauvegarde est trop
  ancienne.
- **Ménage** : les fichiers temporaires de lecture sont effacés tout seuls, même quand un appareil s'est mis en veille
  sans prévenir.
- **Mise à jour en un clic** : Kino signale les nouvelles versions et leurs nouveautés ; « Mettre à jour maintenant »
  télécharge la nouvelle version et redémarre, sans rien décompresser.
- **Revenir en arrière** : chaque version est publiée sur GitHub, et vous pouvez réinstaller une version précédente
  en un clic.
- **Mettre à jour les programmes** : qBittorrent, Prowlarr, Radarr, Sonarr, le VPN, Caddy… se mettent à jour d'un
  bouton, même quand Kino est déjà à jour.
- **Programmes, un par un** : Administration › Programmes montre la version de chaque programme (Jellyfin, Radarr,
  Sonarr, Prowlarr, qBittorrent, le VPN, Caddy, nginx, Node.js…), met à jour celui que vous voulez, et garde de côté
  les 3 dernières versions de chacun avec leurs réglages : si une mise à jour pose problème, un clic le ramène à la
  version d'avant. Kino vérifie toutes les 12 heures si une nouvelle version de chaque programme est sortie et
  l'indique à côté de sa version, avec le numéro de la nouvelle version.
- **Accès depuis l'extérieur** : une adresse gratuite (DuckDNS) avec un certificat HTTPS automatique, et une limite
  de débit pour ne pas saturer la connexion de la maison.
- **Ce qui demande votre attention** : un point sur le bouton Administration le signale (demandes en attente, mise à
  jour, sauvegarde ancienne…).
