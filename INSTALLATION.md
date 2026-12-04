# Installer Kino, pas à pas

Ce guide part de zéro : vous êtes sur la page GitHub de Kino et vous n'êtes pas informaticien.
Suivez les étapes dans l'ordre, sans en sauter. Comptez environ **30 minutes** pour l'installation de base,
et 30 minutes de plus si vous voulez les demandes de films (partie optionnelle, à la fin).

Le guide est écrit pour **Windows 10 ou 11**. Sur un NAS (Synology…), les étapes sont les mêmes, mais Docker
s'installe depuis le centre de paquets du NAS (voir [docker/README.md](docker/README.md)).

> 🇬🇧 English: the technical guide is [docker/README.md](docker/README.md).

---

## Ce qu'il vous faut

- Un PC sous Windows 10 ou 11 (64 bits), allumé quand vous voulez regarder vos films.
- Environ 20 Go d'espace libre pour les programmes.
- Vos films et séries, rangés dans un dossier (sur ce PC ou sur un disque branché dessus).

---

## Étape 1 — Télécharger Kino

1. Sur la page GitHub de Kino, cliquez sur le bouton vert **`<> Code`** (au-dessus de la liste des fichiers, à droite).
2. Dans le menu qui s'ouvre, cliquez sur **Download ZIP**. Un fichier `Kino-main.zip` arrive dans votre dossier
   *Téléchargements*.
3. Ouvrez votre dossier *Téléchargements*, faites un **clic droit** sur `Kino-main.zip`, puis **Extraire tout…**
4. Dans la fenêtre, remplacez le chemin proposé par `C:\` puis cliquez sur **Extraire**.
5. Ouvrez `C:\` dans l'Explorateur : vous y trouvez un dossier `Kino-main`. Renommez-le **`Kino`**
   (clic droit › Renommer).

✅ Vous avez maintenant un dossier `C:\Kino`, qui contient entre autres un dossier `docker`.

---

## Étape 2 — Installer Docker Desktop

Docker est le programme qui fait tourner Kino. Il est gratuit pour un usage personnel.

1. Allez sur https://www.docker.com/products/docker-desktop/ et cliquez sur **Download for Windows – AMD64**
   (prenez *ARM64* seulement si votre PC a un processeur Snapdragon).
2. Lancez le fichier téléchargé. Laissez cochée la case **Use WSL 2**, cliquez sur **OK** et patientez.
3. À la fin, cliquez sur **Close and restart** : le PC redémarre.
4. Après le redémarrage, Docker Desktop s'ouvre tout seul (sinon, lancez-le depuis le menu Démarrer).
   Lisez et acceptez ses conditions d'utilisation. Vous pouvez passer la création de compte
   (**Skip** ou **Continue without signing in**).
5. Si Windows propose d'installer ou de mettre à jour **WSL**, acceptez et laissez faire.
6. Dans les réglages de Docker Desktop (roue dentée › **General**), cochez
   **Start Docker Desktop when you sign in to your computer** : Kino redémarrera ainsi tout seul avec le PC.

✅ En bas à gauche de Docker Desktop, il est écrit **Engine running** (sur fond vert).

---

## Étape 3 — Ranger vos films

Kino lit vos films dans un seul dossier, appelé ici votre **bibliothèque**.
Par exemple `D:\Bibliotheque` (n'importe quel disque convient ; évitez seulement les accents dans le chemin).

Dans ce dossier, créez deux sous-dossiers, en respectant exactement ces noms :

```
D:\Bibliotheque
├── Film     ← un fichier ou un dossier par film
└── serie    ← un dossier par série, avec un dossier par saison
```

Exemples : `D:\Bibliotheque\Film\Le Samouraï (1967).mkv` et
`D:\Bibliotheque\serie\Kaamelott\Saison 01\Kaamelott S01E01.mkv`.

Mettre l'année entre parenthèses après le titre aide Kino à reconnaître le bon film.

---

## Étape 4 — Régler Kino (le fichier `.env`)

Le fichier `.env` contient vos réglages. Il reste sur votre PC : **ne l'envoyez jamais à personne**
et ne le publiez nulle part, car il contiendra plus tard des clés personnelles.

1. Dans l'Explorateur, ouvrez le dossier `C:\Kino\docker`.
2. Cliquez dans la **barre d'adresse** en haut de la fenêtre (là où est écrit le chemin), effacez tout, tapez
   `powershell` et appuyez sur **Entrée**. Une fenêtre bleue ou noire s'ouvre : c'est PowerShell, déjà placé dans
   le bon dossier.
3. Copiez cette ligne, collez-la dans PowerShell (clic droit pour coller) et appuyez sur **Entrée** :

   ```powershell
   Copy-Item .env.example .env
   ```

4. Puis celle-ci, qui ouvre le fichier dans le Bloc-notes :

   ```powershell
   notepad .env
   ```

5. Dans le Bloc-notes, trouvez la ligne `KINO_MEDIA=./media` et remplacez-la par le chemin de votre
   bibliothèque, **avec des `/` au lieu des `\`** :

   ```
   KINO_MEDIA=D:/Bibliotheque
   ```

6. Enregistrez (**Ctrl + S**) et fermez le Bloc-notes. Ne touchez pas au reste pour l'instant.

Gardez la fenêtre PowerShell ouverte pour l'étape suivante.

---

## Étape 5 — Démarrer Kino

Dans PowerShell (toujours dans `C:\Kino\docker`), tapez :

```powershell
docker compose up -d
```

La première fois, Docker télécharge les programmes : comptez quelques minutes, selon votre connexion.
C'est terminé quand toutes les lignes affichent **Started** ou **Running**.

> Si PowerShell répond que « docker » n'est pas reconnu, Docker Desktop n'est pas encore lancé :
> ouvrez-le, attendez **Engine running**, fermez PowerShell, puis rouvrez-le comme au point 2 de l'étape 4.

---

## Étape 6 — Créer votre compte et vos bibliothèques

Cette étape ne se fait qu'une fois. **Allez jusqu'au bout sans redémarrer le PC ni Docker.**

1. Ouvrez votre navigateur à l'adresse **http://localhost:8096**.
2. Choisissez la langue **Français**, puis **Suivant**.
3. Choisissez un **nom d'utilisateur** et un **mot de passe**, et notez-les : c'est le compte administrateur.
4. Ajoutez la bibliothèque des films :
   - cliquez sur **Ajouter une médiathèque** ;
   - type de contenu : **Films**, nom : **Films** ;
   - dans **Dossiers**, cliquez sur **+** et tapez **`/media/Film`** (à l'intérieur de Kino, votre bibliothèque
     s'appelle `/media`), puis **OK** ;
   - langue préférée : **Français**, pays : **France** ;
   - **OK**.
5. Recommencez pour les séries : type **Séries**, nom **Séries**, dossier **`/media/serie`**.
6. Cliquez sur **Suivant** jusqu'à la fin (langue : Français, pays : France ; laissez
   **Autoriser les connexions à distance** coché), puis **Terminer**.

Kino analyse alors vos films en arrière-plan : affiches et résumés apparaissent peu à peu (de quelques minutes
à une heure pour une grosse collection).

---

## Étape 7 — Ouvrir Kino

Ouvrez **http://localhost:8080** et connectez-vous avec le compte de l'étape 6. C'est votre Kino ! 🎬

Ajoutez cette adresse à vos favoris.

### Depuis un téléphone, une tablette ou une télé de la maison

1. Sur le PC, dans PowerShell, tapez `ipconfig` et repérez la ligne **Adresse IPv4**
   (par exemple `192.168.1.20`).
2. Sur l'autre appareil, connecté au même réseau (même box), ouvrez le navigateur à l'adresse
   **http://192.168.1.20:8080**, avec votre propre adresse.
3. Si Windows demande sur le PC s'il faut autoriser Docker sur les **réseaux privés**, répondez **Autoriser**.

### Inviter la famille

Dans Kino : **Administration › Utilisateurs**, créez un compte par personne.

---

## Mettre Kino à jour

1. Retéléchargez le ZIP (étape 1, points 1 à 3) et extrayez-le dans `C:\`.
2. Copiez tout le contenu du nouveau dossier `Kino-main` dans `C:\Kino` et, quand Windows le demande,
   choisissez **Remplacer les fichiers dans la destination**. Votre `.env` est conservé : il n'est pas dans le ZIP.
3. Ouvrez PowerShell dans `C:\Kino\docker` (étape 4, point 2), puis tapez ces deux commandes, l'une après l'autre :

   ```powershell
   docker compose pull
   ```

   ```powershell
   docker compose up -d
   ```

Vos comptes, vos bibliothèques et votre historique sont conservés.

## Arrêter Kino

Dans PowerShell, dans `C:\Kino\docker` :

```powershell
docker compose down
```

Pour le relancer : `docker compose up -d`. Rien n'est perdu.

---

## Options

Tout ce qui suit est facultatif. Kino fonctionne très bien sans.

### La clé Kino

Les options ci-dessous ont besoin d'une clé qui leur permet de parler à Kino. Une seule clé sert pour toutes.

1. Dans Kino : **Administration › Clés d'API** › **Nouvelle clé**. Comme nom, tapez **Kino**.
2. Cliquez sur **Copier**.
3. Ouvrez le `.env` (`notepad .env` dans PowerShell, depuis `C:\Kino\docker`) et collez la clé juste après
   `KINO_API_KEY=`, sans espace. Enregistrez.

### Les notes IMDb et Rotten Tomatoes

1. Créez une clé gratuite sur https://www.omdbapi.com/apikey.aspx (choisissez **FREE**, puis cliquez sur le lien
   reçu par e-mail).
2. Dans le `.env`, collez-la après `OMDB_API_KEY=`. Vérifiez que la clé Kino est bien en place (voir ci-dessus).
3. Facultatif, pour le score Rotten Tomatoes : connectez-vous sur https://mdblist.com, puis
   **Preferences › API**, créez une clé et collez-la après `MDBLIST_API_KEY=`.
4. Enregistrez, puis dans PowerShell : `docker compose up -d`.

Les notes arrivent petit à petit (environ 900 titres par jour). Le suivi est dans **Administration › Notes**.

### Une carte graphique NVIDIA

Elle rend la lecture bien plus fluide quand la vidéo doit être convertie (4K, HDR…).
Suivez les instructions en haut du fichier `docker/compose.nvidia.yaml`.

### Les demandes de films et séries

Avec cette option, vous et vos proches pouvez chercher un film ou une série qui n'est pas encore dans la
bibliothèque et le **demander**. L'administrateur choisit une source et valide : le téléchargement se fait tout
seul, puis le titre apparaît dans Kino, rangé au bon endroit.

> ⚖️ **Important :** ne téléchargez que ce que vous avez le droit de télécharger. Vous en êtes seul responsable.

Il vous faut en plus :

- un abonnement **NordVPN** : les téléchargements passent uniquement par le VPN (si le VPN tombe, tout s'arrête) ;
- un compte gratuit **TMDb**, pour la recherche de titres ;
- la clé Kino (voir « La clé Kino » ci-dessus).

#### 1. La clé TMDb

1. Créez un compte sur https://www.themoviedb.org et confirmez votre e-mail.
2. Allez sur https://www.themoviedb.org/settings/api, cliquez sur **Créer** › **Developer**, acceptez les conditions
   et remplissez le formulaire (usage personnel ; pour le site, vous pouvez mettre `http://localhost`).
3. Copiez la **Clé d'API** (la plus courte des deux).

#### 2. La clé du VPN (NordVPN)

1. Connectez-vous sur https://my.nordaccount.com, puis **NordVPN** › **Configuration manuelle**
   (*Manual setup*). Créez un **jeton d'accès** (*access token*) et copiez-le.
2. Dans PowerShell, collez la commande ci-dessous puis appuyez sur **Entrée**. Elle vous demande le jeton :
   collez-le et appuyez sur **Entrée**.

   ```powershell
   $jeton = Read-Host "Jeton NordVPN"; (Invoke-RestMethod -Uri "https://api.nordvpn.com/v1/users/services/credentials" -Headers @{ Authorization = "Basic " + [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("token:$jeton")) }).nordlynx_private_key
   ```

3. PowerShell affiche une longue suite de lettres et de chiffres, qui se termine souvent par `=` :
   c'est votre **clé WireGuard**. Sélectionnez-la à la souris, puis appuyez sur **Entrée** pour la copier.

#### 3. Tout mettre dans le `.env`

Ouvrez le `.env` (`notepad .env`) et :

1. collez la clé VPN après `KINO_VPN_WIREGUARD_KEY=` ;
2. collez la clé TMDb après `TMDB_API_KEY=` ;
3. vérifiez que la clé Kino est bien après `KINO_API_KEY=` ;
4. tout en bas du fichier, ajoutez cette ligne (si vous utilisez aussi la carte NVIDIA, ajoutez
   `;compose.nvidia.yaml` à la fin) :

   ```
   COMPOSE_FILE=compose.yaml;compose.downloads.yaml
   ```

5. Enregistrez, puis dans PowerShell :

   ```powershell
   docker compose up -d
   ```

Kino installe et relie lui-même le VPN, le programme de téléchargement et les programmes qui rangent films et
séries. Les fichiers téléchargés arrivent d'abord dans `Telechargements`, puis sont rangés dans `Film` ou dans
`serie\<Série>\Saison 01`…, sans prendre de place en double. Chaque téléchargement terminé reste partagé
pendant 2 jours, puis il est arrêté et nettoyé automatiquement.

#### 4. Ajouter des sites de recherche (Prowlarr)

C'est le seul réglage à faire à la main.

1. Ouvrez **http://localhost:9696** (cette page ne s'ouvre que sur le PC de Kino).
2. À la première visite, Prowlarr demande de choisir une connexion : prenez **Forms (Login Page)**, choisissez
   un nom d'utilisateur et un mot de passe (à noter), puis **Save**.
3. Cliquez sur **Indexers** › **Add Indexer**, cherchez le site que vous voulez utiliser, cliquez dessus,
   remplissez ce qu'il demande, puis **Test** et **Save**. Recommencez pour chaque site.

Kino transmet ces sites tout seul au reste. Rien d'autre à régler.

#### 5. Utiliser les demandes

- **Pour tout le monde :** dans Kino, cherchez un titre absent de la bibliothèque, ouvrez-le et cliquez sur
  **Demander le téléchargement**. La page **Mes demandes** montre où en est chaque demande.
- **Pour l'administrateur :** un chiffre apparaît dans le menu quand une demande attend.
  Dans **Administration › Demandes**, ouvrez-la : Kino propose les sources, la meilleure en premier, avec la langue
  et la qualité expliquées en français. Choisissez-en une et validez (ou refusez, avec un mot pour la personne).
- **Catégories :** dans **Administration › Catégories**, vous pouvez créer vos propres rayons (par exemple
  « Manga » pour l'animation japonaise). Kino crée les dossiers et les bibliothèques, et y range les titres
  qui correspondent.

---

## En cas de problème

| Ce que vous voyez | Ce qu'il faut faire |
|---|---|
| La page http://localhost:8080 ne s'ouvre pas | Ouvrez Docker Desktop et attendez **Engine running**. Puis `docker compose up -d` dans `C:\Kino\docker`. |
| « docker » n'est pas reconnu | Docker Desktop n'est pas lancé, ou il faut redémarrer le PC après son installation. |
| Kino s'ouvre mais aucun film n'apparaît | Vérifiez `KINO_MEDIA` dans le `.env` (avec des `/`) et que vos films sont bien dans le sous-dossier `Film`. Après une correction : `docker compose up -d`. |
| L'assistant de l'étape 6 ne réapparaît plus | Normal s'il a été interrompu après la création du compte : connectez-vous sur http://localhost:8080, puis ajoutez les bibliothèques dans **Administration › Médiathèques**. |
| Rien ne se télécharge | Le VPN ne se connecte pas. Tapez `docker logs kino-vpn` : si le message parle de clé, refaites « La clé du VPN » avec un **nouveau** jeton. |
| Un appareil de la maison n'accède pas à Kino | Vérifiez l'adresse IPv4 du PC (`ipconfig`) et que le PC et l'appareil sont sur le même réseau. |

Toujours bloqué ? Ouvrez une demande dans l'onglet **Issues** de la page GitHub de Kino, en décrivant ce que
vous avez fait et ce que vous voyez. **N'y collez jamais le contenu de votre `.env`.**
