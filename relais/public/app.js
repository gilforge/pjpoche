// Page téléphone : envoie des actions au relais et affiche les accusés de réception.
"use strict";

const STOCKAGE = {
  cle: "r20c.cle",
  perso: "r20c.perso",
  fiche: "r20c.fiche",
  onglet: "r20c.onglet",
  resume: "r20c.resume",
  theme: "r20c.theme",
  langue: "r20c.langue",
};

const $ = (id) => document.getElementById(id);

const localeHeure = () => (langue === "en" ? "en-GB" : "fr-FR"); // sur 24 heures dans les deux cas

// ------------------------------------------------------------
// Clé d'accès : lue dans l'URL (QR code), puis mémorisée
// ------------------------------------------------------------

const cleUrl = new URLSearchParams(location.search).get("cle");
if (cleUrl) localStorage.setItem(STOCKAGE.cle, cleUrl);
const CLE = cleUrl || localStorage.getItem(STOCKAGE.cle) || "";

// ------------------------------------------------------------
// Connexion au relais
// ------------------------------------------------------------

let ws = null;
let delaiReconnexion = 1000;
let extensionConnectee = false;

/** Le personnage de CE téléphone : choisi une fois par le joueur, jamais deviné. */
let monPerso = localStorage.getItem(STOCKAGE.perso) || "";
let ficheFermee = false;
const enAttente = new Map(); // id → { bouton, ligne }

function connecter() {
  if (!CLE) {
    journaliser(t("Clé manquante : ouvrez la page avec le lien ou le QR code affiché par le relais."), "ko");
    return;
  }
  const protocole = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${protocole}://${location.host}/telephone?cle=${encodeURIComponent(CLE)}`);

  ws.onopen = () => {
    delaiReconnexion = 1000;
    voyant("voyant-relais", true);
  };

  ws.onmessage = (evenement) => {
    let msg;
    try {
      msg = JSON.parse(evenement.data);
    } catch {
      return;
    }
    if (msg.type === "etat") {
      const vientDArriver = Boolean(msg.pont) && !extensionConnectee;
      extensionConnectee = Boolean(msg.pont);
      voyant("voyant-pont", msg.pont);
      verifierVersion(msg.version);
      if (vientDArriver) lireFiche(monPerso, { silencieux: true });
    }
    if (msg.type === "ack") recevoirAck(msg);
  };

  ws.onclose = () => {
    ws = null;
    voyant("voyant-relais", false);
    voyant("voyant-pont", false);
    extensionConnectee = false;
    for (const [id, attente] of enAttente) {
      if (!attente.silencieux) terminer(attente, false, t("connexion au relais perdue"));
      enAttente.delete(id);
    }
    setTimeout(connecter, delaiReconnexion);
    delaiReconnexion = Math.min(delaiReconnexion * 2, 15000);
  };
}

/** Doit valoir VERSION_PROTOCOLE de serveur.js. */
const VERSION_ATTENDUE = 7;
let versionSignalee = false;

function verifierVersion(version) {
  if (version === VERSION_ATTENDUE || versionSignalee) return;
  versionSignalee = true;
  journaliser(
    t("Le relais du PC est une ancienne version : fermez-le, relancez PJPoche, puis rechargez cette page."),
    "ko"
  );
}

function voyant(id, actif) {
  $(id).classList.toggle("actif", Boolean(actif));
  const relais = $("voyant-relais").classList.contains("actif");
  const extension = $("voyant-pont").classList.contains("actif");
  let texte = "";
  if (!relais) texte = t("Relais déconnecté");
  else if (!extension) texte = t("Extension déconnectée");
  else if (ficheFermee) texte = t("Fiche de {perso} fermée sur le PC : valeurs figées", { perso: monPerso });
  $("alerte-liaison").hidden = !texte;
  $("alerte-liaison").textContent = texte;
}

function signalerFicheFermee(fermee) {
  ficheFermee = Boolean(fermee && monPerso);
  voyant("voyant-relais", $("voyant-relais").classList.contains("actif"));
}

/** Le journal est rangé dans les Réglages : les erreurs s'affichent aussi en bas de l'écran. */
let minuterieMessage = null;
function afficherErreur(texte) {
  const message = $("message");
  message.textContent = texte;
  message.hidden = false;
  clearTimeout(minuterieMessage);
  minuterieMessage = setTimeout(() => (message.hidden = true), 5000);
}

// ------------------------------------------------------------
// Envoi des actions
// ------------------------------------------------------------

function envoyerAction(action, libelle, bouton = null, ensuite = null, niveau = null) {
  const ligne = journaliser(`${libelle}…`, "attente");
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    terminer({ bouton, ligne, libelle }, false, t("relais non connecté"));
    return;
  }
  const id = Math.random().toString(36).slice(2, 10);
  enAttente.set(id, { bouton, ligne, libelle, ensuite, niveau });
  if (bouton) {
    bouton.classList.remove("reussi", "echec");
    bouton.classList.add("envoi");
  }
  ws.send(JSON.stringify({ type: "action", id, action }));
}

/** Requête sans trace dans le journal (relecture régulière du résumé). */
function envoyerSilencieux(action, surReponse) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const id = Math.random().toString(36).slice(2, 10);
  enAttente.set(id, { silencieux: true, surReponse });
  ws.send(JSON.stringify({ type: "action", id, action }));
}

function recevoirAck(msg) {
  const attente = enAttente.get(msg.id);
  if (!attente) return;
  enAttente.delete(msg.id);

  if (attente.silencieux) {
    attente.surReponse(msg);
    return;
  }
  const bilan = attente.ensuite && attente.ensuite(msg);
  if (bilan) {
    terminer(attente, bilan.ok, bilan.texte);
    return;
  }

  if (msg.diagnostic) {
    const sortie = $("sortie-diagnostic");
    sortie.hidden = false;
    sortie.textContent = JSON.stringify(msg.diagnostic, null, 2);
  }
  if (msg.ok && msg.pv) {
    terminer(attente, true, t("{avant} → {apres} PV sur la fiche", msg.pv));
    return;
  }
  if (msg.ok && attente.niveau && msg.niveau !== attente.niveau) {
    // Lancé à un niveau supérieur, mais Roll20 n'a rien demandé (ou l'extension est ancienne).
    terminer(attente, false, t("parti dans le chat, mais Roll20 n'a pas demandé le niveau : rien n'est ajouté pour le niveau {n}", { n: attente.niveau }));
    return;
  }
  if (msg.ok) {
    // « Parti dans le chat » ne veut pas dire « réussi » : Roll20 avale sans rien dire
    // une commande ! inconnue, et affiche ses erreurs dans le chat, pas ici.
    terminer(attente, true, msg.diagnostic ? t("diagnostic reçu") : t("parti dans le chat — vérifiez le résultat dans Roll20"));
  } else {
    terminer(attente, false, traduire(msg.erreur) || t("échec"));
  }
}

function terminer({ bouton, ligne, libelle }, ok, texte) {
  if (bouton) {
    bouton.classList.remove("envoi");
    bouton.classList.add(ok ? "reussi" : "echec");
    setTimeout(() => bouton.classList.remove("reussi", "echec"), 1500);
  }
  if (ligne) {
    ligne.className = ok ? "ok" : "ko";
    ligne.lastChild.textContent = `${libelle ? libelle + " — " : ""}${texte}`;
  }
  if (!ok) {
    afficherErreur(`${libelle ? libelle + " — " : ""}${texte}`);
    if (navigator.vibrate) navigator.vibrate(120);
  }
}

function journaliser(texte, classe) {
  const li = document.createElement("li");
  li.className = classe;
  if (classe === "ko") afficherErreur(texte);
  const heure = document.createElement("time");
  heure.textContent = new Date().toLocaleTimeString(localeHeure(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  li.append(heure, document.createTextNode(texte));
  const journal = $("journal");
  journal.prepend(li);
  while (journal.children.length > 30) journal.lastChild.remove();
  return li;
}

/** Remplace $perso par le nom ; renvoie null (et prévient) si aucun personnage n'est choisi. */
function avecPerso(commande) {
  if (commande.includes("$perso") && !monPerso) {
    journaliser(t("Choisissez d'abord votre personnage."), "ko");
    return null;
  }
  return commande.replaceAll("$perso", monPerso);
}

// ------------------------------------------------------------
// Boutons lus sur la fiche Roll20
// ------------------------------------------------------------

/** Minuscules sans accents, pour un filtre tolérant. */
const simplifier = (texte) => texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// ------------------------------------------------------------
// Choix du personnage
// ------------------------------------------------------------
//
// Plusieurs fiches peuvent être ouvertes sur le même PC, une par joueur. Chaque téléphone
// demande la sienne par son nom, et l'extension ne renvoie que celle-là.

/** Choix en cours : { persos, absente }, ou null si la fiche est affichée. */
let choix = null;

function afficherIndices(objet) {
  $("sortie-diagnostic").hidden = false;
  $("sortie-diagnostic").textContent = JSON.stringify(objet, null, 2);
}

/** Lit la fiche de `perso` ; sans nom, demande seulement quelles fiches sont ouvertes. */
function lireFiche(perso, { silencieux = false, bouton = null } = {}) {
  const persoAuDepart = monPerso;
  const recevoir = (msg) => {
    if (!msg.ok) return { ok: false, texte: traduire(msg.erreur) || t("échec") };
    if (!Array.isArray(msg.persos)) return { ok: false, texte: t("rechargez l'extension dans chrome://extensions, puis Roll20 (F5)") };
    // Le joueur a changé de personnage pendant la lecture : cette réponse ne vaut plus.
    if (silencieux && persoAuDepart !== monPerso) return { ok: true, texte: t("ignoré") };

    if (perso && msg.persos.includes(perso)) {
      adopterFiche(perso, msg, silencieux);
      return { ok: true, texte: t("{n} boutons lus", { n: msg.boutons.length }) };
    }

    if (silencieux && perso && lireFicheMemorisee()) {
      signalerFicheFermee(true); // on garde la dernière lecture
      return { ok: false, texte: t("fiche fermée") };
    }
    const nouveau = { persos: msg.persos, absente: perso || "" };
    if (JSON.stringify(nouveau) !== JSON.stringify(choix)) {
      choix = nouveau;
      afficherFiche();
    }
    if (msg.indices) afficherIndices({ lectureFiche: msg.indices });
    if (!silencieux) {
      $("reglages").open = false;
      document.querySelector("main").scrollTo(0, 0);
    }
    const n = msg.persos.length;
    return n > 0
      ? { ok: !perso, texte: perso ? t("cette fiche n'est pas ouverte") : n > 1 ? t("{n} fiches ouvertes", { n }) : t("1 fiche ouverte") }
      : { ok: false, texte: t("aucune fiche ouverte sur le PC") };
  };

  const action = { genre: "boutons", perso: perso || null };
  if (silencieux) envoyerSilencieux(action, recevoir);
  else envoyerAction(action, perso ? t("Fiche de {perso}", { perso }) : t("Fiches ouvertes"), bouton, recevoir);
}

function adopterFiche(perso, msg, silencieux) {
  const change = perso !== monPerso;
  if (change) {
    // Rien de l'ancien personnage ne doit rester à l'écran.
    localStorage.removeItem(STOCKAGE.resume);
    $("filtre-fiche").value = "";
    Object.assign(lancer, LANCER_VIDE);
    monPerso = perso;
    localStorage.setItem(STOCKAGE.perso, perso);
  }
  const avant = JSON.stringify([lireFicheMemorisee()?.boutons, lireResumeMemorise()?.valeurs]);
  localStorage.setItem(STOCKAGE.fiche, JSON.stringify({ perso, boutons: msg.boutons, niveauMaxSorts: msg.niveauMaxSorts ?? null, lue: Date.now() }));
  if (msg.resume) {
    enregistrerResume(msg.resume);
  } else {
    journaliser(t("Boutons lus, mais pas les PV ni les caractéristiques : voir le détail dans Réglages."), "ko");
    afficherIndices({ resumeIntrouvable: msg.indicesResume ?? null });
  }
  const etaitEnChoix = Boolean(choix);
  choix = null;
  signalerFicheFermee(false);
  if (!silencieux) {
    $("reglages").open = false;
    ongletActif = "Principal";
    localStorage.setItem(STOCKAGE.onglet, ongletActif);
    document.querySelector("main").scrollTo(0, 0);
  }
  const apres = JSON.stringify([msg.boutons, lireResumeMemorise()?.valeurs]);
  if (change || etaitEnChoix || !silencieux || avant !== apres) afficherFiche();
}

function rendreChoixPerso() {
  const bloc = document.createElement("div");
  bloc.className = "choix-perso";
  const titre = document.createElement("h2");
  titre.textContent = t("Quel est votre personnage ?");
  bloc.append(titre);
  const persos = choix?.persos || [];

  const aide = document.createElement("p");
  aide.className = "aide";
  aide.textContent = [
    choix?.absente && t("La fiche de {perso} n'est pas ouverte sur le PC.", { perso: choix.absente }),
    persos.length > 0
      ? t("Fiches ouvertes sur le PC :")
      : t("Ouvrez votre fiche dans Roll20 sur le PC (dans la page, pas dans une fenêtre à part) : elle apparaîtra ici."),
  ].filter(Boolean).join(" ");
  bloc.append(aide);

  for (const perso of persos) {
    const b = document.createElement("button");
    b.className = "perso";
    b.textContent = perso;
    b.addEventListener("click", () => lireFiche(perso, { bouton: b }));
    bloc.append(b);
  }

  const bas = document.createElement("div");
  bas.className = "ligne";
  const actualiser = document.createElement("button");
  actualiser.className = "discret";
  actualiser.textContent = t("Actualiser");
  actualiser.addEventListener("click", () => lireFiche(null, { bouton: actualiser }));
  bas.append(actualiser);
  if (lireFicheMemorisee()) {
    const annuler = document.createElement("button");
    annuler.className = "discret";
    annuler.textContent = t("Garder {perso}", { perso: monPerso });
    annuler.addEventListener("click", () => {
      choix = null;
      afficherFiche();
    });
    bas.append(annuler);
  }
  bloc.append(bas);
  return bloc;
}

// Rangement en onglets, comme sur la fiche D&D 5e.
const ORDRE_ONGLETS = ["Principal", "Attaques", "Sorts", "Sauvegardes", "Compétences", "Capacités", "Inventaire", "Divers", "PNJ", "Dés"];
/** Jets placés à la main dans l'onglet Principal : pas de doublon ailleurs, mais la recherche les trouve. */
const JETS_PRINCIPAUX = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma", "hit_dice", "death_save"];
const COMPETENCES = [
  "acrobatics", "animal_handling", "arcana", "athletics", "deception", "history", "insight", "intimidation",
  "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion",
  "sleight_of_hand", "stealth", "survival",
];

function ongletDe(b) {
  const g = b.groupe || "";
  const n = (b.nom || "").toLowerCase();
  if (g.startsWith("repeating_spell")) return "Sorts";
  if (g === "repeating_attack") return "Attaques";
  if (g.startsWith("repeating_npc") || (!g && n.startsWith("npc"))) return "PNJ";
  if (g === "repeating_inventory") return "Inventaire";
  if (g) return "Capacités";
  if (JETS_PRINCIPAUX.includes(n)) return "Principal";
  if (n.includes("save") && !n.includes("death")) return "Sauvegardes";
  if (COMPETENCES.some((c) => n.startsWith(c))) return "Compétences";
  return "Divers";
}

/** Rôle d'un bouton dans sa ligne, d'après son nom technique (attack, dmg, crit…). */
function roleDe(nom) {
  const n = (nom || "").toLowerCase();
  const numero = (n.match(/(\d+)$/) || [])[1];
  let role = null;
  if (n.includes("crit")) role = "Critique";
  else if (/dmg|damage/.test(n)) role = "Dégâts";
  else if (/^(attack|atk)$/.test(n)) role = "Attaque";
  else if (/^(spell|cast)$/.test(n)) role = "Lancer";
  return role && numero ? `${role} ${numero}` : role;
}

/** « Dégâts 2 » → « Damage 2 ». Un libellé qui vient de la fiche n'est pas traduit. */
function afficherRole(libelle) {
  const [, role, numero] = libelle.match(/^(Critique|Dégâts|Attaque|Lancer|Soins)( \d+)?$/) || [];
  return role ? t(role) + (numero || "") : libelle;
}

/** Ordre des sous-sections : sorts mineurs, puis niveaux 1 à 9 ; le reste par ordre alphabétique. */
function rangSection(section) {
  if (section === "Sorts mineurs") return "0";
  const niveau = section.match(/^Sorts niv\. (\d)$/);
  if (niveau) return niveau[1];
  return `z${section}`;
}

let ongletActif = localStorage.getItem(STOCKAGE.onglet) || null;

/** La fiche mémorisée, seulement si c'est bien celle du personnage de ce téléphone. */
function lireFicheMemorisee() {
  try {
    const fiche = JSON.parse(localStorage.getItem(STOCKAGE.fiche) || "null");
    return fiche && monPerso && fiche.perso === monPerso ? fiche : null;
  } catch {
    return null;
  }
}

/**
 * Regroupe les boutons : une ligne de liste (une arme, un sort) donne un seul élément,
 * avec une action principale et des actions annexes (dégâts, critique…).
 */
function construireElements(boutons, tout) {
  const parCle = new Map();
  for (const b of boutons) {
    const cle = b.ligne ? `${b.perso}|${b.groupe}|${b.ligne}` : `${b.perso}|${b.appel}`;
    if (!parCle.has(cle)) {
      parCle.set(cle, { onglet: ongletDe(b), section: b.section, titre: b.libelle, perso: b.perso, ligne: Boolean(b.ligne), actions: [] });
    }
    parCle.get(cle).actions.push(b);
  }

  const elements = [];
  for (const el of parCle.values()) {
    if (el.onglet === "PNJ" && !tout) continue;
    const actifs = el.actions.filter((a) => !a.masque);

    if (!el.ligne) {
      // Bouton simple : les boutons techniques cachés par la fiche ne s'affichent qu'en mode « tout ».
      if (actifs.length === 0 && !tout) continue;
      el.principal = actifs[0] || el.actions[0];
      el.titre = el.principal.texte || el.principal.libelle;
      el.annexes = [];
      elements.push(el);
      continue;
    }

    el.principal =
      actifs.find((a) => ["Attaque", "Lancer"].includes(roleDe(a.nom))) || actifs[0] || el.actions[0];
    const vus = new Set();
    el.annexes = [];
    for (const a of el.actions) {
      if (a === el.principal) continue;
      const role = roleDe(a.nom);
      if (!role && !tout) continue; // bouton technique sans rôle reconnu
      const libelle = role || a.texte || a.nom;
      if (vus.has(libelle)) continue;
      vus.add(libelle);
      el.annexes.push({ action: a, libelle });
    }
    elements.push(el);
  }
  relierSortsEtAttaques(elements);
  return elements;
}

/**
 * La fiche range les dégâts d'un sort sur une « attaque » du même nom. On les ramène sur la
 * carte du sort, et les deux cartes partagent le même niveau de lancement.
 */
function relierSortsEtAttaques(elements) {
  const attaques = elements.filter((el) => el.ligne && el.principal.groupe === "repeating_attack");
  for (const el of elements) {
    const sort = el.ligne && el.principal.sort;
    if (!sort) continue;
    el.sort = { ...sort, cle: `${el.perso}|${el.principal.ligne}` };
    const attaque =
      attaques.find((a) => a.principal.ligne === sort.attaque) ||
      // La fiche ne donne pas l'identifiant : à défaut, l'attaque qui porte le même nom.
      (sort.attaque === null && attaques.find((a) => simplifier(a.titre) === simplifier(el.titre)));
    if (!attaque) continue;
    attaque.sort = el.sort;
    attaque.annexes = attaque.annexes
      .filter((a) => !(sort.jetAttaque === false && a.libelle.startsWith("Critique")))
      .map((a) => (sort.soin && a.libelle === "Dégâts" ? { ...a, libelle: "Soins" } : a));
    el.annexes = [...attaque.annexes, ...el.annexes];
  }
}

/** Niveau de lancement choisi pour chaque sort (sort.cle → niveau), gardé tant que la page est ouverte. */
const niveauxChoisis = new Map();

function niveauDuSort(sort) {
  return niveauxChoisis.get(sort.cle) || sort.niveau;
}

/** « Niveau − 2 + » : du niveau du sort au plus haut emplacement du personnage. */
function choixNiveau(sort) {
  const max = Math.max(sort.niveau, lireFicheMemorisee()?.niveauMaxSorts || 9);
  if (sort.ameliorable === false || max === sort.niveau) return null;
  const actuel = Math.min(niveauDuSort(sort), max);
  const bloc = document.createElement("div");
  bloc.className = `niveau-sort${actuel > sort.niveau ? " ameliore" : ""}`;
  const pas = (texte, aide, cible) => {
    const b = document.createElement("button");
    b.textContent = texte;
    b.setAttribute("aria-label", aide);
    b.disabled = cible < sort.niveau || cible > max;
    b.addEventListener("click", () => {
      niveauxChoisis.set(sort.cle, cible);
      afficherFiche();
    });
    return b;
  };
  const texte = document.createElement("span");
  texte.textContent = t("Niv. {n}", { n: actuel });
  bloc.append(pas("−", t("Niveau inférieur"), actuel - 1), texte, pas("+", t("Niveau supérieur"), actuel + 1));
  return bloc;
}

/**
 * Un jet lancé au nom du personnage. `annonce` est le texte affiché sur l'écran du PC
 * à côté du nom, pour que toute la table voie qui lance quoi.
 */
function lancerJet(texte, libelle, annonce, bouton, sort = null) {
  // Sort améliorable : Roll20 demande le niveau sur le PC, l'extension y répond, même au niveau de base.
  const niveau = sort && sort.niveau > 0 && sort.ameliorable !== false ? niveauDuSort(sort) : null;
  const superieur = niveau && niveau > sort.niveau ? niveau : null;
  envoyerAction({ genre: "chat", texte, enTantQue: monPerso, annonce, niveau }, libelle, bouton, null, superieur);
}

function boutonDeJet(action, libelle, classe, annonce = libelle, sort = null) {
  const bouton = document.createElement("button");
  bouton.textContent = libelle;
  if (classe) bouton.className = classe;
  bouton.dataset.appel = action.appel; // pour le débogage, sans masquer le libellé aux lecteurs d'écran
  bouton.addEventListener("click", () => {
    lancerJet(`%{${monPerso}|${action.appel}}`, libelle, annonce, bouton, sort);
  });
  return bouton;
}

function rendreElement(el) {
  if (!el.ligne) {
    // La fiche écrit « Force » pour la sauvegarde comme pour la caractéristique.
    const precise = el.onglet === "Sauvegardes" && !/sauv|save/i.test(el.titre);
    return boutonDeJet(el.principal, el.titre, "", precise ? t("Sauvegarde : {nom}", { nom: el.titre }) : el.titre);
  }
  const carte = document.createElement("div");
  carte.className = "carte";
  carte.append(boutonDeJet(el.principal, el.titre, "principal", el.titre, el.sort));
  const niveau = el.sort && el.sort.niveau > 0 ? choixNiveau(el.sort) : null;
  if (niveau) carte.append(niveau);
  if (el.annexes.length > 0) {
    const puces = document.createElement("div");
    puces.className = "puces";
    for (const { action, libelle } of el.annexes) {
      const jet = afficherRole(libelle);
      puces.append(boutonDeJet(action, jet, "puce", t("{nom} : {jet}", { nom: el.titre, jet }), el.sort));
    }
    carte.append(puces);
  }
  return carte;
}

function afficherFiche() {
  const conteneur = $("fiche");
  const barre = $("onglets-fiche");
  const saisiePv = $("pv-valeur")?.value || ""; // un nombre en cours de saisie survit au redessin
  conteneur.replaceChildren();
  barre.replaceChildren();

  const donnees = lireFicheMemorisee();
  const boutons = donnees?.boutons || [];
  $("titre").textContent = monPerso || "PJPoche";
  $("mon-perso").textContent = monPerso || t("pas encore choisi");
  $("lire-fiche").hidden = !monPerso;
  $("fiche-source").textContent = donnees ? t("Fiche lue à {heure}.", { heure: heureCourte(donnees.lue) }) : "";

  const enChoix = Boolean(choix) || !donnees;
  $("recherche").hidden = enChoix;
  $("vider-filtre").hidden = !$("filtre-fiche").value;
  if (enChoix) {
    conteneur.append(rendreChoixPerso());
    return;
  }

  const filtre = simplifier($("filtre-fiche").value.trim());
  const tout = $("tout-fiche").checked;

  let elements = construireElements(boutons, tout);
  if (filtre) {
    elements = elements.filter((el) =>
      simplifier(`${el.titre} ${traduire(el.section)} ${t(el.onglet)} ${el.annexes.map((a) => afficherRole(a.libelle)).join(" ")}`).includes(filtre)
    );
  }

  const onglets = ORDRE_ONGLETS.filter((o) =>
    (o === "Principal" && !filtre) || (o === "Dés" && !filtre) || elements.some((el) => el.onglet === o));
  if (onglets.length === 0) {
    const p = document.createElement("p");
    p.className = "aide";
    p.textContent = t("Aucun bouton ne correspond.");
    conteneur.append(p);
    return;
  }

  // Avec un filtre, on montre tous les onglets à la suite ; sinon, l'onglet choisi.
  if (!onglets.includes(ongletActif)) ongletActif = onglets[0];
  if (!filtre) {
    for (const o of onglets) {
      const b = document.createElement("button");
      b.className = `onglet${o === ongletActif ? " actif" : ""}`;
      if (o === "Dés") {
        b.innerHTML = ICONE_D20;
        b.setAttribute("aria-label", t("Lanceur de dés"));
      } else {
        b.textContent = t(o);
      }
      b.addEventListener("click", () => {
        ongletActif = o;
        localStorage.setItem(STOCKAGE.onglet, o);
        afficherFiche();
      });
      barre.append(b);
    }
  }
  barre.hidden = Boolean(filtre);

  if (!filtre && ongletActif === "Principal") {
    conteneur.append(rendrePrincipal(boutons));
    if (saisiePv && $("pv-valeur")) $("pv-valeur").value = saisiePv;
    return;
  }
  if (!filtre && ongletActif === "Dés") {
    conteneur.append(rendreDes());
    return;
  }

  for (const onglet of filtre ? onglets : [ongletActif]) {
    const duOnglet = elements.filter((el) => el.onglet === onglet);
    const sections = new Map();
    for (const el of duOnglet) {
      const titre = el.section;
      if (!sections.has(titre)) sections.set(titre, []);
      sections.get(titre).push(el);
    }
    const ordre = [...sections.keys()].sort((a, b) => rangSection(a).localeCompare(rangSection(b), "fr"));
    const avecTitres = filtre || ordre.length > 1;

    for (const titre of ordre) {
      if (avecTitres) {
        const h3 = document.createElement("h3");
        h3.textContent = filtre ? `${t(onglet)} · ${titre === "Fiche" ? "" : traduire(titre)}`.replace(/ · $/, "") : traduire(titre);
        conteneur.append(h3);
      }
      const grille = document.createElement("div");
      grille.className = "grille";
      for (const el of sections.get(titre)) grille.append(rendreElement(el));
      conteneur.append(grille);
    }
  }
}

$("lire-fiche").addEventListener("click", (e) => lireFiche(monPerso, { bouton: e.currentTarget }));
$("changer-perso").addEventListener("click", (e) => lireFiche(null, { bouton: e.currentTarget }));
$("filtre-fiche").addEventListener("input", afficherFiche);
$("vider-filtre").addEventListener("click", () => {
  $("filtre-fiche").value = "";
  afficherFiche();
});
$("tout-fiche").addEventListener("change", afficherFiche);

// ------------------------------------------------------------
// Onglet Principal : résumé du personnage lu sur la fiche
// ------------------------------------------------------------

const CARACS_COURTES = [
  ["strength", "FOR", "Force"], ["dexterity", "DEX", "Dextérité"], ["constitution", "CON", "Constitution"],
  ["intelligence", "INT", "Intelligence"], ["wisdom", "SAG", "Sagesse"], ["charisma", "CHA", "Charisme"],
];

const heureCourte = (instant) => new Date(instant).toLocaleTimeString(localeHeure(), { hour: "2-digit", minute: "2-digit" });

function lireResumeMemorise() {
  try {
    const resume = JSON.parse(localStorage.getItem(STOCKAGE.resume) || "null");
    return resume && resume.perso === monPerso ? resume : null;
  } catch {
    return null;
  }
}

let manquantsSignales = false;

function enregistrerResume(resume) {
  if (resume.perso !== monPerso) return; // jamais les valeurs d'un autre personnage
  localStorage.setItem(STOCKAGE.resume, JSON.stringify(resume));
  afficherHeureResume();
  if (resume.manquants && !manquantsSignales) {
    manquantsSignales = true;
    const sortie = $("sortie-diagnostic");
    sortie.hidden = false;
    sortie.textContent = JSON.stringify({ valeursIntrouvables: resume.manquants, attributsProches: resume.proches }, null, 2);
  }
}

function afficherHeureResume() {
  const resume = lireResumeMemorise();
  $("resume-heure").textContent = resume ? t("Valeurs à jour à {heure}.", { heure: heureCourte(resume.lu) }) : "";
}

/** Relit PV, CA… sans rien écrire au journal ; ne fait rien si la page est cachée ou l'extension absente. */
function relireResume() {
  if (document.visibilityState !== "visible" || !extensionConnectee) return;
  if (choix || !lireFicheMemorisee()) {
    lireFiche(null, { silencieux: true }); // liste de choix affichée : on la tient à jour
    return;
  }
  const perso = monPerso;
  envoyerSilencieux({ genre: "resume", perso }, (msg) => {
    if (!msg.ok || perso !== monPerso) return;
    signalerFicheFermee(!msg.resume);
    if (!msg.resume) return;
    const avant = localStorage.getItem(STOCKAGE.resume);
    enregistrerResume(msg.resume);
    // On ne redessine que si une valeur a changé (sinon le champ de saisie des PV perdrait le focus).
    const sansHeure = (r) => JSON.stringify({ ...r, lu: 0 });
    if (!avant || sansHeure(JSON.parse(avant)) !== sansHeure(msg.resume)) {
      if (ongletActif === "Principal") afficherFiche();
    }
  });
}

/** Une valeur à afficher : tiret si la fiche ne l'a pas (ou l'a laissée vide). */
const aff = (x) => (x === undefined || x === null || x === "" ? "—" : x);

function signe(valeur) {
  const n = Number(valeur);
  if (valeur === undefined || valeur === "" || Number.isNaN(n)) return aff(valeur);
  return n >= 0 ? `+${n}` : `${n}`;
}

function modificateur(valeurs, carac) {
  if (aff(valeurs[`${carac}_mod`]) !== "—") return signe(valeurs[`${carac}_mod`]);
  const score = Number(valeurs[carac]);
  return valeurs[carac] === undefined || valeurs[carac] === "" || Number.isNaN(score) ? "—" : signe(Math.floor((score - 10) / 2));
}

/** Le bouton de jet de la fiche dont le nom technique est `nom` (sans tenir compte de la casse). */
function trouverJet(boutons, nom) {
  return boutons.find((b) => !b.ligne && (b.nom || "").toLowerCase() === nom);
}

function tuile(libelle, valeur, detail, jet, classe = "", annonce = libelle) {
  const el = document.createElement(jet ? "button" : "div");
  el.className = `tuile ${classe}`.trim();
  const titre = document.createElement("span");
  titre.textContent = libelle;
  const nombre = document.createElement("b");
  nombre.textContent = valeur;
  el.append(titre, nombre);
  if (detail) {
    const petit = document.createElement("small");
    petit.textContent = detail;
    el.append(petit);
  }
  if (jet) {
    el.addEventListener("click", () => {
      lancerJet(`%{${monPerso}|${jet.appel}}`, libelle, annonce, el);
    });
  }
  return el;
}

function rendrePrincipal(boutons) {
  const resume = lireResumeMemorise();
  const bloc = document.createElement("div");
  bloc.className = "resume";

  if (!resume) {
    const p = document.createElement("p");
    p.className = "aide";
    p.textContent = t("Résumé indisponible : relisez la fiche depuis les Réglages (fiche ouverte sur le PC).");
    bloc.append(p); // les jets restent utilisables, sans les valeurs
  }
  const v = resume?.valeurs || {};

  // PV, CA, initiative, vitesse
  const pv = Number(v.hp);
  const pvMax = Number(v.hp_max);
  let etatPv = "";
  if (!Number.isNaN(pv) && pvMax > 0) etatPv = pv / pvMax <= 0.25 ? "critique" : pv / pvMax <= 0.5 ? "blesse" : "";
  const temp = Number(v.hp_temp) > 0 ? t("+{n} temp.", { n: v.hp_temp }) : "";

  const stats = document.createElement("div");
  stats.className = "stats";
  const controles = document.createElement("div");
  stats.append(
    tuile(t("PV"), `${aff(v.hp)} / ${aff(v.hp_max)}`, temp, null, `pv ${etatPv}`),
    controles,
    tuile(t("CA"), aff(v.ac), "", null, "ca"),
    tuile(t("Initiative"), signe(v.initiative_bonus), "", trouverJet(boutons, "initiative")),
    tuile(t("Vitesse"), aff(v.speed))
  );

  const caracs = document.createElement("div");
  caracs.className = "caracs";
  for (const [carac, court, entier] of CARACS_COURTES) {
    caracs.append(tuile(t(court), modificateur(v, carac), v[carac] || "", trouverJet(boutons, carac), "", t(entier)));
  }

  // Dégâts, soins, ou nouvelle valeur : écrits dans la fiche ouverte sur le PC
  controles.className = "pv-controles";
  const champ = document.createElement("input");
  champ.type = "number";
  champ.inputMode = "numeric";
  champ.min = "0";
  champ.placeholder = t("PV");
  champ.id = "pv-valeur";
  controles.append(champ);
  for (const [genre, libelle, classe] of [["degats", "Dégâts", "danger"], ["soins", "Soins", "soin"], ["fixer", "Fixer à", ""]]) {
    const b = document.createElement("button");
    b.textContent = t(libelle);
    if (classe) b.className = classe;
    b.addEventListener("click", () => modifierPv(genre, champ, b));
    controles.append(b);
  }

  const survie = document.createElement("div");
  survie.className = "survie";
  for (const [nom, libelle] of [["hit_dice", "Dés de vie"], ["death_save", "Sauvegarde contre la mort"]]) {
    const jet = trouverJet(boutons, nom);
    if (jet) survie.append(boutonDeJet(jet, t(libelle), ""));
  }

  const note = document.createElement("p");
  note.className = "aide";
  note.textContent = t("Touchez l'initiative ou une caractéristique pour lancer le jet. Pour modifier les PV, la fiche doit être ouverte sur le PC.");

  bloc.append(stats, caracs, survie, note);
  if (resume?.manquants) {
    const alerte = document.createElement("p");
    alerte.className = "aide";
    alerte.textContent = t("Valeurs introuvables sur la fiche : {liste} (détails dans Réglages).", { liste: resume.manquants.join(", ") });
    bloc.append(alerte);
  }
  return bloc;
}

function modifierPv(operation, champ, bouton) {
  const perso = monPerso;
  if (champ.value === "" || !Number.isFinite(Number(champ.value))) {
    journaliser(t("Indiquez un nombre de PV."), "ko");
    champ.focus();
    return;
  }
  const valeur = Math.abs(Math.trunc(Number(champ.value)));
  const libelle = {
    degats: t("Dégâts {n}", { n: valeur }),
    soins: t("Soins {n}", { n: valeur }),
    fixer: t("PV mis à {n}", { n: valeur }),
  }[operation];
  envoyerAction({ genre: "pv", operation, perso, valeur }, libelle, bouton, (msg) => {
    if (!msg.ok) return;
    champ.value = "";
    if (msg.resume) enregistrerResume(msg.resume);
    if (ongletActif === "Principal") afficherFiche();
  });
}

// ------------------------------------------------------------
// Lanceur de dés : le dé, puis le nombre, puis le modificateur
// ------------------------------------------------------------

const ICONE_D20 =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M12 1.5 21 6.8v10.4L12 22.5 3 17.2V6.8z"/><path d="M12 6.5 17.2 15.5H6.8z"/>' +
  '<path d="M12 1.5v5M3 6.8l9-.3 9 .3M3 6.8l3.8 8.7L3 17.2M21 6.8l-3.8 8.7 3.8 1.7M6.8 15.5 12 22.5l5.2-7"/></svg>';
const DES = [4, 6, 8, 10, 12, 20, 100];
const NOMBRE_MAX = 10;
const MODIFICATEUR_MAX = 20;

const LANCER_VIDE = { faces: null, nombre: null, signe: 1, modificateur: 0 };
const lancer = { ...LANCER_VIDE };

/** La dernière étape choisie : { libelle, retirer }, ou null s'il n'y a rien à annuler. */
function derniereEtape() {
  if (lancer.modificateur) {
    return {
      libelle: `${lancer.signe > 0 ? "+" : "−"}${lancer.modificateur}`,
      retirer: () => Object.assign(lancer, { signe: 1, modificateur: 0 }),
    };
  }
  if (lancer.nombre) {
    return {
      libelle: lancer.nombre > 1 ? t("{n} dés", { n: lancer.nombre }) : t("1 dé"),
      retirer: () => Object.assign(lancer, { nombre: null, signe: 1 }),
    };
  }
  if (lancer.faces) return { libelle: `d${lancer.faces}`, retirer: () => Object.assign(lancer, LANCER_VIDE) };
  return null;
}

/** Silhouette de chaque dé, dessinée derrière son nom. */
const FORMES_DES = {
  4: "M20 4.5 37 34.5 3.5 35z",
  6: "M6 6.5 34.5 5.5 34 34.5 5.5 34z",
  8: "M20 2.5 36.5 20.5 19.5 37.5 3.5 19.5z",
  10: "M20 3 37 17.5 36 24 20.5 37 4 23.5 3.5 17z",
  12: "M20 2.5 32 7 37.5 18 34.5 29.5 24.5 37 14 36.5 5 29 2.5 18 8 7z",
  20: "M20 2.5 36 11 35.5 29.5 20.5 37.5 4.5 29 4 11.5z",
  100: "M20 3C31 2.5 37.5 10 37 20.5 36.5 31 30 37.5 19.5 37 9 36.5 2.5 30 3 19.5 3.5 9 10 3.5 21.5 3.5",
};

function formuleDe({ faces, nombre, signe: sens, modificateur: mod }) {
  return `${nombre || 1}d${faces}${mod ? (sens > 0 ? "+" : "-") + mod : ""}`;
}

/** Une grille de choix ; toucher la valeur déjà choisie l'annule. */
function grilleDeChoix(classe, valeurs, choisi, libelle, choisir) {
  const grille = document.createElement("div");
  grille.className = `choix ${classe}`;
  for (const v of valeurs) {
    const b = document.createElement("button");
    b.textContent = libelle(v);
    b.setAttribute("aria-pressed", String(v === choisi));
    b.addEventListener("click", () => {
      choisir(v);
      afficherFiche();
    });
    grille.append(b);
  }
  return grille;
}

function rendreDes() {
  const bloc = document.createElement("div");
  bloc.className = "des";
  const titre = (texte) => {
    const h3 = document.createElement("h3");
    h3.textContent = texte;
    return h3;
  };
  const suite = (n) => Array.from({ length: n }, (_, i) => i + 1);

  bloc.append(
    titre(t("Dé")),
    grilleDeChoix("faces", DES, lancer.faces, (f) => `d${f}`, (f) => {
      const annule = f === lancer.faces;
      Object.assign(lancer, { faces: annule ? null : f });
      if (annule) Object.assign(lancer, { nombre: null, signe: 1, modificateur: 0 });
    })
  );
  if (lancer.faces) {
    bloc.append(
      titre(t("Nombre de dés")),
      grilleDeChoix("nombres", suite(NOMBRE_MAX), lancer.nombre, String, (n) => {
        lancer.nombre = n === lancer.nombre ? null : n;
        if (!lancer.nombre) lancer.modificateur = 0;
      })
    );
  }
  if (lancer.faces && lancer.nombre) {
    bloc.append(
      titre(t("Modificateur")),
      grilleDeChoix("signes", [1, -1], lancer.signe, (v) => (v > 0 ? "+" : "−"), (v) => (lancer.signe = v)),
      grilleDeChoix("modificateurs", suite(MODIFICATEUR_MAX), lancer.modificateur, String, (n) => {
        lancer.modificateur = n === lancer.modificateur ? 0 : n;
      })
    );
  }

  bloc.querySelectorAll(".faces button").forEach((b, i) => {
    b.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="${FORMES_DES[DES[i]]}"/></svg>`);
  });

  const bas = document.createElement("div");
  bas.className = "des-bas";
  const etape = derniereEtape();
  if (etape) {
    const retour = document.createElement("button");
    retour.className = "retour";
    retour.textContent = t("↶ Retirer {etape}", { etape: etape.libelle });
    retour.addEventListener("click", () => {
      etape.retirer();
      afficherFiche();
    });
    bas.append(retour);
  }

  const bouton = document.createElement("button");
  bouton.className = "lancer";
  bouton.disabled = !lancer.faces;
  bouton.textContent = t("Lancer {formule}", { formule: lancer.faces ? formuleDe(lancer).replace("-", "−") : "" }).trim();
  bouton.addEventListener("click", () => {
    const formule = formuleDe(lancer);
    lancerJet(`/r ${formule}`, formule, formule.replace("-", "−"), bouton);
  });
  bas.append(bouton);
  bloc.append(bas);
  return bloc;
}

// ------------------------------------------------------------
// Commande libre, réglages, diagnostic
// ------------------------------------------------------------

$("form-libre").addEventListener("submit", (e) => {
  e.preventDefault();
  const texte = avecPerso($("libre").value.trim());
  if (!texte) return;
  envoyerAction({ genre: "chat", texte, enTantQue: monPerso }, texte);
  $("libre").value = "";
});

$("diagnostic").addEventListener("click", () => envoyerAction({ genre: "diagnostic" }, t("Diagnostic")));

// Aspect : « papier » (par défaut) ou « sombre ». Appliqué dès le <head> pour éviter un flash.
function appliquerTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(STOCKAGE.theme, theme);
  document.querySelector('meta[name="theme-color"]').content = theme === "sombre" ? "#1e1d1b" : "#f1e7d0";
  for (const b of document.querySelectorAll("[data-choix-theme]")) {
    b.setAttribute("aria-pressed", String(b.dataset.choixTheme === theme));
  }
}
for (const b of document.querySelectorAll("[data-choix-theme]")) {
  b.addEventListener("click", () => appliquerTheme(b.dataset.choixTheme));
}
appliquerTheme(document.documentElement.dataset.theme);

// Langue : celle du téléphone, sauf si le joueur en choisit une autre.
for (const b of document.querySelectorAll("[data-langue]")) {
  b.addEventListener("click", () => {
    localStorage.setItem(STOCKAGE.langue, b.dataset.langue);
    changerLangue(b.dataset.langue);
    voyant("voyant-relais", $("voyant-relais").classList.contains("actif"));
    afficherHeureResume();
    afficherFiche();
  });
}
changerLangue(localStorage.getItem(STOCKAGE.langue) || (/^fr/i.test(navigator.language) ? "fr" : "en"));

voyant("voyant-relais", false);
afficherHeureResume();
afficherFiche();
connecter();
setInterval(relireResume, 10000);
document.addEventListener("visibilitychange", relireResume);
