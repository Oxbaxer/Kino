<p align="center"><img src="prototype/brand/kino-logo.png" alt="Kino" width="360"></p>

# Kino — votre cinéma à la maison

🇬🇧 [English version](README.en.md)

**Kino transforme votre ordinateur en « Netflix personnel » pour vos propres films et séries.**
Vous rangez vos films dans un dossier ; Kino les reconnaît, ajoute les affiches, les résumés, les acteurs, et vous
pouvez les regarder depuis n'importe quel écran de la maison : l'ordinateur, une télé, une tablette, un téléphone.

Cette page vous explique **tout**, depuis le début, sans connaissances en informatique.
Lisez-la dans l'ordre et faites chaque étape l'une après l'autre. Ne sautez rien.

⏱️ **Temps nécessaire :** environ 45 minutes la première fois (dont une bonne partie à attendre des téléchargements).

---

## Sommaire

1. [Avant de commencer : les mots à connaître](#1-avant-de-commencer--les-mots-à-connaître)
2. [Ce qu'il vous faut](#2-ce-quil-vous-faut)
3. [Étape 1 — Télécharger Kino](#étape-1--télécharger-kino)
4. [Étape 2 — Installer Docker](#étape-2--installer-docker)
5. [Étape 3 — Ranger vos films](#étape-3--ranger-vos-films)
6. [Étape 4 — Dire à Kino où sont vos films](#étape-4--dire-à-kino-où-sont-vos-films)
7. [Étape 5 — Démarrer Kino](#étape-5--démarrer-kino)
8. [Étape 6 — Créer votre compte et ajouter vos films](#étape-6--créer-votre-compte-et-ajouter-vos-films)
9. [Étape 7 — Regarder vos films](#étape-7--regarder-vos-films)
10. [Les fonctions de Kino](#les-fonctions-de-kino) (journal de visionnage, films à emporter sans connexion,
    choisir ce que Kino propose)
11. [La vie de tous les jours](#la-vie-de-tous-les-jours) (allumer, éteindre, ajouter des films, sauvegarder, mettre à jour)
12. [Options](#options) (notes IMDb, carte graphique, demandes de films,
    [application Android et Android TV (APK)](#lapplication-android-et-android-tv-apk),
    [accès depuis l'extérieur](#accès-depuis-lextérieur-famille-et-amis))
13. [En cas de problème](#en-cas-de-problème)
14. [Le projet Kino](#le-projet-kino)

---

## 1. Avant de commencer : les mots à connaître

Pas de panique : voici les seuls mots un peu techniques de cette page, expliqués simplement.

| Mot | Ce que ça veut dire |
|---|---|
| **Dossier** | Un « classeur » sur votre ordinateur qui contient des fichiers (par exemple *Documents*, *Téléchargements*). |
| **Explorateur de fichiers** | Le programme de Windows qui affiche vos dossiers. On l'ouvre avec l'icône en forme de **dossier jaune** dans la barre des tâches, en bas de l'écran, ou avec les touches **Windows + E**. |
| **Chemin** | L'« adresse » d'un dossier sur l'ordinateur, par exemple `D:\Films`. `C:` ou `D:` est le disque, puis viennent les noms des dossiers, séparés par `\`. |
| **Barre d'adresse** | Dans l'Explorateur, la longue case en haut de la fenêtre qui affiche le chemin du dossier ouvert. |
| **Navigateur** | Le programme qui sert à aller sur Internet : Chrome, Edge, Firefox… |
| **Docker** | Un programme gratuit qui fait tourner Kino sur votre ordinateur. Vous l'installez une fois, puis vous l'oubliez. |
| **PowerShell** | Une fenêtre où l'on tape des commandes (des ordres écrits) au lieu de cliquer. Vous n'aurez qu'à **copier-coller** les commandes de cette page. |
| **Commande** | Une ligne de texte à coller dans PowerShell, puis à valider avec la touche **Entrée**. Sur cette page, les commandes sont dans des cadres gris. |
| **Le fichier `.env`** | Le fichier des réglages de Kino. C'est un simple fichier texte, qu'on modifie avec le Bloc-notes. |
| **`localhost`** | Veut dire « cet ordinateur-ci ». L'adresse `http://localhost:8080` ouvre Kino sur l'ordinateur où il est installé. |
| **Serveur** | L'ordinateur où Kino est installé et où sont vos films. Les autres écrans de la maison s'y connectent. |

### Comment copier-coller une commande

1. Dans un cadre gris de cette page, passez la souris dessus : un petit bouton **📋 (copier)** apparaît à droite.
   Cliquez dessus. (Ou bien sélectionnez le texte à la souris et appuyez sur **Ctrl + C**.)
2. Cliquez dans la fenêtre PowerShell, puis faites **Ctrl + V** (ou un **clic droit**) pour coller.
3. Appuyez sur la touche **Entrée** pour valider.

---

## 2. Ce qu'il vous faut

- ✅ Un **ordinateur sous Windows 10 ou Windows 11**. C'est lui qui sera le « serveur ».
  - Il doit avoir au moins **8 Go de mémoire** (RAM). Pour vérifier : menu Démarrer › **Paramètres** ›
    **Système** › **Informations système**, ligne *Mémoire RAM installée*.
  - Il doit rester **allumé** quand vous voulez regarder un film (depuis lui ou depuis un autre écran).
- ✅ Environ **20 Go d'espace libre** sur le disque `C:` pour les programmes.
- ✅ **Vos films et séries**, sur cet ordinateur ou sur un disque dur branché dessus.
- ✅ Une **connexion Internet** (pour installer, et pour les affiches et résumés).
- ✅ Le **mot de passe de votre session Windows** (Windows peut le demander pendant l'installation de Docker).

> [!NOTE]
> Vous avez un NAS (Synology, QNAP…) plutôt qu'un PC ? Les étapes sont les mêmes, mais Docker s'installe depuis
> le centre de paquets du NAS. Voir le guide technique [docker/README.md](docker/README.md) (en anglais).

---

## Étape 1 — Télécharger Kino

**Pourquoi :** récupérer les fichiers de Kino sur votre ordinateur.

1. Sur cette page GitHub, remontez tout en haut. Au-dessus de la liste des fichiers, à droite, il y a un bouton
   **vert** marqué **`<> Code`**. Cliquez dessus.
2. Un petit menu s'ouvre. Tout en bas, cliquez sur **Download ZIP**.
3. Un fichier nommé **`Kino-main.zip`** est téléchargé. Il arrive dans votre dossier **Téléchargements**.
   *(Un fichier ZIP est une « boîte » qui contient plusieurs fichiers compressés. Il faut l'ouvrir pour s'en servir.)*
4. Ouvrez l'**Explorateur de fichiers** (**Windows + E**), puis cliquez sur **Téléchargements** dans la colonne
   de gauche.
5. Faites un **clic droit** sur `Kino-main.zip`, puis cliquez sur **Extraire tout…**
6. Une fenêtre s'ouvre avec un chemin dans une case. Effacez ce chemin, tapez **`C:\`** à la place, puis cliquez
   sur **Extraire**.
7. Dans l'Explorateur, cliquez sur **Ce PC** dans la colonne de gauche, puis double-cliquez sur le disque **C:**.
   Vous y trouvez un dossier nommé **`Kino-main`**.
8. Faites un **clic droit** sur `Kino-main` › **Renommer** (sur Windows 11, c'est l'icône en forme de
   « I » dans le menu), tapez **`Kino`** et appuyez sur **Entrée**.

✅ **C'est réussi si :** vous avez un dossier **`C:\Kino`** et, dedans, entre autres, un dossier nommé **`docker`**.

---

## Étape 2 — Installer Docker

**Pourquoi :** Docker est le moteur qui fait tourner Kino. Il est gratuit pour un usage personnel.

1. Ouvrez votre navigateur à l'adresse https://www.docker.com/products/docker-desktop/
2. Cliquez sur le bouton **Download Docker Desktop**, puis sur **Download for Windows – AMD64**.
   *(Choisissez « ARM64 » seulement si votre ordinateur a un processeur « Snapdragon » ; dans le doute,
   c'est AMD64.)*
3. Une fois le fichier téléchargé, ouvrez-le (il s'appelle `Docker Desktop Installer.exe`, dans
   *Téléchargements*). Si Windows demande « Voulez-vous autoriser cette application à apporter des modifications ? »,
   répondez **Oui**.
4. Une fenêtre *Configuration* s'affiche. **Laissez les cases telles qu'elles sont** (en particulier
   **Use WSL 2 instead of Hyper-V**) et cliquez sur **OK**. L'installation prend quelques minutes.
5. À la fin, cliquez sur **Close and restart** (« fermer et redémarrer »). **L'ordinateur redémarre.**
6. Après le redémarrage, Docker Desktop s'ouvre tout seul (sinon : menu Démarrer › tapez **Docker Desktop** ›
   cliquez dessus).
   - Il affiche ses conditions d'utilisation : lisez-les, puis cliquez sur **Accept**.
   - S'il propose de choisir des réglages, gardez ceux recommandés (**Use recommended settings**) et cliquez sur
     **Finish**.
   - S'il vous demande de créer un compte ou de vous connecter : ce n'est **pas nécessaire**. Cliquez sur
     **Skip** ou **Continue without signing in**. S'il pose quelques questions, cliquez aussi sur **Skip**.
   - S'il affiche un message à propos de **WSL** (« WSL needs updating » ou similaire), cliquez sur le bouton
     proposé et laissez faire. Une fenêtre noire peut s'ouvrir quelques instants : c'est normal.
7. Pour que Kino démarre tout seul avec l'ordinateur : dans Docker Desktop, cliquez sur la **roue dentée** ⚙️
   en haut à droite, puis dans **General**, cochez **Start Docker Desktop when you sign in to your computer**, et
   cliquez sur **Apply** (ou **Apply & restart**).

✅ **C'est réussi si :** en bas à gauche de la fenêtre Docker Desktop, vous voyez **Engine running**
(« moteur en marche ») sur fond **vert**.

> [!WARNING]
> Si Docker affiche **« Virtualization support not detected »** (virtualisation non détectée), il faut activer une
> option dans les réglages de démarrage de l'ordinateur (le « BIOS »). C'est la seule manipulation délicate :
> demandez de l'aide à un proche à l'aise avec l'informatique, ou cherchez sur Internet
> « activer la virtualisation » suivi de la marque de votre ordinateur.

Vous pouvez fermer la fenêtre de Docker Desktop : il continue de tourner en arrière-plan (petite **baleine**
🐳 près de l'horloge, en bas à droite de l'écran).

---

## Étape 3 — Ranger vos films

**Pourquoi :** Kino lit vos films dans **un seul dossier**, qu'on appellera votre **bibliothèque**. À l'intérieur,
il faut séparer les films et les séries.

1. Choisissez où sera votre bibliothèque. Par exemple sur le disque `D:` si vous en avez un (c'est souvent là
   qu'on garde les gros fichiers), sinon sur `C:`.
2. Dans l'Explorateur, allez sur ce disque, faites un **clic droit dans un espace vide** › **Nouveau** ›
   **Dossier**, et nommez-le **`Bibliotheque`** (sans accent : c'est plus sûr).
3. Ouvrez ce dossier `Bibliotheque` et créez-y **deux dossiers**, avec **exactement** ces noms
   (attention aux majuscules) :
   - **`Film`** — avec une majuscule
   - **`serie`** — tout en minuscules, sans accent
4. Déplacez vos films dans `Film` et vos séries dans `serie`, comme ceci :

```
D:\Bibliotheque
├── Film
│   ├── Le Samouraï (1967).mkv
│   └── Les Enfants du paradis (1945)
│       └── Les Enfants du paradis (1945).mkv
└── serie
    └── Kaamelott
        ├── Saison 01
        │   ├── Kaamelott S01E01.mkv
        │   └── Kaamelott S01E02.mkv
        └── Saison 02
            └── ...
```

> [!TIP]
> - **Films :** le titre suivi de l'**année entre parenthèses** aide Kino à trouver le bon film (il existe
>   souvent plusieurs films du même nom).
> - **Séries :** un dossier par série, un dossier par saison (`Saison 01`, `Saison 02`…), et dans le nom de
>   chaque épisode, son code : `S01E02` veut dire *saison 1, épisode 2*.
> - Pas besoin d'être parfait : vous pourrez corriger plus tard un film mal reconnu.

> [!TIP]
> **Plusieurs versions d'un même film** (4K et 1080p, version longue, version du réalisateur…) : mettez-les
> **dans le dossier du film**, chacune nommée comme le dossier, suivie d'un **tiret entouré d'espaces** et du nom
> de la version :
>
> ```
> Film
> └── Blade Runner (1982)
>     ├── Blade Runner (1982) - 4K.mkv
>     ├── Blade Runner (1982) - Director's Cut.mkv
>     └── Blade Runner (1982) - Final Cut.mkv
> ```
>
> Kino montre alors un seul film, et sur sa fiche un choix **Version** (avec l'image, le son et la taille de
> chacune) juste sous le bouton **Lecture**. Votre choix est retenu sur chaque appareil.

5. **Notez le chemin de votre bibliothèque**, vous en aurez besoin à l'étape suivante. Pour le connaître : ouvrez
   le dossier `Bibliotheque` dans l'Explorateur, puis cliquez **une fois** dans la **barre d'adresse** en haut :
   le chemin s'affiche en texte, par exemple **`D:\Bibliotheque`**.

✅ **C'est réussi si :** votre bibliothèque contient les dossiers `Film` et `serie`, avec vos fichiers dedans.

---

## Étape 4 — Dire à Kino où sont vos films

**Pourquoi :** créer le fichier de réglages de Kino (`.env`) et y indiquer le chemin de votre bibliothèque.

### 4.1 Ouvrir PowerShell au bon endroit

1. Dans l'Explorateur, ouvrez le dossier **`C:\Kino\docker`** (disque C: › Kino › docker).
2. Cliquez **une fois** dans la **barre d'adresse** en haut de la fenêtre : le chemin `C:\Kino\docker` s'affiche
   en surbrillance (bleu).
3. Tapez simplement **`powershell`** (le texte en bleu est remplacé), puis appuyez sur **Entrée**.
4. Une fenêtre **bleue ou noire** s'ouvre, avec une ligne qui se termine par `C:\Kino\docker>`. C'est PowerShell,
   déjà placé dans le bon dossier. **Gardez cette fenêtre ouverte** pour la suite.

### 4.2 Créer le fichier de réglages

1. Copiez cette commande, collez-la dans PowerShell et appuyez sur **Entrée**
   (elle fait une copie du modèle de réglages, nommée `.env`) :

   ```powershell
   Copy-Item .env.example .env
   ```

   Rien ne s'affiche : c'est normal, ça veut dire que tout s'est bien passé.

2. Copiez-collez celle-ci et appuyez sur **Entrée**. Elle ouvre le fichier `.env` dans le **Bloc-notes** :

   ```powershell
   notepad .env
   ```

### 4.3 Écrire le chemin de votre bibliothèque

1. Dans le Bloc-notes, vers le début du fichier, trouvez la ligne :

   ```
   KINO_MEDIA=./media
   ```

2. Remplacez `./media` par le chemin de votre bibliothèque (noté à l'étape 3), **en remplaçant chaque `\` par
   un `/`**. Par exemple, pour `D:\Bibliotheque`, la ligne devient :

   ```
   KINO_MEDIA=D:/Bibliotheque
   ```

   *(Pas d'espace autour du `=`. Ne touchez pas aux autres lignes : celles qui commencent par `#` sont des
   explications.)*

3. Enregistrez avec **Ctrl + S**, puis fermez le Bloc-notes.

> [!CAUTION]
> Le fichier `.env` reste **sur votre ordinateur**. Ne l'envoyez **jamais** à personne et ne le publiez nulle
> part : plus tard, il pourra contenir des clés personnelles (comme des mots de passe).

✅ **C'est réussi si :** en rouvrant le fichier (`notepad .env`), la ligne `KINO_MEDIA=` contient bien votre
chemin, avec des `/`.

---

## Étape 5 — Démarrer Kino

**Pourquoi :** lancer Kino pour la première fois. Docker va télécharger tout ce dont Kino a besoin.

1. Vérifiez que Docker Desktop est en marche (la baleine 🐳 près de l'horloge, ou **Engine running** dans sa
   fenêtre).
2. Dans PowerShell (la fenêtre qui se termine par `C:\Kino\docker>`), copiez-collez cette commande et appuyez
   sur **Entrée** :

   ```powershell
   docker compose up -d
   ```

3. **Patientez.** La première fois, Docker télécharge environ 1 Go : cela peut prendre de 2 à 15 minutes selon
   votre connexion. Des lignes défilent, avec des barres de progression : c'est normal.
4. C'est terminé quand PowerShell affiche de nouveau une ligne qui se termine par `C:\Kino\docker>` et que les
   dernières lignes indiquent **Started** ou **Running** (« démarré »).

✅ **C'est réussi si :** dans Docker Desktop, rubrique **Containers** (à gauche), vous voyez **kino** avec
des points **verts**.

> [!NOTE]
> Si PowerShell répond que **« docker » n'est pas reconnu**, Docker Desktop n'est pas encore lancé ou l'ordinateur
> n'a pas redémarré après son installation. Lancez Docker Desktop, attendez **Engine running**, fermez PowerShell,
> rouvrez-le (étape 4.1) et recommencez.

---

## Étape 6 — Créer votre compte et ajouter vos films

**Pourquoi :** la première fois, Kino vous demande de créer le compte principal (l'« administrateur ») et de lui
montrer où sont vos films. Cela ne se fait **qu'une seule fois**.

> [!IMPORTANT]
> Faites cette étape **en entier, d'une traite**. N'éteignez pas l'ordinateur et ne fermez pas Docker avant
> d'avoir vu l'écran **« C'est prêt ! »**.

1. Ouvrez votre navigateur et tapez dans la barre d'adresse (tout en haut) : **`http://localhost:8080`**,
   puis **Entrée**. L'écran **« Bienvenue dans Kino »** s'affiche. Cliquez sur **Commencer**.
2. **Ton compte :** choisissez un **nom** (par exemple votre prénom) et un **mot de passe** (au moins 4 caractères,
   tapé deux fois). **Notez-les bien** : c'est le compte principal, qui peut tout régler. Cliquez sur **Continuer**.
3. **Tes films et séries :** Kino regarde ce qu'il y a dans votre bibliothèque et propose tout seul un rayon
   **Films** (pour le dossier `Film`) et un rayon **Séries** (pour le dossier `serie`). Vérifiez la liste à côté de
   chaque dossier (**Des films**, **Des séries** ou **Ne pas ajouter**), puis cliquez sur **Installer**.

   > *Vous voyez des chemins qui commencent par **`/media`** ? C'est normal : à l'intérieur de Kino, votre
   > bibliothèque porte toujours ce nom, quel que soit son vrai emplacement. C'est le réglage `KINO_MEDIA` de
   > l'étape 4 qui fait le lien. Si la liste est vide, vérifiez ce réglage, puis cliquez sur **Regarder à nouveau**.*

4. **On installe :** Kino règle tout en français, crée votre compte et vos rayons. Si une étape échoue, cliquez sur
   **Réessayer** : ce qui est déjà fait n'est pas refait.
5. **C'est prêt !** Vous êtes connecté. Cliquez sur **Découvrir Kino**.

Kino commence alors à analyser vos films **en arrière-plan** : il cherche les affiches, résumés, acteurs… Cela
prend de quelques minutes à une heure pour une grosse collection. Vous pouvez déjà passer à l'étape suivante.

✅ **C'est réussi si :** l'écran « C'est prêt ! » s'affiche, puis l'accueil de Kino avec vos rayons Films et Séries.

---

## Étape 7 — Regarder vos films

### Sur l'ordinateur où Kino est installé

1. Ouvrez votre navigateur à l'adresse **`http://localhost:8080`**
2. Connectez-vous avec le **nom d'utilisateur** et le **mot de passe** de l'étape 6.
3. 🎬 Bienvenue dans Kino ! Vos films apparaissent au fur et à mesure de l'analyse.

> [!TIP]
> Ajoutez cette page à vos **favoris** (l'étoile ☆ dans la barre d'adresse) pour la retrouver facilement.

### Sur un autre écran de la maison (télé, tablette, téléphone, autre ordinateur)

Les autres écrans doivent être connectés à **la même box Internet** (le même Wi-Fi) que l'ordinateur de Kino.

1. **Trouvez l'adresse de l'ordinateur de Kino sur votre réseau.** Dans PowerShell, tapez :

   ```powershell
   ipconfig
   ```

   Repérez la ligne **Adresse IPv4** : c'est une suite de 4 nombres, par exemple **`192.168.1.20`**.
   *(S'il y a plusieurs blocs, prenez celui intitulé « Wi-Fi » ou « Ethernet ».)*
2. Sur l'autre écran, ouvrez le navigateur et tapez : **`http://192.168.1.20:8080`**, en remplaçant
   `192.168.1.20` par **votre** adresse, et sans oublier **`:8080`** à la fin.
3. Connectez-vous. Ajoutez la page aux favoris.
4. La première fois, l'ordinateur de Kino peut afficher une fenêtre du **pare-feu Windows** demandant s'il faut
   autoriser Docker sur les **réseaux privés** : cliquez sur **Autoriser**.

### Donner un compte à chaque membre de la famille

Chacun peut avoir son propre compte, avec ses films vus, sa liste d'envies et ses réglages.
Dans Kino : **Administration** › **Utilisateurs** › **Ajouter un utilisateur**.

Plus simple encore : **Administration** › **Utilisateurs** › **Inviter quelqu'un**. Choisissez ce que la personne
pourra faire, puis envoyez-lui le lien par message : elle choisit elle-même son nom et son mot de passe. Un lien ne
sert qu'une fois, pendant 7 jours.

---

## Les fonctions de Kino

Kino ne fait pas que lire des films. Voici trois fonctions à connaître ; les autres (sagas, « Ce soir », carte des
liens, séance commune…) se découvrent toutes seules dans les menus. La liste complète est dans
[Kino en un coup d'œil](docs/FONCTIONNALITES.md).

### Le journal de visionnage

Le menu **Journal** garde la liste des films que vous avez vus, mois par mois, avec vos statistiques de l'année
(nombre de films, heures passées, réalisateurs les plus vus).

- **Tout seul :** un film regardé dans Kino jusqu'au bout s'ajoute au journal, une fois par jour.
- **À la main :** pour un film vu au cinéma ou sur un disque, ouvrez sa fiche et appuyez sur **Journal**. Vous
  choisissez la date, des étoiles, l'endroit (Kino, disque, cinéma…) et pouvez écrire un petit mot.

Chaque membre de la famille a son propre journal, rangé sur le serveur : il le retrouve sur tous ses écrans.

### Emporter des films sans connexion (train, avion)

Sur un téléphone, une tablette ou un ordinateur portable, vous pouvez **garder un film** pour le regarder là où il
n'y a pas d'Internet.

1. Sur la fiche d'un film, appuyez sur **Télécharger**. Pour une série, chaque épisode a un petit bouton rond, et
   **Télécharger la saison** prend toute la saison d'un coup.
2. Choisissez la **qualité** (la taille s'affiche à côté de chacune), la **langue** et les **sous-titres**, puis
   **Télécharger**.
3. **Dans l'application Android**, le téléphone s'en charge tout seul : le téléchargement continue écran éteint ou
   Kino fermé, et vous le suivez dans les notifications. Le film se regarde ensuite dans le lecteur de
   l'application. **Dans un navigateur**, gardez Kino ouvert jusqu'à la fin : le serveur prépare le film pendant
   qu'il arrive, et l'écran reste allumé tout seul ; sur un téléphone, changer d'application arrête le
   téléchargement (il faudra le relancer).
4. Vos films gardés sont dans le menu **Téléchargements** (la flèche vers le bas, en haut à droite). Sans
   connexion, Kino s'ouvre directement dessus.

> [!IMPORTANT]
> Les navigateurs ne gardent des films **qu'avec l'adresse sécurisée** de Kino (`https://…`, voir
> [Accès depuis l'extérieur](#accès-depuis-lextérieur-famille-et-amis)). Avec l'adresse de la maison
> (`http://192.168…:8080`), le bouton **Télécharger** n'apparaît pas. Le plus simple : installez Kino comme une
> application depuis l'adresse `https://…` (même partie du guide), puis téléchargez depuis l'application.
> Dans l'application Android, le bouton est toujours là ; mais pour ouvrir Kino **sans aucune connexion**, réglez
> aussi l'application sur l'adresse `https://…`.

Un film téléchargé ne peut pas être envoyé sur une télé (Chromecast, Apple TV) : il est lu par l'appareil lui-même.

### Choisir ce que Kino propose (pour le propriétaire)

Vous trouvez qu'il y a trop de choses ? Dans **Administration** › **Fonctionnalités**, chaque fonction a son
interrupteur : Ce soir, Sagas, Carte des liens, Journal, Souhaits et demandes, Notes des critiques,
Téléchargements, Séance commune, Diffuser sur la télé, Écran de veille. Quelques réglages en plus :

- **Journal** : ajouter ou non tout seul les films vus jusqu'au bout ;
- **Téléchargements** : la qualité la plus haute permise (une qualité plus basse prend moins de place et fait moins
  travailler l'ordinateur de Kino).

Ce que vous coupez disparaît pour tout le monde, des menus comme des fiches ; **rien n'est effacé**, tout revient
quand vous le rallumez. Pour une seule personne, **Administration** › **Utilisateurs** › son compte ›
**Permissions** : décochez **Télécharger** ou réglez la **séance commune**.

---

## La vie de tous les jours

### Allumer et éteindre

- **Rien à faire :** si vous avez coché le démarrage automatique à l'étape 2, Kino démarre tout seul avec
  l'ordinateur (attendez une minute après l'allumage).
- **Arrêter Kino** (rarement utile) : ouvrez PowerShell dans `C:\Kino\docker` (étape 4.1) et tapez
  `docker compose down`. Pour le relancer : `docker compose up -d`. **Rien n'est perdu** : vos comptes et vos
  réglages sont conservés.

### Ajouter des films

Déposez simplement les nouveaux fichiers dans `Film` ou `serie`. Kino les trouve tout seul. Pour aller plus vite :
**Administration** › **Médiathèques** › **Analyser toutes les médiathèques**.

### Vérifier que tout va bien

**Administration** › **État du serveur** vérifie tout d'un coup : le serveur, les bibliothèques, la place sur
les disques, les tâches, la dernière sauvegarde, les clés, les notes, les téléchargements (Radarr, Sonarr, VPN) et l'accès à distance.
Chaque ligne dit **OK**, **À regarder** ou **Problème**, en une phrase, avec un lien vers la page qui corrige.
Rien n'est modifié depuis cette page : c'est un bon premier réflexe quand quelque chose ne marche pas.

Inutile d'y penser : Kino refait ces vérifications toutes les 30 minutes pendant qu'un administrateur l'utilise.
Quand il trouve **quelque chose de nouveau**, un petit point s'allume sur le bouton **Administration** (le
bouclier, en haut à droite) : **orange** pour un point à regarder, **rouge** pour un problème. Il s'éteint dès que
vous ouvrez **État du serveur**, et ne revient que si un nouveau point apparaît.

**La place sur le disque se gère toute seule.** Quand un film doit être converti pendant qu'on le regarde, Kino
écrit des fichiers temporaires. Il les efface dès qu'on arrête et, si un appareil s'est mis en veille sans
prévenir, **2 heures plus tard** au plus tard. Même avec beaucoup de comptes, ces fichiers ne s'accumulent pas.

### Faire une sauvegarde

**Administration** › **Sauvegarde** › **Sauvegarder maintenant** copie vos comptes, vos réglages, ce que chacun a
vu et le journal (une minute environ). Vos films ne sont pas copiés : ils restent où ils sont. Faites-en une
**avant chaque mise à jour**, et de temps en temps : **État du serveur** vous le rappelle quand il n'y en a aucune
ou que la dernière date de plus d'un mois.

Si quelque chose tourne mal, choisissez une sauvegarde dans la liste et cliquez sur **Revenir à cette
sauvegarde** : le serveur redémarre (quelques minutes) et revient à cet état. Tout ce qui a changé depuis est
perdu, pour tout le monde.

**Sans y penser :** sur la même page, la carte **Sauvegarde automatique** fait une sauvegarde toute seule, la
nuit, **chaque nuit**, **chaque semaine** ou **chaque mois**, et ne garde que les plus récentes (par exemple les
4 dernières). Allumez **Sauvegarder automatiquement**, choisissez, puis **Enregistrer**. Elle a besoin de la clé
du serveur (un clic dans **Clés et services**). Si l'ordinateur était éteint la nuit prévue, la sauvegarde se fait
peu après son allumage. Les sauvegardes que vous faites vous-même ne sont jamais effacées. Si une sauvegarde
automatique échoue, **État du serveur** vous le signale.

> [!TIP]
> Les sauvegardes restent sur le même disque que Kino. Pour en garder une copie ailleurs (disque externe, autre
> ordinateur), la page **Sauvegarde** donne la commande à lancer, avec un bouton **Copier**. Les clés de la page
> **Clés et services** ne sont pas sauvegardées : gardez-les de votre côté.

### Mettre Kino à jour

**Avant de commencer**, faites une sauvegarde (ci-dessus).

**Administration** › **Mise à jour** vous dit si une nouvelle version est sortie et ce qu'elle apporte. Pour
cela, Kino lit le numéro de la dernière version sur GitHub, au plus toutes les six heures ; rien d'autre n'est
envoyé.

**En un clic** : sur cette même page, cliquez sur **Mettre à jour maintenant**. Kino télécharge la nouvelle
version, la met à la place de l'ancienne et redémarre (il est indisponible quelques minutes). Vos comptes,
réglages, clés et votre fichier `.env` sont conservés. La page suit chaque étape et se recharge à la fin.

> Pour que Kino puisse se relancer lui-même, le petit service `kino-updater` a accès à Docker. Il ne fait
> qu'une seule chose, la mise à jour, et seul un administrateur peut la lancer.

**Versions** : chaque version de Kino porte un numéro daté (par exemple `2026.12.06.3`). La page montre celle
installée sur votre serveur et la dernière publiée ; toutes sont listées dans les
[versions publiées](https://github.com/Oxbaxer/Kino/releases), chacune avec ce qu'elle apporte et son fichier ZIP.

**Les programmes installés avec Kino** (qBittorrent, Prowlarr, Radarr, Sonarr, le VPN, Caddy…) passent à leur
dernière version à chaque mise à jour de Kino. Si Kino n'a pas changé depuis longtemps, **Mettre à jour les
programmes** (même page) va les chercher sans toucher à Kino. Le serveur Kino, lui, ne change de version
qu'avec Kino.

**Un programme à la fois** : **Administration › Programmes** montre la version de chacun, indique s'il en existe
une plus récente et son numéro (Kino vérifie toutes les 12 heures, sans rien télécharger) et le met à jour seul.
Avant chaque changement, Kino garde de côté la version d'avant et ses réglages (les 3 dernières) : si un programme
pose problème après une mise à jour, **Revenir à celle-ci** le remet comme avant.

**Revenir en arrière** : si une nouvelle version vous pose problème, **Revenir à une version précédente** (même
page) réinstalle une version publiée plus tôt, de la même façon. **Mettre à jour maintenant** ramène ensuite à la
dernière. Faites une sauvegarde avant.

**À la main** (une seule fois si votre Kino est plus ancien que le bouton, ou si le bouton ne marche pas) :

1. Retéléchargez le ZIP depuis cette page (étape 1, points 1 à 3) et extrayez-le dans `C:\` (points 4 à 6).
2. Ouvrez le nouveau dossier `C:\Kino-main`, sélectionnez tout (**Ctrl + A**), copiez (**Ctrl + C**), ouvrez
   `C:\Kino` et collez (**Ctrl + V**). Quand Windows demande quoi faire, choisissez
   **Remplacer les fichiers dans la destination**.
   *(Votre fichier `.env` n'est pas touché : il n'existe pas dans le ZIP.)*
3. Supprimez le dossier `C:\Kino-main`, devenu inutile.
4. Ouvrez PowerShell dans `C:\Kino\docker` (étape 4.1) et tapez ces trois commandes, **l'une après l'autre** :

   ```powershell
   docker compose pull
   ```

   ```powershell
   docker compose up -d
   ```

   ```powershell
   docker compose restart kino-web
   ```

   *(La dernière relance seulement l'interface, pour qu'elle prenne ses nouveaux réglages : quelques secondes.)*

Vos comptes, vos films vus et vos réglages sont conservés.

---

## Options

Tout ce qui suit est **facultatif**. Kino fonctionne très bien sans. Revenez-y quand l'installation de base marche.

### Les clés, depuis Kino (page « Clés et services »)

Certaines options ont besoin d'une **clé** : un long code secret qui leur permet de parler à un service en ligne.
Inutile d'ouvrir un fichier : tout se règle dans Kino, dans **Administration** › **Clés et services**.

- **Ajouter** : collez la clé, Kino l'essaie aussitôt, puis l'enregistre. Elle sert **tout de suite**, sans rien
  redémarrer, et n'est **plus jamais réaffichée** (elle reste sur votre serveur).
- **Tester** : vérifie à tout moment qu'une clé fonctionne encore.
- **La clé du serveur Kino** (nécessaire pour les notes et les demandes) : cliquez simplement sur
  **Créer automatiquement**.

*Si vous aviez déjà mis vos clés dans le fichier `.env`, elles continuent de marcher : la page l'indique
(« Dans le fichier .env »). Une clé ajoutée dans Kino passe avant celle du `.env`.*

### Les notes IMDb et Rotten Tomatoes

Pour afficher les notes des sites IMDb et Rotten Tomatoes sur chaque film.

1. Allez sur https://www.omdbapi.com/apikey.aspx, choisissez **FREE**, remplissez votre e-mail et validez.
   Ouvrez l'e-mail reçu et cliquez sur le lien d'activation : l'e-mail contient aussi votre clé.
2. Dans Kino, **Administration** › **Clés et services** : sous **Notes IMDb (OMDb)**, cliquez sur **Ajouter** et
   collez la clé. Sous **Clé du serveur Kino**, cliquez sur **Créer automatiquement**.
3. *Facultatif, pour le score Rotten Tomatoes :* créez un compte sur https://mdblist.com, puis allez dans
   **Preferences** › **API**, créez une clé et ajoutez-la sous **Rotten Tomatoes (MDBList)**.

Les notes arrivent petit à petit (environ 900 titres par jour). Le suivi est dans **Administration** › **Notes**.

### Une carte graphique NVIDIA

Si votre ordinateur a une carte graphique **NVIDIA** (GeForce, RTX…), elle rend la lecture bien plus fluide quand
un film doit être converti pour l'écran qui le regarde (films 4K, HDR…). Suivez les instructions écrites en haut
du fichier `C:\Kino\docker\compose.nvidia.yaml` (ouvrez-le avec le Bloc-notes : clic droit › Ouvrir avec ›
Bloc-notes).

### Les demandes de films et de séries

Avec cette option, vous et vos proches pouvez **chercher un film ou une série qui n'est pas dans votre
bibliothèque** et cliquer sur **Demander le téléchargement**. Vous (l'administrateur) recevez la demande, choisissez
une source et validez : le téléchargement se fait **tout seul**, puis le titre apparaît dans Kino, rangé au bon
endroit.

> [!WARNING]
> ⚖️ Ne téléchargez **que ce que vous avez le droit de télécharger**. Vous en êtes seul responsable.

**Il vous faut en plus :**
- un abonnement **NordVPN** (payant). Un VPN fait passer votre connexion par un intermédiaire : avec Kino, **tous**
  les téléchargements passent par lui, et si le VPN est coupé, plus rien ne se télécharge ;
- un compte **TMDb** (gratuit) : c'est la grande base de données de films qui permet de chercher des titres ;
- la **clé du serveur Kino** (voir « Les clés, depuis Kino » plus haut).

#### a) Obtenir la clé TMDb

1. Créez un compte sur https://www.themoviedb.org (bouton **Rejoindre TMDB**), puis confirmez votre e-mail.
2. Connecté, allez sur https://www.themoviedb.org/settings/api et cliquez sur **Créer** (ou *Create*), puis
   **Developer**. Acceptez les conditions.
3. Remplissez le formulaire : type d'utilisation **Personnel**, nom de l'application **Kino**, adresse du site
   **`http://localhost`**, et un court résumé (« Mon serveur de films personnel »). Validez.
4. La page affiche deux codes. Copiez la **Clé d'API** (*API Key*), **la plus courte** des deux.

#### b) Obtenir la clé du VPN (NordVPN)

1. Connectez-vous sur https://my.nordaccount.com, cliquez sur **NordVPN**, puis sur
   **Configurer NordVPN manuellement** (*Set up NordVPN manually*). NordVPN peut vous envoyer un code par e-mail
   pour confirmer.
2. Cliquez sur **Générer un nouveau jeton** (*Generate new token*), choisissez une durée, et **copiez le jeton**
   (un long code).
3. Ouvrez PowerShell (étape 4.1), copiez-collez la commande ci-dessous et appuyez sur **Entrée**.
   Elle vous demande le jeton : collez-le (**Ctrl + V** ou clic droit) et appuyez sur **Entrée**.

   ```powershell
   $jeton = Read-Host "Collez le jeton NordVPN"; (Invoke-RestMethod -Uri "https://api.nordvpn.com/v1/users/services/credentials" -Headers @{ Authorization = "Basic " + [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("token:$jeton")) }).nordlynx_private_key
   ```

4. PowerShell affiche une longue suite de lettres et de chiffres, qui se termine souvent par `=`. C'est votre
   **clé VPN**. Sélectionnez-la à la souris, puis appuyez sur **Entrée** : elle est copiée.

#### c) Écrire la clé VPN dans le `.env`

Le VPN se règle dans le fichier `.env`, car il ne lit sa clé qu'au démarrage. Ouvrez le `.env` (`notepad .env`),
puis :

1. collez la **clé VPN** juste après **`KINO_VPN_WIREGUARD_KEY=`** ;
2. allez **tout en bas** du fichier, et ajoutez cette ligne sur une nouvelle ligne :

   ```
   COMPOSE_FILE=compose.yaml;compose.downloads.yaml
   ```

   *(Si vous utilisez aussi la carte NVIDIA, écrivez plutôt
   `COMPOSE_FILE=compose.yaml;compose.downloads.yaml;compose.nvidia.yaml`.)*
3. Enregistrez (**Ctrl + S**), fermez, puis dans PowerShell :

   ```powershell
   docker compose up -d
   ```

4. Dans Kino, **Administration** › **Clés et services** : sous **Recherche hors bibliothèque (TMDb)**, cliquez sur
   **Ajouter** et collez la **clé TMDb**. Vérifiez que la **Clé du serveur Kino** est bien là (sinon,
   **Créer automatiquement**).

Docker télécharge et installe les programmes de téléchargement (quelques minutes), puis Kino les règle et les
relie entre eux **tout seul**. Pour votre information :
- les fichiers arrivent d'abord dans un dossier `Telechargements` de votre bibliothèque, puis sont rangés
  automatiquement dans `Film`, ou dans `serie\<nom de la série>\Saison 01`…, **sans prendre de place en double** ;
- un téléchargement terminé reste partagé avec les autres pendant **2 jours**, puis il est arrêté et nettoyé
  automatiquement. Le film, lui, reste dans votre bibliothèque. Cette durée se change dans **Administration** ›
  **Téléchargements** (de 1 jour à sans limite) : partager plus longtemps ne prend aucune place en plus.

#### d) Ajouter des sites de recherche (le seul réglage à faire)

Kino cherche les films sur des sites que **vous** choisissez.

1. Dans Kino, allez dans **Administration** › **Sources**.
2. Dans « Ajouter une source », tapez le nom du site, puis cliquez sur **Ajouter**.
3. Remplissez ce que le site demande (votre clé ou votre compte sur ce site, s'il en faut un ; un lien mène à la
   page du site où les trouver), puis **Ajouter la source**. Kino essaie le site avant de l'ajouter.
   Recommencez pour chaque site.

C'est tout : Kino transmet ces sites au reste tout seul. Sur la même page, vous voyez si chaque site fonctionne, et
vous pouvez l'essayer, le désactiver un moment ou le retirer.

*Les rares sites qui demandent de recopier une image pour se connecter s'ajoutent dans le programme Prowlarr :
sur l'ordinateur de Kino, ouvrez **`http://localhost:9696`**, puis **Indexers** › **Add Indexer**.*

#### e) Utiliser les demandes

- **Tout le monde :** dans Kino, utilisez la **recherche**. Les titres qui ne sont pas dans votre bibliothèque
  apparaissent aussi : ouvrez-en un et cliquez sur **Demander le téléchargement**. La page **Mes demandes**
  indique où en est chaque demande, puis signale quand le titre est disponible. Si plus rien ne se télécharge
  et qu'il manque quelque chose, la demande est **Incomplète** : redemandez-la. Une série déjà dans la
  bibliothèque peut aussi être redemandée (nouvelle saison, épisodes effacés ou à remplacer) avec
  **Demander d'autres épisodes** ; une série terminée dont vous avez déjà tous les épisodes l'indique à la place.
- **L'administrateur :** un **chiffre** apparaît dans le menu quand une demande attend. Allez dans
  **Administration** › **Demandes** et ouvrez la demande : Kino propose les sources trouvées, **la meilleure en
  premier**, avec la langue (VF, VOSTFR…) et la qualité expliquées en français. Choisissez-en une et validez,
  ou refusez avec un petit mot pour la personne.
- **Téléchargements :** **Administration** › **Téléchargements** montre ce qui se télécharge (progression, vitesse,
  temps restant), avec **Pause**, **Reprendre** et **Retirer**, et les films terminés encore partagés.
  **Retirer** arrête le téléchargement pour de bon et efface ce qui était déjà téléchargé ; rien n'est relancé à
  sa place, et la demande revient « à valider » pour choisir une autre source ou la refuser.
- **Catégories :** dans **Administration** › **Catégories**, vous pouvez créer vos propres rayons, par exemple
  « Manga » pour l'animation japonaise. Kino crée lui-même les dossiers et les médiathèques, et y range les titres
  qui correspondent.

### L'application Android et Android TV (APK)

Kino dispose d'une **application Android unique** pour **téléphones et tablettes Android** ainsi que pour les **télés
Android TV / Google TV** (Sony, Philips, TCL, Chromecast avec Google TV, Nvidia Shield…). Elle s'adapte
automatiquement à l'écran (interface tactile sur téléphone/tablette, plein écran piloté à la télécommande sur TV) et
intègre :

- **Le lecteur natif ExoPlayer** habillé au style cinéma Kino : lecture fluide matérielle des fichiers MKV, 4K, HDR,
  audio natif, navigation par chapitres, sous-titres personnalisés (style, taille, position) et synchronisation 24p sur
  TV.
- **La diffusion sur la télé (depuis un téléphone)** : **Cast+** (envoi direct vers l'application Kino TV en qualité
  originale 4K/HDR/MKV avec télécommande) et **Cast classique** (Chromecast sur le réseau Wi-Fi).
- **La mise à jour en un clic dans l'application** : dès qu'une nouvelle version de l'APK est prête sur votre serveur,
  l'application vous propose un bouton **Mettre à jour** (ou via **Profil › Réglages › Application Android & TV**).

Elle n'est pas sur le Play Store : on la fabrique une fois sur l'ordinateur de Kino, puis on l'installe.

**1. Fabriquer l'application (APK).** Dans PowerShell, dans le dossier de Kino, copiez-collez :

```powershell
docker run --rm -v "${PWD}:/repo" -v kino-android-sdk:/sdk -v kino-android-home:/root/.android -v kino-gradle-cache:/home/gradle/.gradle -w /repo/android-tv gradle:8.10.2-jdk17 sh build.sh
```

La première fois, cela télécharge environ 1 Go d'outils officiels (Google et Docker) et prend une dizaine de minutes ;
les fois suivantes, moins d'une minute. À la fin, la ligne **Kino: done** s'affiche : l'APK signé est prêt et servi
par votre serveur Kino à deux adresses identiques :

- Sur **téléphone / tablette Android** : **`http://192.168.1.20:8080/tv/kino-android.apk`**
- Sur **Android TV / Google TV** : **`http://192.168.1.20:8080/tv/kino-tv.apk`**

*(Remplacez `192.168.1.20:8080` par **votre** adresse Kino, voir l'étape 7.)*

**2. L'installer.**

- **Sur téléphone ou tablette Android :** ouvrez `http://192.168.1.20:8080/tv/kino-android.apk` dans Chrome sur votre
  téléphone, téléchargez le fichier puis appuyez dessus pour l'installer (autorisez Chrome à installer des
  applications si Android le demande).
- **Sur Android TV / Google TV :**
  1. Sur la télé, ouvrez le **Play Store** et installez l'application gratuite **Downloader** (de AFTVnews).
  2. Autorisez-la à installer des applications : **Paramètres** › **Applications** › **Sécurité et restrictions**
     › **Sources inconnues** › activez **Downloader**. *(Le chemin varie un peu selon les télés : cherchez
     « Sources inconnues » ou « Installer des applis inconnues ».)*
  3. Ouvrez **Downloader**, tapez `http://192.168.1.20:8080/tv/kino-tv.apk` (votre adresse), validez, puis choisissez
     **Installer**. Une fois installée, Downloader propose de supprimer le fichier : acceptez.

**3. L'utiliser et la mettre à jour.** Ouvrez **Kino** depuis l'écran d'accueil. La première fois, tapez l'adresse de
votre serveur (par exemple `192.168.1.20:8080` ou votre adresse `https://…`), puis connectez-vous avec votre compte
Kino.

- **Sur la télé :** **Flèches** pour se déplacer ; **OK** pour ouvrir/lancer ; **Retour** pour revenir en arrière ;
  touches **lecture / pause** pendant le film ; bouton **Menu** (ou **Paramètres**) pour changer l'adresse du serveur.
- **Mise à jour :** pour les versions suivantes, l'application vérifie automatiquement si un nouvel APK est disponible
  sur votre serveur et vous propose **Mettre à jour** en un clic (vos réglages et votre compte sont conservés).

### Accès depuis l'extérieur (famille et amis)

Avec cette option, Kino a **sa propre adresse sur Internet**, par exemple **`https://monkino.duckdns.org`**.
Vos proches l'ouvrent dans leur navigateur, de chez eux ou en vacances, et se connectent avec leur compte. Rien à
installer de leur côté. La connexion est **chiffrée** (le petit cadenas 🔒 dans la barre d'adresse).

> [!IMPORTANT]
> Kino devient joignable depuis Internet : **chaque compte doit avoir un mot de passe solide** (au moins 12
> caractères, différent de vos autres mots de passe), surtout le vôtre (l'administrateur). Les programmes de
> téléchargement, eux, restent accessibles **uniquement** depuis l'ordinateur de Kino.

Cela demande 4 choses, à faire une seule fois : une adresse fixe pour l'ordinateur dans votre box, une adresse web
gratuite (DuckDNS), quelques lignes dans le `.env`, et l'ouverture de deux « portes » dans votre box.

#### a) Donner une adresse fixe à l'ordinateur de Kino

Votre box donne une adresse à chaque appareil de la maison (l'**Adresse IPv4**, voir l'étape 7), mais elle peut la
changer. Il faut lui demander de **toujours donner la même** à l'ordinateur de Kino, sinon l'accès depuis
l'extérieur s'arrêtera un jour sans prévenir.

1. Notez l'**Adresse IPv4** de l'ordinateur de Kino (`ipconfig` dans PowerShell, voir l'étape 7).
2. Ouvrez la page de réglages de votre box (voir le tableau du point d), cherchez le menu **DHCP** et ajoutez une
   **réservation** (on dit aussi *bail statique*, *bail permanent* ou *IP fixe*) pour l'ordinateur de Kino, avec
   cette adresse. En général, il suffit de choisir l'ordinateur dans une liste.

#### b) Créer votre adresse web (DuckDNS, gratuit)

Votre box a une adresse sur Internet, mais c'est une suite de chiffres qui peut changer. **DuckDNS** donne un nom
facile à retenir qui suit toujours la bonne adresse. Kino le tient à jour tout seul.

1. Allez sur https://www.duckdns.org et connectez-vous avec l'un des comptes proposés en haut de la page
   (Google, GitHub, Reddit…). C'est gratuit.
2. Dans la case **sub domain**, tapez le nom que vous voulez (par exemple `monkino` : en minuscules, sans espace
   ni accent ; s'il est déjà pris, essayez-en un autre), puis cliquez sur **add domain**.
3. En haut de la page, à côté de **token**, il y a un long code : c'est votre **jeton DuckDNS**. Gardez la page
   ouverte, vous allez le copier.

> [!CAUTION]
> Ce jeton est secret : avec lui, n'importe qui pourrait détourner votre adresse. Il va **uniquement** dans le
> fichier `.env`.

#### c) Écrire les réglages dans le `.env`

Ouvrez le `.env` (`notepad .env` dans PowerShell, depuis `C:\Kino\docker`), puis tout en bas :

1. après **`KINO_DUCKDNS_NAME=`**, écrivez **le nom seul**, sans `.duckdns.org` (par exemple
   `KINO_DUCKDNS_NAME=monkino`) ;
2. après **`KINO_DUCKDNS_TOKEN=`**, collez le **jeton** ;
3. ajoutez `compose.remote.yaml` à la ligne **`COMPOSE_FILE=`** :
   - si cette ligne n'existe pas encore, ajoutez tout en bas :

     ```
     COMPOSE_FILE=compose.yaml;compose.remote.yaml
     ```

   - si elle existe déjà (par exemple pour les demandes de films), ajoutez `;compose.remote.yaml` **au bout** de
     cette ligne, sans espace. Exemple : `COMPOSE_FILE=compose.yaml;compose.downloads.yaml;compose.remote.yaml`.
     *(Il ne doit y avoir **qu'une seule** ligne `COMPOSE_FILE=` dans le fichier.)*

   > *Votre `.env` date d'avant cette option et n'a pas les lignes `KINO_DUCKDNS_…` ? Ajoutez-les simplement tout
   > en bas, chacune sur sa ligne.*

4. Enregistrez (**Ctrl + S**) et fermez.

#### d) Ouvrir deux portes dans votre box

Quand quelqu'un tape votre adresse, sa demande arrive à votre box. Il faut dire à la box de l'envoyer à
l'ordinateur de Kino. Cela s'appelle une **redirection de ports** (ou *NAT/PAT*). Il faut en créer **deux** :

| Port externe | Port interne | Protocole | Vers l'appareil |
|---|---|---|---|
| **443** | **443** | **TCP** | l'ordinateur de Kino (son adresse IPv4) |
| **80** | **80** | **TCP** | l'ordinateur de Kino (son adresse IPv4) |

Où trouver ce réglage selon votre box (les noms de menus peuvent varier un peu selon le modèle) :

| Box | Page de réglages | Menu à chercher |
|---|---|---|
| **Orange** (Livebox) | http://192.168.1.1 — mot de passe : par défaut, les 8 premiers caractères de la clé Wi-Fi (sous la box) | **Réseau avancé** › **NAT/PAT** (et **DHCP** pour le point a) |
| **Free** (Freebox) | http://mafreebox.freebox.fr | **Paramètres de la Freebox** › **Gestion des ports** (et **DHCP** › *Baux statiques*) |
| **SFR** (box SFR) | http://192.168.1.1 | **Réseau** › **NAT / Translation de ports** |
| **Bouygues** (Bbox) | https://mabbox.bytel.fr | **Services de la box** › **Redirection de ports** (ou *NAT/PAT*) |
| Autre | En général http://192.168.1.1 ou http://192.168.0.1 | Cherchez « redirection de ports », « NAT » ou « port forwarding » |

> [!IMPORTANT]
> Certaines box (la **Bbox** notamment) utilisent elles-mêmes le port 443 pour leur **accès à distance**. Dans ce
> cas, c'est la page de connexion de la box qui s'affiche au lieu de Kino. Désactivez l'**accès à distance** (ou
> *administration à distance*) dans les réglages de la box, puis vérifiez la redirection du port 443.

> [!NOTE]
> **Abonnés Free :** certaines lignes Free partagent leur adresse Internet avec d'autres abonnés, ce qui empêche
> d'ouvrir les ports 80 et 443. Dans votre **espace abonné** sur free.fr, menu **Ma Freebox**, cliquez sur
> **Demander une adresse IP fixe V4 full-stack** (gratuit), puis redémarrez la Freebox une demi-heure plus tard.

#### e) Démarrer et vérifier

1. Dans PowerShell, depuis `C:\Kino\docker` :

   ```powershell
   docker compose up -d
   ```

   Si Windows demande d'autoriser Docker sur les réseaux, cliquez sur **Autoriser**.
2. Attendez **2 minutes** : Kino obtient tout seul son certificat (le cadenas).
3. **Testez depuis l'extérieur de la maison :** sur votre téléphone, **coupez le Wi-Fi** (pour passer en 4G/5G),
   puis ouvrez **`https://monkino.duckdns.org`** (avec votre nom). La page de connexion de Kino doit s'afficher,
   avec le cadenas 🔒. Connectez-vous.

✅ **C'est réussi si :** Kino s'ouvre sur le téléphone en 4G/5G, avec le cadenas.

> [!TIP]
> **À la maison**, continuez d'utiliser l'adresse habituelle (`http://192.168.1.20:8080`, avec votre adresse) :
> certaines box ne savent pas ouvrir leur propre adresse Internet depuis l'intérieur.

#### f) Limiter le débit vers l'extérieur (recommandé)

Un film envoyé tel quel peut dépasser ce que votre connexion envoie, ou ce que reçoit le téléphone de vos proches.
Ce réglage, à faire une seule fois, fait que Kino reconnaît ceux qui regardent depuis l'extérieur et réduit
pour eux la qualité si besoin. À la maison, rien ne change.

1. Dans Kino : **Administration** › **Réseau** › **Options avancées**, puis remplissez :
   - **Proxys de confiance** : `kino-web`
   - **Réseaux de ta maison** : `10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16`

   Cliquez sur **Enregistrer**.
2. **Administration** › **Général** › **Lecture hors de la maison** : indiquez **20** (une très bonne image en
   1080p), puis **Enregistrer**. Mettez moins si votre connexion envoie peu (ADSL : 2 ou 3).
3. Dans PowerShell : `docker restart kino` (Kino redémarre en une trentaine de secondes).

Vous pouvez aussi donner une limite différente à chaque personne : **Administration** › **Utilisateurs**.

Dans le lecteur, le bouton **Auto** (en bas à droite, à côté de *Audio et sous-titres*) permet à chacun de choisir
une qualité plus basse : **Haute** (1080p), **Moyenne** (720p) ou **Économie**, pratique en 4G. Le choix est
retenu sur l'appareil. **Auto** donne l'image d'origine du film, et le bouton le dit (par exemple **Auto · 4K**).

**Pour tout le monde, à la maison comme dehors** : **Administration** › **Lecture et conversion** › **Qualité
maximale de lecture** fixe l'image la plus fine que reçoit chaque lecteur : **Originale** (4K quand le film l'est),
**1080p** ou **720p**. Au-dessus, le serveur réduit l'image pendant la lecture. 1080p soulage la carte graphique
et suffit sur un écran qui n'est pas 4K.

**Envoyer le film sur la télé (Chromecast, Google TV) :** avec cette adresse sécurisée (`https://…`), le
lecteur affiche un bouton **Diffuser** (l'écran avec des ondes, en bas à droite) dans **Chrome**, sur ordinateur ou
sur téléphone Android, dès qu'un Chromecast ou une Google TV est allumé sur le même Wi-Fi. Choisissez la télé : le
film continue dessus, au même moment, et le lecteur sert de télécommande. Pour reprendre sur l'appareil, cliquez
à nouveau sur le bouton puis sur **Arrêter**. Google n'autorise cela **que** depuis l'adresse `https://` : à la
maison aussi, ouvrez Kino avec elle pour diffuser.

**Envoyer le film sur une Apple TV (AirPlay) :** sur iPhone, iPad ou Mac avec **Safari**, le lecteur affiche le
bouton **AirPlay** (un écran avec un triangle) dès qu'une Apple TV est allumée sur le même Wi-Fi. Choisissez-la :
le film continue dessus, au même moment. AirPlay fonctionne avec l'adresse habituelle comme avec l'adresse
`https://…`. Les sous-titres que le serveur incruste (DVD, Blu-ray) s'affichent sur la télé ; les sous-titres
texte (SRT) peuvent ne pas s'y afficher.

**Installer Kino comme une application (téléphone, tablette, ordinateur) :** ouvrez l'adresse `https://…` puis :

- **Android** (Chrome) : menu **⋮** › **Ajouter à l'écran d'accueil** › **Installer** ;
- **iPhone, iPad** (Safari) : bouton **Partager** › **Sur l'écran d'accueil** ;
- **ordinateur** (Chrome ou Edge) : l'icône **Installer** à droite de la barre d'adresse.

Kino apparaît alors avec son icône (le K doré de Kino) et s'ouvre en plein écran, sans barre de navigateur. Il n'y a
rien à mettre à jour : l'application affiche toujours la dernière version de Kino. Les navigateurs ne proposent
l'installation **que** depuis l'adresse `https://` : avec l'adresse de la maison (`http://192.168…:8080`), Kino
reste une simple page web. C'est aussi le cas pour
[emporter des films sans connexion](#emporter-des-films-sans-connexion-train-avion).

#### g) Inviter vos proches

1. Dans Kino : **Administration** › **Utilisateurs** › **Inviter quelqu'un**. Choisissez un modèle (Adulte,
   Enfant, Invité) et, si besoin, ajustez ses limites, puis **Créer le lien**.
2. Envoyez-lui le lien (**Copier le lien** ou **Partager…**). Une fois l'accès à distance réglé, le lien utilise
   votre adresse `https://monkino.duckdns.org` : il marche depuis chez la personne.
3. Elle ouvre le lien, choisit son nom et son mot de passe… et c'est tout. Le lien ne sert qu'une fois, pendant
   7 jours ; la liste des invitations dit qui l'a utilisé.

Vous pouvez aussi créer le compte vous-même (**Ajouter un utilisateur**) et envoyer l'adresse, le nom et le mot de
passe par deux moyens différents.

**Pour couper l'accès depuis l'extérieur :** retirez `;compose.remote.yaml` de la ligne `COMPOSE_FILE=` du
`.env`, enregistrez, puis dans PowerShell : `docker compose up -d --remove-orphans`.
Pour couper l'accès d'**une seule** personne : **Administration** › **Utilisateurs**, désactivez ou supprimez
son compte.

---

## En cas de problème

*Si Kino s'ouvre, commencez par **Administration** › **État du serveur** : il indique souvent ce qui cloche.*

| Ce que vous voyez | Ce qu'il faut faire |
|---|---|
| La page `http://localhost:8080` ne s'ouvre pas | Ouvrez Docker Desktop et attendez **Engine running** (vert). Puis, dans PowerShell ouvert dans `C:\Kino\docker` : `docker compose up -d`. Attendez une minute et rechargez la page (**F5**). |
| PowerShell dit que « docker » n'est pas reconnu | Docker Desktop n'est pas lancé, ou l'ordinateur n'a pas été redémarré après son installation. |
| PowerShell dit qu'il ne trouve pas `.env.example` ou `compose.yaml` | PowerShell n'est pas ouvert dans le bon dossier. Fermez-le et refaites l'étape 4.1 : la ligne doit se terminer par `C:\Kino\docker>`. |
| Docker parle de **virtualization** | Voir l'encadré « Virtualization support not detected » de l'étape 2. |
| Kino s'ouvre mais aucun film n'apparaît | Patientez (l'analyse peut prendre du temps). Sinon, vérifiez la ligne `KINO_MEDIA=` du `.env` (le bon chemin, avec des `/`) et que vos films sont bien dans le dossier `Film`. Après une correction : `docker compose up -d`. |
| Un film est mal reconnu (mauvaise affiche) | Renommez le fichier avec le titre exact et l'année entre parenthèses, puis **Administration** › **Médiathèques** › **Analyser toutes les médiathèques**. |
| L'écran de bienvenue de l'étape 6 n'apparaît plus | Il a été interrompu après la création du compte. Connectez-vous sur `http://localhost:8080`, puis ajoutez les bibliothèques dans **Administration** › **Médiathèques** › **Ajouter une médiathèque**. |
| Un autre écran de la maison n'accède pas à Kino | Vérifiez l'adresse (`ipconfig`, ligne Adresse IPv4), le **`:8080`** à la fin, et que les deux appareils sont sur la même box. Vérifiez aussi que vous avez cliqué sur **Autoriser** dans la fenêtre du pare-feu. |
| Kino ne s'ouvre pas depuis l'extérieur | Testez bien en 4G/5G, Wi-Fi coupé. Vérifiez les deux redirections (80 et 443) dans la box, et que l'adresse IPv4 de l'ordinateur n'a pas changé (`ipconfig`). Abonnés Free : voir l'encadré « adresse IP fixe V4 full-stack ». Dans PowerShell, `docker logs kino-caddy` et `docker logs kino-duckdns` donnent des indices (`KO` côté DuckDNS = jeton ou nom mal recopié). |
| Le navigateur parle d'un certificat ou d'une connexion « non sécurisée » | Attendez quelques minutes après le démarrage. Si ça dure, c'est que la box n'envoie pas encore les ports 80 et 443 à l'ordinateur de Kino. |
| Le bouton **Télécharger** n'apparaît pas sur un film | Ouvrez Kino avec son adresse `https://…` (pas `http://192.168…`) : les navigateurs ne gardent des films qu'avec elle. Vérifiez aussi que la fonction n'est pas coupée (**Administration** › **Fonctionnalités**) et que la personne a le droit **Télécharger** (**Administration** › **Utilisateurs**). |
| Un téléchargement s'est arrêté (« interrompu ») | Kino a été fermé ou l'appareil s'est mis en veille. Dans **Téléchargements**, appuyez sur **Réessayer** et gardez Kino ouvert jusqu'à la fin. |
| `docker compose up -d` s'arrête sur **dependency failed to start: container kino-vpn is unhealthy** | Le VPN met parfois une minute à se connecter, et Docker n'a pas attendu. Patientez une minute, puis relancez `docker compose up -d` : les services restés éteints démarrent. |
| Rien ne se télécharge (option demandes) | Le VPN ne se connecte sans doute pas. Dans PowerShell : `docker logs kino-vpn`. Si le texte parle de clé (*key*) ou d'authentification, refaites l'étape « b) Obtenir la clé du VPN » avec un **nouveau** jeton. |

**Toujours bloqué ?** Sur cette page GitHub, cliquez sur l'onglet **Issues** en haut, puis **New issue**
(il faut un compte GitHub gratuit). Décrivez l'étape où vous êtes, ce que vous avez fait et ce que vous voyez
(une capture d'écran aide beaucoup). ⚠️ **N'y collez jamais le contenu de votre fichier `.env`.**

---

## Le projet Kino

Kino est un logiciel **libre et gratuit**, construit à partir de [Jellyfin](https://jellyfin.org), autour d'une
idée : votre collection de films mérite un écrin beau, simple et qui vous appartient entièrement.

> **État :** en développement. Ça marche, mais des choses peuvent encore changer.

**Règle d'or :** Kino doit toujours rester **utilisable et intuitif pour le plus grand nombre** : aucune fonction
n'est ajoutée si elle complique la vie d'un utilisateur non technicien.

**Ce que Kino veut être :**
- **Une interface de cinéphile** : fiches de films riches, réalisateurs et filmographies, sagas, collections.
- **Un partage facile** : profils, contrôle parental, invitations simples, accès sécurisé pour la famille et les amis.
- **Une installation clé en main**, sur un PC, un NAS ou un serveur.
- **Partout** : d'abord le navigateur, puis Android / Google TV, puis d'autres appareils.
- **Compatible** : les applications Jellyfin existantes fonctionnent avec un serveur Kino.

**Toutes les fonctionnalités en bref :** [Kino en un coup d'œil](docs/FONCTIONNALITES.md).

**Pour les curieux et les développeurs** (en anglais) :
[guide technique complet](docs/TECHNICAL.md) · [guide technique Docker](docker/README.md) · [feuille de route](docs/ROADMAP.md) ·
[choix techniques](docs/DECISIONS.md) · [prototype d'interface](prototype/README.md)

**Licence :** [GNU GPL v2](LICENSE), comme Jellyfin. Kino n'est pas affilié au projet Jellyfin.
