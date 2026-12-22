# PJPoche : notes pour les développeurs

Pour jouer, ce fichier est inutile : voyez le [README](README.md) et le [guide](https://gilforge.github.io/pjpoche/).

## Comment ça marche

```
Téléphone ──Wi-Fi──▶ PJPoche.exe (PC) ──▶ Extension du navigateur ──▶ chat Roll20 ──▶ fiche
          ◀──────── accusé de réception (ok / erreur) ◀──────────────────────┘
```

Roll20 n'a pas d'API externe : l'extension **tape les commandes dans le chat** de l'onglet Roll20,
comme le ferait le joueur. Tout ce que le téléphone peut faire, on peut donc aussi le faire à la main dans le chat.

## Contenu

| Dossier | Rôle |
|---|---|
| `application/` | **PJPoche.exe**, le programme Windows (Rust) : relais et fenêtre avec le QR code. `construire.bat` le fabrique |
| `docs/` | Guide pour les joueurs : `index.html` en français, `en.html` en anglais |
| `relais/` | Le même relais en Node.js, pratique pour développer (la page est relue à chaque chargement), et les tests |
| `relais/public/` | La page téléphone, embarquée dans PJPoche.exe |
| `extension/` | Extension pour Chrome, Edge, Brave ou Opera, à installer sur le PC où Roll20 est ouvert |
| `outils/maquette-roll20.html` | Fausse page de chat pour tester l'extension hors Roll20 |
| `demarrer.bat` | Lance le relais Node.js par double-clic |

La clé du QR code et les réglages sont dans `%LOCALAPPDATA%\PJPoche`. PJPoche écrit l'extension dans `Documents\PJPoche\extension`.

## Développer avec Node.js

Le relais existe en deux versions qui font la même chose : celle de `PJPoche.exe`, en Rust, et celle de `relais/`, en Node.js.
La seconde sert à essayer une modification sans refabriquer l'exécutable, et à lancer les tests. Les joueurs n'en ont pas besoin.

1. **Node.js 20 ou plus**, puis dans `relais/` : `npm install` et `npm start` (si PowerShell refuse `npm`, tapez `npm.cmd`), ou `demarrer.bat`.
   PJPoche.exe doit être fermé : les deux utilisent le port 8787.
2. Chargez le dossier `extension/` du dépôt dans le navigateur, à la place de celui écrit par PJPoche.
3. La clé est dans `relais/.cle` : supprimez ce fichier pour en créer une nouvelle.

## Langues

`relais/public/langue.js` contient l'anglais de la page téléphone et de la fenêtre du PC. Le texte français sert de clé, et la
traduction ne se fait qu'à l'affichage. Le relais et l'extension envoient leurs erreurs en français : le téléphone les traduit.
- Téléphone : la langue du téléphone, puis le choix fait dans les Réglages.
- Fenêtre du PC : la langue de Windows, puis le choix fait en haut à droite. La barre des fiches, dans Roll20, suit ce choix
  en 20 secondes environ. Avec le relais Node.js, c'est la variable `LANGUE` (`fr` ou `en`).
- Les textes de la barre sont dans `extension/roll20.js`.

## Plusieurs joueurs sur le même PC

Chaque joueur scanne le même QR code, puis choisit son personnage sur son téléphone.
- **Toutes les fiches doivent être ouvertes** dans Roll20 sur le PC, mais pas forcément visibles : une barre en bas de la page
  porte le nom de chaque fiche ouverte. « Tout ranger » les décale hors de l'écran sans les fermer ; un clic sur un nom
  affiche cette fiche seule, un second clic la range.
- Un téléphone ne reçoit que la fiche de son personnage, et n'écrit que dans celle-ci.
  Si elle est fermée, il garde les dernières valeurs et l'indique en haut ; il ne passe jamais à une autre fiche.
- Si deux joueurs lancent un jet en même temps, les jets partent l'un après l'autre, chacun au bon nom.
- **Qui lance ?** À chaque jet, une étiquette s'affiche 7 secondes en haut de la page Roll20 : le nom du personnage,
  dans sa couleur, et ce qu'il lance (« Thorin — Épée courte : Dégâts »). Elle n'est visible que sur ce PC ;
  les joueurs à distance voient le nom dans le chat. Les couleurs sont attribuées dans l'ordre des premiers jets et
  repartent de zéro après un F5. Une commande libre n'est pas annoncée, car elle peut être un chuchotement.
- Pour changer : Réglages → **Changer de personnage**.
- Deux personnages portant exactement le même nom ne peuvent pas être distingués.

Le journal, dans les Réglages, dit, pour chaque action, si elle est **partie dans le chat** ou pourquoi elle n'a pas pu partir.
Attention : « parti dans le chat » ne garantit pas que la commande a marché. Roll20 ignore sans rien dire
une commande `!` inconnue, et affiche les erreurs de fiche (bouton mal nommé…) dans son chat, pas sur le téléphone.

## L'onglet Principal

Le premier onglet résume le personnage, lu sur sa fiche : nom, **PV** (avec les PV temporaires), **CA**,
**initiative**, **vitesse**, et les six **caractéristiques** (modificateur en gros, valeur en petit).
- Les PV passent en orange sous la moitié, en rouge sous le quart.
- Toucher l'initiative ou une caractéristique lance le jet correspondant de la fiche.
- **Dés de vie** et **Sauvegarde contre la mort** lancent les jets de la fiche.
- Dégâts, Soins et « Fixer à » modifient les PV (voir plus bas).
- Le résumé se relit tout seul toutes les 10 secondes, tant que la page est affichée sur le téléphone
  **et que la fiche reste ouverte sur le PC**. Fiche fermée : les dernières valeurs lues restent affichées, avec leur heure.

Si une valeur manque (tiret), la fiche nomme sans doute l'attribut autrement : la liste des attributs
trouvés s'affiche dans Réglages, joignez-la à une issue.

## Les autres onglets

L'extension relève tous les textes cliquables de la fiche, et le téléphone les range en onglets :
Attaques, Sorts (par niveau), Sauvegardes, Compétences, Capacités, Inventaire, Divers.
Le champ de recherche, à côté du nom, cherche dans tous les onglets à la fois ; le ✕ le vide.
Les caractéristiques sont dans l'onglet Principal.

Une arme ou un sort forme **une seule carte** : le gros bouton lance l'attaque ou le sort, et les petits boutons
en dessous donnent les jets annexes que la fiche garde cachés (Dégâts, Critique, Dégâts 2).

**Sorts** : quand un sort fait des dégâts (ou des soins), sa carte porte le même bouton **Dégâts** que les armes, et
**Critique** s'il demande un jet d'attaque. La fiche range ces jets sur une « attaque » qu'elle crée pour le sort :
si le bouton manque, vérifiez dans la fiche que le sort est réglé sur *Output : Attack*.
Un sort améliorable montre aussi **− Niv. 1 +**, jusqu'au plus haut niveau d'emplacements du personnage. Le niveau vaut
pour le sort et pour ses dégâts, et reste réglé jusqu'à ce qu'on le change. Roll20 pose alors sa question
« Cast at what level? » sur le PC, et l'extension y répond toute seule. Les emplacements dépensés ne sont pas décomptés.

Les autres boutons techniques de la fiche, dont le rôle n'est pas reconnu, n'apparaissent qu'en cochant **Afficher aussi les boutons cachés** dans les Réglages.
Ils portent alors leur nom technique (`attack_ammo`…).
Chaque bouton envoie au chat l'appel exact du bouton de la fiche, par exemple
`%{Thorin|repeating_attack_-Abc123_attack}`. Le jet est donc celui de la fiche elle-même.
La liste est mémorisée sur le téléphone : à relire (Réglages) après un changement de fiche (nouvelle attaque, nouveau sort).

Par défaut, les boutons masqués hors listes, comme la partie PNJ de la fiche, ne sont pas affichés.
La même case les affiche.

## Modifier les points de vie

L'extension écrit dans le champ PV de la fiche ouverte sur le PC, comme une saisie à la main.
Aucun script Mod n'est nécessaire, mais **la fiche doit être ouverte**.

| Bouton | Effet |
|---|---|
| Dégâts 5 | Retire 5 PV, d'abord sur les PV temporaires, sans descendre sous 0 |
| Soins 5 | Rend 5 PV, sans dépasser le maximum |
| Fixer à 12 | Remplace les PV actuels par 12 (correction, repos long…) |

## Lanceur de dés

L'onglet au dé à 20 faces : choisir le dé, puis le nombre de dés, puis un modificateur (+ ou −, de 1 à 20).
« Lancer » est utilisable dès que le dé est choisi.
« ↶ Retirer … » annule le dernier choix : le modificateur, puis le nombre de dés, puis le dé.

## Aspect

Réglages → Aspect : **Papier** (encre sur papier) ou **Sombre** (craie sur ardoise).
Les traits sont dessinés par `outils/generer-croquis.py`, qui écrit `relais/public/croquis.css`.
L'écriture manuscrite est celle du téléphone : elle varie d'un modèle à l'autre.

## Dépannage

| Symptôme | Piste |
|---|---|
| Voyant **Relais** rouge | Le relais ne tourne pas, le téléphone n'est pas sur le même Wi-Fi, ou le pare-feu Windows bloque (réseau public ?) |
| Voyant **Extension** rouge | Badge de l'extension sur `OFF` : PJPoche est fermé. Rechargez l'extension dans `chrome://extensions` |
| Dégâts / Soins : « la fiche de … n'est pas ouverte » | Ouvrez la fiche du personnage dans Roll20 sur le PC, dans la page |
| Jet « parti dans le chat », mais rien ou une erreur dans Roll20 | La commande `%{…}` ne correspond plus à la fiche : relisez la fiche depuis le téléphone |
| « aucun bouton trouvé » | La fiche n'est pas ouverte sur le PC, ou Roll20 la construit autrement que prévu : le détail s'affiche dans Réglages, joignez-le à une issue |
| Message « …turn tracker, but no valid token was selected! » | Jet d'initiative sans jeton sélectionné sur la carte du PC. Le jet est bon, seul l'ajout automatique à l'ordre de tour échoue |
| « script absent de l'onglet Roll20 » | Rechargez la page Roll20 (F5) |
| « Le relais du PC est une ancienne version » | Fermez PJPoche, ouvrez la dernière version, rechargez la page du téléphone |
| « zone de chat introuvable » ou « pas envoyé » | Roll20 a une structure de page différente de celle prévue. Touchez **Diagnostic de la page Roll20** dans les Réglages et joignez le résultat à une issue (il peut contenir des noms de personnages) |
| Le jet part mais au nom du joueur | Normal si le nom du personnage ne correspond pas exactement à une entrée de la liste « Parler en tant que » |

Journaux utiles :
- **Relais** : la fenêtre où tourne `npm start` (PJPoche.exe ne tient pas de journal).
- **Extension** : `chrome://extensions` → PJPoche → « service worker » → Console.
- **Page Roll20** : F12 → Console.

## Tester sans Roll20

```powershell
npm test
```
Lancé depuis `relais/`, ce test vérifie le relais de bout en bout, avec une fausse extension et un faux téléphone.

`outils/maquette-roll20.html` imite le chat Roll20 « classique » pour tester l'injection.
Servez le dossier du projet (par exemple `python -m http.server 8798 --bind 127.0.0.1`), ouvrez la maquette,
avec `?deux&iframe&bureau` pour deux fiches flottantes sur un plan,
puis appelez `__pjpoche.envoyerDansChat("/r 1d20", "Thorin")` dans la console.
**Seule une vraie partie confirme les sélecteurs.**

## Fabriquer PJPoche.exe

Il faut Rust et les « Build Tools » C++ de Visual Studio, puis : `application\construire.bat`. Le fichier `PJPoche.exe` arrive à la racine.
La page téléphone et l'extension sont embarquées dedans : refaites-le après toute modification de `relais/public/` ou `extension/`.
Le même jeu de tests vérifie les deux relais ; pour l'exécutable, depuis `relais/` : `$env:EXE="..\PJPoche.exe"; npm.cmd test`.

## Limites techniques

- Le résultat des jets s'affiche dans Roll20, pas sur le téléphone.
- Une seule extension à la fois. Un seul personnage par téléphone, et rien n'empêche un joueur de choisir celui d'un autre.
- Le relais n'est joignable que sur le réseau local. Un joueur à distance ne peut pas y connecter son téléphone.
- Tout repose sur la structure de la page Roll20, qui n'est pas documentée et peut changer.
