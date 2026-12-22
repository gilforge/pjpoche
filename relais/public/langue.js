// Français / anglais, pour la page téléphone et la fenêtre du PC.
// Le texte français sert de clé ; on ne traduit qu'à l'affichage : les noms d'onglets,
// de sections et de rôles restent en français dans la logique.
"use strict";

const EN = {
  // Page téléphone
  "Chercher…": "Search…",
  "Chercher dans la fiche": "Search the sheet",
  "Vider la recherche": "Clear search",
  "Commande libre": "Custom command",
  "/r 1d20+5 ou %{$perso|…}": "/r 1d20+5 or %{$perso|…}",
  "Envoyer": "Send",
  "Réglages": "Settings",
  "Personnage": "Character",
  "Relire la fiche": "Reload sheet",
  "Changer de personnage": "Change character",
  "La fiche doit être ouverte dans Roll20 sur le PC. À relire si elle change (nouvelle arme, nouveau sort…).":
    "The sheet must be open in Roll20 on the PC. Reload it when it changes (new weapon, new spell…).",
  "Aspect": "Appearance",
  "Papier": "Paper",
  "Sombre": "Dark",
  "Afficher aussi les boutons cachés de la fiche": "Also show the sheet's hidden buttons",
  "Liaison": "Connection",
  "Relais": "Relay",
  "Extension": "Extension",
  "Journal": "Log",
  "Diagnostic de la page Roll20": "Roll20 page diagnostics",
  "Diagnostic": "Diagnostics",

  "Principal": "Main",
  "Attaques": "Attacks",
  "Sorts": "Spells",
  "Sauvegardes": "Saves",
  "Compétences": "Skills",
  "Capacités": "Features",
  "Inventaire": "Inventory",
  "Divers": "Other",
  "PNJ": "NPC",
  "Dés": "Dice",
  "Lanceur de dés": "Dice roller",
  "Attaque": "Attack",
  "Lancer": "Cast",
  "Dégâts": "Damage",
  "Critique": "Critical",
  "Soins": "Heal",
  "Fixer à": "Set to",
  "Sauvegarde : {nom}": "Saving throw: {nom}",
  "{nom} : {jet}": "{nom}: {jet}",
  "Niv. {n}": "Lvl {n}",
  "Niveau inférieur": "Lower level",
  "Niveau supérieur": "Higher level",

  "PV": "HP",
  "CA": "AC",
  "Initiative": "Initiative",
  "Vitesse": "Speed",
  "FOR": "STR", "DEX": "DEX", "CON": "CON", "INT": "INT", "SAG": "WIS", "CHA": "CHA",
  "Force": "Strength",
  "Dextérité": "Dexterity",
  "Constitution": "Constitution",
  "Intelligence": "Intelligence",
  "Sagesse": "Wisdom",
  "Charisme": "Charisma",
  "+{n} temp.": "+{n} temp.",
  "Dés de vie": "Hit dice",
  "Sauvegarde contre la mort": "Death save",
  "Touchez l'initiative ou une caractéristique pour lancer le jet. Pour modifier les PV, la fiche doit être ouverte sur le PC.":
    "Tap initiative or an ability to roll it. To change HP, the sheet must be open on the PC.",
  "Résumé indisponible : relisez la fiche depuis les Réglages (fiche ouverte sur le PC).":
    "Summary unavailable: reload the sheet from Settings (sheet open on the PC).",
  "Valeurs introuvables sur la fiche : {liste} (détails dans Réglages).":
    "Values not found on the sheet: {liste} (details in Settings).",
  "Aucun bouton ne correspond.": "No matching button.",
  "Fiche lue à {heure}.": "Sheet read at {heure}.",
  "Valeurs à jour à {heure}.": "Values updated at {heure}.",
  "pas encore choisi": "not chosen yet",

  "Quel est votre personnage ?": "Who is your character?",
  "Fiches ouvertes sur le PC :": "Sheets open on the PC:",
  "Ouvrez votre fiche dans Roll20 sur le PC (dans la page, pas dans une fenêtre à part) : elle apparaîtra ici.":
    "Open your sheet in Roll20 on the PC (in the page, not in a separate window): it will appear here.",
  "La fiche de {perso} n'est pas ouverte sur le PC.": "{perso}'s sheet is not open on the PC.",
  "Actualiser": "Refresh",
  "Garder {perso}": "Keep {perso}",

  "Dé": "Die",
  "Nombre de dés": "Number of dice",
  "Modificateur": "Modifier",
  "1 dé": "1 die",
  "{n} dés": "{n} dice",
  "↶ Retirer {etape}": "↶ Undo {etape}",
  "Lancer {formule}": "Roll {formule}",

  "Clé manquante : ouvrez la page avec le lien ou le QR code affiché par le relais.":
    "Missing key: open this page with the link or QR code shown by PJPoche.",
  "Le relais du PC est une ancienne version : fermez-le, relancez PJPoche, puis rechargez cette page.":
    "The PC is running an old version: close it, start PJPoche again, then reload this page.",
  "Relais déconnecté": "Relay disconnected",
  "Extension déconnectée": "Extension disconnected",
  "Fiche de {perso} fermée sur le PC : valeurs figées": "{perso}'s sheet is closed on the PC: values frozen",
  "connexion au relais perdue": "connection to the relay lost",
  "relais non connecté": "relay not connected",
  "{avant} → {apres} PV sur la fiche": "{avant} → {apres} HP on the sheet",
  "parti dans le chat, mais Roll20 n'a pas demandé le niveau : rien n'est ajouté pour le niveau {n}":
    "sent to the chat, but Roll20 did not ask for the level: nothing is added for level {n}",
  "diagnostic reçu": "diagnostics received",
  "parti dans le chat — vérifiez le résultat dans Roll20": "sent to the chat — check the result in Roll20",
  "échec": "failed",
  "Choisissez d'abord votre personnage.": "Choose your character first.",
  "rechargez l'extension dans chrome://extensions, puis Roll20 (F5)": "reload the extension in chrome://extensions, then Roll20 (F5)",
  "ignoré": "ignored",
  "fiche fermée": "sheet closed",
  "{n} boutons lus": "{n} buttons read",
  "cette fiche n'est pas ouverte": "this sheet is not open",
  "1 fiche ouverte": "1 sheet open",
  "{n} fiches ouvertes": "{n} sheets open",
  "aucune fiche ouverte sur le PC": "no sheet open on the PC",
  "Fiche de {perso}": "{perso}'s sheet",
  "Fiches ouvertes": "Open sheets",
  "Boutons lus, mais pas les PV ni les caractéristiques : voir le détail dans Réglages.":
    "Buttons read, but not HP or abilities: see details in Settings.",
  "Indiquez un nombre de PV.": "Enter a number of HP.",
  "Dégâts {n}": "Damage {n}",
  "Soins {n}": "Heal {n}",
  "PV mis à {n}": "HP set to {n}",

  // Fenêtre du PC
  "Scannez avec le téléphone": "Scan with your phone",
  "Le téléphone doit être sur le même Wi-Fi que ce PC. Si Windows le demande, autorisez PJPoche sur les réseaux privés.":
    "The phone must be on the same Wi-Fi as this PC. If Windows asks, allow PJPoche on private networks.",
  "Navigateur": "Browser",
  "Ouvrir Roll20": "Open Roll20",
  "Ouvrez votre partie, puis la fiche de chaque joueur dans la page.": "Open your game, then each player's sheet inside the page.",
  "Installer l'extension": "Install the extension",
  "Nouveau QR code": "New QR code",
  "Installer l'extension, une seule fois": "Install the extension, only once",
  "Elle relie Roll20 à PJPoche.": "It connects Roll20 to PJPoche.",
  "Déjà installée ?": "Already installed?",
  "Ouvrez votre navigateur et patientez 30 secondes.": "Open your browser and wait 30 seconds.",
  "Collez cette adresse dans votre navigateur :": "Paste this address into your browser:",
  "Copier l'adresse": "Copy address",
  "Activez le": "Turn on",
  "Mode développeur": "Developer mode",
  "sur cette page.": "on that page.",
  "Cliquez sur": "Click",
  "Charger l'extension non empaquetée": "Load unpacked",
  "et choisissez ce dossier :": "and choose this folder:",
  "Copier le dossier": "Copy folder",
  "Si votre partie Roll20 était ouverte, rechargez-la avec F5.": "If your Roll20 game was open, reload it with F5.",
  "En attente de l'extension… Cette page se fermera toute seule.": "Waiting for the extension… This page will close by itself.",
  "Ne supprimez pas ce dossier : le navigateur s'en sert à chaque démarrage.": "Do not delete this folder: the browser uses it every time it starts.",
  "Retour": "Back",
  "PJPoche tourne déjà, ou un autre programme occupe sa place. Fermez l'autre fenêtre : celle-ci prendra le relais.":
    "PJPoche is already running, or another program is using its port. Close the other window: this one will take over.",
  "Ce PC n'est relié à aucun réseau : connectez-le au Wi-Fi.": "This PC is not on any network: connect it to Wi-Fi.",
  "Aucun navigateur compatible trouvé. Installez Chrome, Edge, Brave ou Opera.":
    "No compatible browser found. Install Chrome, Edge, Brave or Opera.",
  "Extension reliée": "Extension connected",
  "Extension absente": "Extension missing",
  "Aucun téléphone": "No phone",
  "1 téléphone": "1 phone",
  "{n} téléphones": "{n} phones",
  "Créer un nouveau QR code ? Tous les téléphones devront le scanner à nouveau.":
    "Create a new QR code? Every phone will have to scan it again.",
  "Copié": "Copied",
  "Faites Ctrl+C": "Press Ctrl+C",
};

/** Textes venus d'ailleurs (relais, extension, PJPoche.exe), toujours envoyés en français. */
const EN_RECUS = {
  "Sorts mineurs": "Cantrips",
  "Sorts niv. {n}": "Level {n} spells",
  "Ressources": "Resources",
  "Actions PNJ": "NPC actions",
  "Actions légendaires PNJ": "NPC legendary actions",
  "Réactions PNJ": "NPC reactions",
  "Traits PNJ": "NPC traits",

  "action absente": "missing action",
  "texte vide": "empty text",
  "texte trop long (2000 caractères max)": "text too long (2000 characters max)",
  "niveau de sort invalide": "invalid spell level",
  "nom du personnage manquant": "missing character name",
  "opération sur les PV inconnue": "unknown HP operation",
  "nombre de PV invalide": "invalid number of HP",
  "genre d'action inconnu : {detail}": "unknown action: {detail}",
  "extension non connectée (Roll20 est-il ouvert sur le PC ?)": "extension not connected (is Roll20 open on the PC?)",
  "pas de réponse de l'extension (délai dépassé)": "no answer from the extension (timed out)",

  "aucun onglet Roll20 (app.roll20.net/editor) ouvert": "no Roll20 tab (app.roll20.net/editor) open",
  "l'onglet Roll20 n'a pas répondu": "the Roll20 tab did not answer",
  "script absent de l'onglet Roll20 : rechargez la page Roll20 (F5) après avoir installé l'extension":
    "script missing from the Roll20 tab: reload the Roll20 page (F5) after installing the extension",
  "zone de chat introuvable": "chat box not found",
  "Roll20 ne propose pas le niveau {n} : répondez à sa question sur le PC": "Roll20 does not offer level {n}: answer its question on the PC",
  "texte écrit mais pas envoyé (clic sur le bouton sans effet)": "text typed but not sent (clicking the button did nothing)",
  "texte écrit mais pas envoyé (touche Entrée sans effet)": "text typed but not sent (the Enter key did nothing)",
  "ouvrez la fiche du personnage dans Roll20 sur le PC": "open the character's sheet in Roll20 on the PC",
  "la fiche de {perso} n'est pas ouverte sur le PC": "{perso}'s sheet is not open on the PC",
  "champ des PV introuvable ou non modifiable sur la fiche": "HP field not found or not editable on the sheet",
  "les PV actuels de la fiche sont vides": "the sheet's current HP is empty",
  "la fiche affiche {lu} PV au lieu de {voulu}": "the sheet shows {lu} HP instead of {voulu}",
  "écriture des PV impossible : {detail}": "could not write HP: {detail}",
  "lecture de la fiche impossible : {detail}": "could not read the sheet: {detail}",
  "exception : {detail}": "exception: {detail}",

  "Le navigateur ne s'ouvre pas : {detail}": "The browser does not open: {detail}",
  "Impossible d'écrire le dossier de l'extension : {detail}": "Could not write the extension folder: {detail}",
};

let langue = "fr";

const remplir = (modele, valeurs) => modele.replace(/\{(\w+)\}/g, (m, nom) => (nom in valeurs ? valeurs[nom] : m));

/** Le texte dans la langue choisie ; {nom} y est remplacé par valeurs.nom. */
function t(modele, valeurs = {}) {
  return remplir((langue === "en" && (EN[modele] ?? EN_RECUS[modele])) || modele, valeurs);
}

const MODELES_RECUS = Object.keys(EN_RECUS)
  .filter((m) => m.includes("{"))
  .map((modele) => {
    const morceaux = modele.split(/\{\w+\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return { modele, noms: [...modele.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), motif: new RegExp(`^${morceaux.join("([^]+)")}$`) };
  });

/** Traduit un texte reçu tout fait en français ; inconnu, il est rendu tel quel. */
function traduire(texte) {
  if (langue !== "en" || !texte) return texte;
  if (EN_RECUS[texte] || EN[texte]) return EN_RECUS[texte] || EN[texte];
  for (const { modele, noms, motif } of MODELES_RECUS) {
    const m = texte.match(motif);
    if (m) return t(modele, Object.fromEntries(noms.map((nom, i) => [nom, m[i + 1]])));
  }
  return texte;
}

/** Les textes écrits dans le HTML : relevés une fois, avec leur français d'origine. */
let textesFixes = null;

function releverTextes() {
  const releve = [];
  const noter = (francais, ecrire) => {
    const cle = francais.replace(/\s+/g, " ").trim();
    if (EN[cle]) releve.push(() => ecrire(langue === "en" ? francais.match(/^\s*/)[0] + EN[cle] + francais.match(/\s*$/)[0] : francais));
  };
  const noeuds = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (noeuds.nextNode()) {
    const n = noeuds.currentNode;
    if (!n.parentElement.closest("script, style")) noter(n.data, (texte) => (n.data = texte));
  }
  for (const attribut of ["placeholder", "aria-label"]) {
    for (const el of document.querySelectorAll(`[${attribut}]`)) {
      noter(el.getAttribute(attribut), (texte) => el.setAttribute(attribut, texte));
    }
  }
  return releve;
}

/** Applique la langue aux textes fixes et aux boutons de choix ; le reste se redessine avec t(). */
function changerLangue(choisie) {
  langue = choisie === "en" ? "en" : "fr";
  document.documentElement.lang = langue;
  textesFixes ??= releverTextes();
  for (const appliquer of textesFixes) appliquer();
  for (const b of document.querySelectorAll("[data-langue]")) b.setAttribute("aria-pressed", String(b.dataset.langue === langue));
}
