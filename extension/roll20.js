// Script injecté dans la page de jeu Roll20 (app.roll20.net/editor).
// Reçoit une commande du service worker et la tape dans le chat,
// exactement comme si le joueur l'avait saisie lui-même.
//
// Les sélecteurs du chat Roll20 ne sont pas documentés et peuvent changer :
// ils sont tous regroupés dans STRATEGIES_CHAT, essayés dans l'ordre.
// En cas d'échec, l'action « diagnostic » décrit ce que le script voit.

(() => {
  "use strict";

  const EST_CADRE_PRINCIPAL = window === window.top;

  // Textes affichés dans la page. Les erreurs partent en français : le téléphone les traduit.
  const TEXTES = {
    fr: {
      niveau: (n) => `niveau ${n}`,
      barre: "Fiches des personnages (PJPoche)",
      ranger: (perso) => `Ranger la fiche de ${perso}`,
      afficher: (perso) => `Afficher la fiche de ${perso}`,
      toutRanger: "Tout ranger",
      aideToutRanger: "Libérer l'écran. Les fiches restent ouvertes pour les téléphones.",
    },
    en: {
      niveau: (n) => `level ${n}`,
      barre: "Character sheets (PJPoche)",
      ranger: (perso) => `Hide ${perso}'s sheet`,
      afficher: (perso) => `Show ${perso}'s sheet`,
      toutRanger: "Hide all",
      aideToutRanger: "Clears the screen. The sheets stay open for the phones.",
    },
  };
  let langue = /^fr/i.test(navigator.language) ? "fr" : "en"; // puis celle choisie dans PJPoche
  const changerLangue = (l) => (langue = TEXTES[l] ? l : langue);

  // ------------------------------------------------------------
  // Trouver le chat
  // ------------------------------------------------------------

  /** Un élément affiché à l'écran (et pas seulement présent dans le DOM). */
  function estVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function boutonEnvoiProche(zone) {
    let parent = zone.parentElement;
    for (let niveau = 0; parent && niveau < 4; niveau++, parent = parent.parentElement) {
      const boutons = [...parent.querySelectorAll("button, .btn, [type=submit], [role=button]")].filter(
        (b) => b !== zone && estVisible(b)
      );
      const parLibelle = boutons.find((b) =>
        /send|envoy|submit/i.test(`${b.textContent} ${b.getAttribute("aria-label") || ""} ${b.title || ""}`)
      );
      if (parLibelle) return parLibelle;
      if (boutons.length === 1) return boutons[0];
    }
    return null;
  }

  const STRATEGIES_CHAT = [
    {
      nom: "classique (#textchat-input)",
      trouver() {
        const bloc = document.getElementById("textchat-input");
        if (!bloc) return null;
        const zone = bloc.querySelector("textarea");
        const bouton = bloc.querySelector("button, .btn");
        return zone ? { zone, bouton } : null;
      },
    },
    {
      nom: "générique (zone de texte « chat »)",
      trouver() {
        const candidates = [...document.querySelectorAll("textarea")].filter((t) => {
          const indices = `${t.id} ${t.className} ${t.name} ${t.placeholder} ${t.getAttribute("aria-label") || ""}`;
          return estVisible(t) && /chat|message/i.test(indices);
        });
        if (candidates.length === 0) return null;
        const zone = candidates[0];
        return { zone, bouton: boutonEnvoiProche(zone) };
      },
    },
  ];

  function trouverChat() {
    for (const strategie of STRATEGIES_CHAT) {
      try {
        const chat = strategie.trouver();
        if (chat) return { ...chat, strategie: strategie.nom };
      } catch {
        // stratégie suivante
      }
    }
    return null;
  }

  // ------------------------------------------------------------
  // Écrire dans le chat
  // ------------------------------------------------------------

  /** Change la valeur en passant par le setter natif (respecté aussi par React & co). */
  function fixerValeur(zone, texte) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(zone, texte);
    zone.dispatchEvent(new Event("input", { bubbles: true }));
    zone.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function appuyerEntree(zone) {
    const options = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    zone.dispatchEvent(new KeyboardEvent("keydown", options));
    zone.dispatchEvent(new KeyboardEvent("keypress", options));
    zone.dispatchEvent(new KeyboardEvent("keyup", options));
  }

  /**
   * Sélectionne « Parler en tant que » le personnage, si la liste existe
   * et contient ce nom. Renvoie une fonction qui remet le choix d'origine.
   */
  function parlerEnTantQue(nom) {
    const liste = document.getElementById("speakingas");
    if (!nom || !liste) return { applique: false, restaurer: () => {} };
    // Un joueur et son personnage peuvent porter le même nom : on préfère le personnage
    // (valeur « character|… » dans la liste Roll20).
    const memesNoms = [...liste.options].filter((o) => o.textContent.trim() === nom.trim());
    const option = memesNoms.find((o) => o.value.startsWith("character|")) || memesNoms[0];
    if (!option) return { applique: false, restaurer: () => {} };
    const ancienne = liste.value;
    liste.value = option.value;
    liste.dispatchEvent(new Event("change", { bubbles: true }));
    return {
      applique: true,
      restaurer: () => {
        liste.value = ancienne;
        liste.dispatchEvent(new Event("change", { bubbles: true }));
      },
    };
  }

  /**
   * Une écriture à la fois : si deux téléphones lancent un jet au même instant,
   * le second attend, sinon les textes et les identités se mélangeraient.
   */
  let derniereEcriture = Promise.resolve();
  function chacunSonTour(ecriture) {
    const resultat = derniereEcriture.then(ecriture);
    derniereEcriture = resultat.catch(() => {});
    return resultat;
  }

  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

  // ------------------------------------------------------------
  // Niveau de lancement d'un sort
  // ------------------------------------------------------------
  //
  // Un sort améliorable contient ?{Cast at what level?|Level 1,0|Level 2,1…} : Roll20 ouvre
  // alors une fenêtre sur le PC. On y répond à la place du joueur, avec le niveau choisi
  // sur le téléphone. Cette fenêtre n'est pas documentée : on la reconnaît à son contenu.

  const DELAI_QUESTION_MS = 2000;

  /** Les listes de choix affichées dans la page, hors champs de fiche. */
  function listesAffichees() {
    return [...document.querySelectorAll("select")].filter(
      (s) => s.id !== "speakingas" && !(s.name || "").startsWith("attr_") && estVisible(s)
    );
  }

  /** La question sur le niveau apparue depuis `avant` : { liste, valider }, ou null. */
  function trouverQuestionNiveau(avant) {
    for (const liste of listesAffichees()) {
      if (avant.has(liste)) continue;
      let cadre = liste.closest('.ui-dialog, [role="dialog"], dialog');
      const valider = cadre
        ? [...cadre.querySelectorAll("button, .btn, input[type=submit]")].filter(estVisible).find((b) =>
            /submit|envoy|valid|^ok$/i.test(nettoyer(b.textContent || b.value)))
        : boutonEnvoiProche(liste);
      cadre = cadre || liste.parentElement;
      const texte = `${cadre.textContent} ${[...liste.options].map((o) => o.textContent).join(" ")}`;
      if (valider && /level|niveau/i.test(texte)) return { liste, valider };
    }
    return null;
  }

  /** Choisit le niveau et valide. Renvoie false si ce niveau n'est pas proposé. */
  function repondreNiveau({ liste, valider }, niveau) {
    const option = [...liste.options].find((o) => Number((o.textContent.match(/\d+/) || [])[0]) === niveau);
    if (!option) return false;
    liste.value = option.value;
    for (const type of ["input", "change"]) liste.dispatchEvent(new Event(type, { bubbles: true }));
    valider.click();
    return true;
  }

  /**
   * `niveau` (facultatif) : niveau de lancement d'un sort, donné à Roll20 s'il le demande.
   * Le résultat dit alors dans `niveau` lequel a été donné, ou null si rien n'a été demandé.
   */
  async function envoyerDansChat(texte, enTantQue, niveau = null) {
    const chat = trouverChat();
    if (!chat) return { ok: false, erreur: "zone de chat introuvable", diagnostic: diagnostiquer() };

    const { zone, bouton, strategie } = chat;
    const brouillon = zone.value; // ce que le joueur était en train de taper
    const identite = parlerEnTantQue(enTantQue);
    const listesAvant = new Set(listesAffichees());

    fixerValeur(zone, texte);
    if (bouton) bouton.click();
    else appuyerEntree(zone);

    // Roll20 vide la zone une fois le message parti : c'est notre confirmation.
    let confirme = false;
    let niveauDonne = null;
    let refuse = false;
    const debut = Date.now();
    const limite = niveau ? DELAI_QUESTION_MS : 600;
    while (Date.now() - debut < limite && !(confirme && (!niveau || niveauDonne || refuse))) {
      await attendre(50);
      if (niveau && !niveauDonne && !refuse) {
        const question = trouverQuestionNiveau(listesAvant);
        if (question && repondreNiveau(question, niveau)) niveauDonne = niveau;
        else if (question) refuse = true;
      }
      confirme = zone.value.trim() === "";
    }
    // Le message part après la réponse : on garde l'identité du personnage jusque-là.
    if (niveauDonne) {
      await attendre(400);
      confirme = zone.value.trim() === "";
    }
    if (refuse) {
      identite.restaurer();
      return { ok: false, strategie, erreur: `Roll20 ne propose pas le niveau ${niveau} : répondez à sa question sur le PC` };
    }

    if (!confirme) {
      // Rien n'est parti : on ne laisse pas la commande traîner dans la zone.
      fixerValeur(zone, brouillon);
      identite.restaurer();
      return {
        ok: false,
        strategie,
        erreur: `texte écrit mais pas envoyé (${bouton ? "clic sur le bouton" : "touche Entrée"} sans effet)`,
      };
    }

    identite.restaurer();
    if (brouillon) fixerValeur(zone, brouillon);
    return {
      ok: true,
      strategie,
      envoi: bouton ? "bouton" : "touche Entrée",
      enTantQue: identite.applique ? enTantQue : null,
      ...(niveau ? { niveau: niveauDonne } : {}),
    };
  }

  // ------------------------------------------------------------
  // Annonce à l'écran : qui lance quoi
  // ------------------------------------------------------------
  //
  // Plusieurs joueurs partagent cet écran : à chaque jet, une étiquette au nom et à la
  // couleur du personnage s'affiche en haut de la page. Elle n'existe que sur ce PC.
  // Styles posés élément par élément : ni la CSS de Roll20 ni sa CSP n'interfèrent.

  const COULEURS_ANNONCE = ["#b3261e", "#1f5fa8", "#2f7a3b", "#7b3fa0", "#b35c00", "#00757a", "#a8286f", "#5b5b1f"];
  const DUREE_ANNONCE_MS = 7000;
  const ANNONCES_MAX = 4;
  const couleursAttribuees = new Map(); // personnage → couleur, dans l'ordre des premiers jets
  let pileAnnonces = null;

  function couleurDe(perso) {
    if (!couleursAttribuees.has(perso)) {
      couleursAttribuees.set(perso, COULEURS_ANNONCE[couleursAttribuees.size % COULEURS_ANNONCE.length]);
    }
    return couleursAttribuees.get(perso);
  }

  function bloc(css, texte = "") {
    const el = document.createElement("div");
    el.style.cssText = `all: initial; display: block; box-sizing: border-box; font-family: system-ui, sans-serif; pointer-events: none; ${css}`;
    el.textContent = texte;
    return el;
  }

  function annoncer(perso, texte) {
    if (!pileAnnonces || !pileAnnonces.isConnected) {
      pileAnnonces = bloc(
        "position: fixed; top: 16px; left: 0; right: 0; z-index: 2147483647; display: flex; flex-direction: column; align-items: center; gap: 8px;"
      );
      pileAnnonces.id = "r20c-annonces";
      pileAnnonces.setAttribute("role", "status");
      document.body.append(pileAnnonces);
    }
    const etiquette = bloc(
      `max-width: 60vw; padding: 10px 22px; border-radius: 10px; border: 2px solid #fff; background: ${couleurDe(perso)}; box-shadow: 0 4px 16px rgba(0,0,0,.45);`
    );
    const ligne = "color: #fff; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
    etiquette.append(
      bloc(`${ligne} font-size: 26px; font-weight: 700; line-height: 1.2;`, perso),
      bloc(`${ligne} font-size: 18px; line-height: 1.3;`, texte)
    );
    pileAnnonces.append(etiquette);
    while (pileAnnonces.children.length > ANNONCES_MAX) pileAnnonces.firstChild.remove();
    setTimeout(() => etiquette.remove(), DUREE_ANNONCE_MS);
  }

  /** Envoie un jet, et l'annonce à l'écran s'il est bien parti. */
  async function lancerEtAnnoncer({ texte, enTantQue, annonce, niveau }) {
    const resultat = await envoyerDansChat(texte, enTantQue, niveau || null);
    if (resultat.ok && enTantQue && annonce) {
      try {
        annoncer(enTantQue, resultat.niveau ? `${annonce} (${TEXTES[langue].niveau(resultat.niveau)})` : annonce);
      } catch {
        // Le jet est parti : une étiquette manquante ne doit pas le faire passer pour un échec.
      }
    }
    return resultat;
  }

  // ------------------------------------------------------------
  // Diagnostic : ce que le script voit de la page
  // ------------------------------------------------------------

  function decrire(el) {
    return {
      balise: el.tagName.toLowerCase(),
      id: el.id || undefined,
      classes: typeof el.className === "string" && el.className ? el.className.slice(0, 120) : undefined,
      placeholder: el.getAttribute("placeholder") || undefined,
      visible: estVisible(el),
    };
  }

  function diagnostiquer() {
    const chat = trouverChat();
    const liste = document.getElementById("speakingas");
    return {
      url: location.href.split("?")[0],
      cadre: EST_CADRE_PRINCIPAL ? "principal" : "iframe",
      chatTrouve: Boolean(chat),
      strategie: chat ? chat.strategie : null,
      boutonEnvoi: chat ? Boolean(chat.bouton) : null,
      parlerEnTantQue: liste
        ? [...liste.options].map((o) => `${o.textContent.trim()} (${o.value.split("|")[0]})`).slice(0, 30)
        : null,
      zonesDeTexte: [...document.querySelectorAll("textarea")].slice(0, 10).map(decrire),
      editables: [...document.querySelectorAll("[contenteditable=true]")].slice(0, 10).map(decrire),
      iframes: [...document.querySelectorAll("iframe")].slice(0, 10).map((f) => f.src || f.id || "(sans src)"),
    };
  }

  // ------------------------------------------------------------
  // Boutons de jet des fiches ouvertes
  // ------------------------------------------------------------
  //
  // Dans une fiche Roll20, chaque texte cliquable qui lance un jet est un
  // <button type="roll" name="roll_xxx">. Depuis le chat, on l'appelle par
  // %{Personnage|xxx}. Dans une liste répétable (attaques, sorts…), l'appel
  // complet est %{Personnage|repeating_attack_-IdDeLigne_xxx}.

  const NOMS_SECTIONS = {
    "repeating_attack": "Attaques",
    "repeating_spell-cantrip": "Sorts mineurs",
    "repeating_inventory": "Inventaire",
    "repeating_traits": "Capacités",
    "repeating_resource": "Ressources",
    "repeating_npcaction": "Actions PNJ",
    "repeating_npcaction-l": "Actions légendaires PNJ",
    "repeating_npcreaction": "Réactions PNJ",
    "repeating_npctrait": "Traits PNJ",
  };

  function nomDeSection(groupe) {
    if (!groupe) return "Fiche";
    if (NOMS_SECTIONS[groupe]) return NOMS_SECTIONS[groupe];
    const niveau = groupe.match(/^repeating_spell-(\d)$/);
    if (niveau) return `Sorts niv. ${niveau[1]}`;
    return groupe.replace(/^repeating_/, "");
  }

  const nettoyer = (texte) => String(texte || "").replace(/\s+/g, " ").trim();

  /** Le document principal et les iframes de même origine (fiches récentes). */
  function documentsAccessibles() {
    const docs = [document];
    for (const cadre of document.querySelectorAll("iframe")) {
      try {
        if (cadre.contentDocument) docs.push(cadre.contentDocument);
      } catch {
        // iframe d'une autre origine : inaccessible
      }
    }
    return docs;
  }

  /** Le nom de l'élément de liste (nom de l'attaque, du sort…) dans une ligne répétable. */
  function nomDeLigne(ligne) {
    for (const el of ligne.querySelectorAll('[name^="attr_"]')) {
      const attr = el.getAttribute("name");
      if (!/name$/i.test(attr)) continue;
      const valeur = nettoyer("value" in el && el.tagName !== "BUTTON" ? el.value : el.textContent);
      if (valeur) return valeur;
    }
    return "";
  }

  // ------------------------------------------------------------
  // Résumé du personnage (PV, CA, caractéristiques…)
  // ------------------------------------------------------------
  //
  // Lu dans les champs de la fiche ouverte : chaque valeur y est un élément
  // name="attr_<attribut>" (champ de saisie, ou texte calculé par la fiche).

  const ATTRIBUTS_RESUME = [
    "hp", "hp_max", "hp_temp", "ac", "initiative_bonus", "speed",
    "strength", "strength_mod", "dexterity", "dexterity_mod", "constitution", "constitution_mod",
    "intelligence", "intelligence_mod", "wisdom", "wisdom_mod", "charisma", "charisma_mod",
  ];

  /**
   * Les fiches ouvertes : { racine, perso }. Selon la version de Roll20, la fiche est
   * directement dans sa fenêtre (.ui-dialog), ou dans une iframe de cette fenêtre.
   */
  function fichesOuvertes() {
    const aDesChamps = (r) => Boolean(r.querySelector('[name^="attr_"]'));
    const racines = [...document.querySelectorAll(".ui-dialog")].filter(aDesChamps);
    for (const doc of documentsAccessibles()) {
      if (doc !== document && aDesChamps(doc)) racines.push(doc);
    }
    return racines.map((racine) => ({ racine, perso: nomDuPersonnage(racine) }));
  }

  /** La fenêtre Roll20 qui contient cet élément ou ce document, en remontant hors de l'iframe. */
  function fenetreAutourDe(noeud) {
    const directe = noeud.closest && noeud.closest(".ui-dialog");
    if (directe) return directe;
    const doc = noeud.ownerDocument || noeud;
    if (doc === document) return null;
    const cadre = [...document.querySelectorAll("iframe")].find((c) => {
      try {
        return c.contentDocument === doc;
      } catch {
        return false;
      }
    });
    return cadre ? cadre.closest(".ui-dialog") : null;
  }

  /**
   * Nom du personnage : titre de la fenêtre, ou champ « nom » de la fiche.
   * On préfère celui qui figure parmi les personnages de « Parler en tant que » :
   * c'est le nom exact que %{Nom|…} attend.
   */
  function nomDuPersonnage(racine) {
    const fenetre = fenetreAutourDe(racine);
    const titre = fenetre && fenetre.querySelector(".ui-dialog-title");
    const candidats = [
      titre ? nettoyer(titre.textContent) : "",
      ...[...racine.querySelectorAll('[name="attr_character_name"]')].map(valeurDe),
    ].filter(Boolean);
    const connus = [...document.querySelectorAll("#speakingas option")]
      .filter((o) => o.value.startsWith("character|"))
      .map((o) => nettoyer(o.textContent));
    return candidats.find((c) => connus.includes(c)) || candidats[0] || null;
  }

  function valeurDe(el) {
    if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") {
      if (el.type === "checkbox" || el.type === "radio") return null;
      return nettoyer(el.value);
    }
    return nettoyer(el.textContent);
  }

  /** Jamais la fiche d'un autre : plusieurs joueurs peuvent avoir la leur ouverte sur cet écran. */
  function lireResume(perso) {
    const fiche = perso ? fichesOuvertes().find((f) => f.perso === perso) : null;
    return { ok: true, resume: fiche ? lireResumeDe(fiche) : null };
  }

  function lireResumeDe(fiche) {
    const { racine } = fiche;

    const valeurs = {};
    const manquants = [];
    for (const attribut of ATTRIBUTS_RESUME) {
      const champs = [...racine.querySelectorAll(`[name="attr_${attribut}"]`)];
      if (champs.length === 0) {
        manquants.push(attribut); // la fiche n'a pas de champ de ce nom
        continue;
      }
      // Champ présent mais vide (ex. : pas de PV temporaires) : valeur vide, pas une erreur.
      valeurs[attribut] = champs.map(valeurDe).find((v) => v) || "";
    }

    const resume = { perso: fiche.perso, valeurs, lu: Date.now() };
    if (manquants.length > 0) {
      // Pour retrouver les bons noms d'attributs si la fiche les nomme autrement.
      const proches = new Set();
      for (const el of racine.querySelectorAll('[name^="attr_"]')) {
        const nom = el.getAttribute("name").slice(5);
        if (/hp|ac|armor|init|speed|strength|dexterity|constitution|intelligence|wisdom|charisma/i.test(nom)) proches.add(nom);
        if (proches.size >= 60) break;
      }
      resume.manquants = manquants;
      resume.proches = [...proches];
    }
    return resume;
  }

  // ------------------------------------------------------------
  // Points de vie : écrits dans le champ de la fiche ouverte
  // ------------------------------------------------------------

  const champsDe = (racine, attribut) =>
    [...racine.querySelectorAll(`[name="attr_${attribut}"]`)].filter((e) => e.tagName === "INPUT");

  /** Remplit un champ de la fiche comme une saisie à la main : Roll20 enregistre au changement. */
  function saisir(champ, valeur) {
    champ.focus();
    champ.value = String(valeur);
    for (const type of ["input", "change"]) champ.dispatchEvent(new Event(type, { bubbles: true }));
    champ.blur();
    champ.dispatchEvent(new FocusEvent("blur"));
    champ.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  /** operation : "degats" (les PV temporaires d'abord), "soins" (sans dépasser le max) ou "fixer". */
  async function modifierPv({ perso, operation, valeur }) {
    const fiches = fichesOuvertes();
    if (fiches.length === 0) return { ok: false, erreur: "ouvrez la fiche du personnage dans Roll20 sur le PC" };
    // On écrit : pas question de se rabattre sur la fiche d'un autre personnage.
    const fiche = fiches.find((f) => f.perso === perso);
    if (!fiche) return { ok: false, erreur: `la fiche de ${perso} n'est pas ouverte sur le PC` };

    const trouver = (attribut) => {
      const champs = champsDe(fiche.racine, attribut).filter((c) => !c.disabled && !c.readOnly);
      return champs.find(estVisible) || champs.find((c) => c.type !== "hidden") || null;
    };
    const lire = (champ) => (champ && champ.value.trim() !== "" ? Number(champ.value) : NaN);

    const champPv = trouver("hp");
    if (!champPv) return { ok: false, erreur: "champ des PV introuvable ou non modifiable sur la fiche" };
    const avant = lire(champPv);
    if (operation !== "fixer" && Number.isNaN(avant)) return { ok: false, erreur: "les PV actuels de la fiche sont vides" };

    let apres;
    if (operation === "fixer") {
      apres = valeur;
    } else if (operation === "soins") {
      const max = Number(lireResumeDe(fiche).valeurs.hp_max);
      // Déjà au-dessus du max : un soin ne doit pas faire baisser les PV.
      apres = max > 0 ? Math.max(avant, Math.min(max, avant + valeur)) : avant + valeur;
    } else {
      const champTemp = trouver("hp_temp");
      const temp = lire(champTemp) || 0;
      const absorbes = Math.min(Math.max(temp, 0), valeur);
      if (absorbes > 0) saisir(champTemp, temp - absorbes);
      apres = Math.max(0, avant - (valeur - absorbes));
    }
    if (apres !== avant) saisir(champPv, apres);

    // La fiche a pu se redessiner : on relit le champ avant de confirmer.
    await attendre(400);
    const relu = lire(trouver("hp"));
    if (relu !== apres) return { ok: false, erreur: `la fiche affiche ${relu} PV au lieu de ${apres}` };
    return { ok: true, pv: { avant, apres }, resume: lireResumeDe(fiche) };
  }

  /** Le bouton, ou un parent jusqu'à `limite` (exclue), est-il caché en CSS ? */
  function masqueParLaFiche(bouton, limite) {
    const vue = bouton.ownerDocument.defaultView;
    for (let el = bouton; el && el !== limite; el = el.parentElement) {
      const style = vue.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return true;
    }
    return false;
  }

  /**
   * Ce que la fiche sait d'un sort. Les dégâts d'un sort ne sont pas sur sa ligne, mais sur
   * une attaque que la fiche crée pour lui et dont elle garde l'identifiant (spellattackid).
   * Une valeur null veut dire « champ absent », à ne pas confondre avec « vide ».
   */
  function infosSort(ligne, groupe) {
    const lire = (attribut) => {
      const champs = [...ligne.querySelectorAll(`[name="attr_${attribut}"]`)];
      return champs.length === 0 ? null : champs.map(valeurDe).find((v) => v) || "";
    };
    const niveau = Number((groupe.match(/^repeating_spell-(\d)$/) || [])[1]) || 0;
    const des = lire("spellhldie");
    const texte = lire("spellathigherlevels");
    const attaque = lire("spellattack");
    const soin = lire("spellhealing");
    return {
      niveau, // 0 : sort mineur
      attaque: lire("spellattackid"),
      ameliorable: niveau > 0 && (des === null && texte === null ? null : Boolean(des || texte)),
      jetAttaque: attaque === null ? null : !["", "None"].includes(attaque),
      soin: Boolean(soin) && !lire("spelldamage"),
    };
  }

  /** Le plus haut niveau pour lequel le personnage a des emplacements, ou null si la fiche ne le dit pas. */
  function niveauMaxDesSorts(racine) {
    for (let n = 9; n >= 1; n--) {
      const champs = [...racine.querySelectorAll(`[name="attr_lvl${n}_slots_total"]`)];
      if (champs.some((c) => Number(valeurDe(c)) > 0)) return n;
    }
    return null;
  }

  /** Les personnages dont la fiche est ouverte, et les boutons de la seule fiche demandée. */
  function listerBoutons(persoVoulu) {
    const boutons = [];
    const persos = new Set(fichesOuvertes().map((f) => f.perso).filter(Boolean));
    let boutonsVus = 0;
    const vus = new Set();

    const sorts = new Map(); // ligne → infosSort
    const noms = new Map(); // racine de fiche → nom, pour ne le chercher qu'une fois

    for (const doc of documentsAccessibles()) {
      for (const b of doc.querySelectorAll('button[type="roll"], button[name^="roll_"]')) {
        const nomBrut = b.getAttribute("name") || "";
        if (!nomBrut.startsWith("roll_")) continue;
        const nom = nomBrut.slice("roll_".length);

        const conteneur = b.closest("[data-groupname]");
        const ligne = b.closest("[data-reprowid]");
        const groupe = conteneur && ligne ? conteneur.getAttribute("data-groupname") : null;
        const appel = groupe ? `${groupe}_${ligne.getAttribute("data-reprowid")}_${nom}` : nom;

        const racine = b.closest(".ui-dialog") || doc;
        if (!noms.has(racine)) noms.set(racine, nomDuPersonnage(racine));
        const perso = noms.get(racine);
        boutonsVus++;
        if (perso) persos.add(perso);
        if (!persoVoulu || perso !== persoVoulu) continue;

        const cle = `${perso}|${appel}`;
        if (vus.has(cle)) continue;
        vus.add(cle);

        const texteBouton = nettoyer(b.textContent || b.getAttribute("title") || b.getAttribute("aria-label"));
        const libelleLigne = groupe ? nomDeLigne(ligne) : "";
        if (groupe && /^repeating_spell-(cantrip|\d)$/.test(groupe) && !sorts.has(ligne)) {
          sorts.set(ligne, infosSort(ligne, groupe));
        }

        boutons.push({
          perso,
          section: nomDeSection(groupe),
          groupe,
          ligne: groupe ? ligne.getAttribute("data-reprowid") : null,
          nom,
          libelle: (libelleLigne || texteBouton || nom).slice(0, 60),
          texte: texteBouton.slice(0, 40),
          sort: sorts.get(ligne),
          appel,
          visible: estVisible(b),
          // Masqué par la fiche elle-même (bouton technique), et non parce que
          // son onglet est fermé : on ne regarde que l'intérieur de la ligne.
          masque: masqueParLaFiche(b, groupe ? ligne : b.parentElement && b.parentElement.parentElement),
        });
        if (boutons.length >= 400) break;
      }
    }

    const fiche = persoVoulu && fichesOuvertes().find((f) => f.perso === persoVoulu);
    const resultat = {
      ok: true,
      persos: [...persos],
      boutons,
      niveauMaxSorts: fiche ? niveauMaxDesSorts(fiche.racine) : null,
    };
    if (boutonsVus === 0) {
      // Rien trouvé : on décrit ce qu'on voit pour corriger les sélecteurs.
      resultat.indices = {
        fenetres: [...document.querySelectorAll(".ui-dialog-title")].map((t) => nettoyer(t.textContent)).slice(0, 10),
        boutonsRoll: document.querySelectorAll('button[type="roll"]').length,
        boutonsNommes: [...document.querySelectorAll("button[name]")].slice(0, 10).map((x) => x.getAttribute("name")),
        iframes: documentsAccessibles().length - 1,
        iframesTotal: document.querySelectorAll("iframe").length,
      };
    }
    return resultat;
  }

  // ------------------------------------------------------------
  // Barre des fiches : les ranger sans les fermer
  // ------------------------------------------------------------
  //
  // PJPoche a besoin que les fiches soient ouvertes, pas qu'elles soient visibles. « Ranger »
  // décale la fenêtre hors de l'écran : elle garde sa taille et tout ce qu'elle contient,
  // donc la lecture, les PV et les jets marchent comme si elle était affichée.
  // (display: none changerait ce que la fiche considère comme visible.)

  const PERIODE_BARRE_MS = 1000;
  const rangees = new Map(); // fenêtre → z-index au moment du rangement
  let barreFiches = null;
  let contenuBarre = "";

  /** Les fenêtres de fiche ouvertes dans la page : { fenetre, perso }. */
  function fenetresDeFiche() {
    const vues = new Map();
    for (const { racine, perso } of fichesOuvertes()) {
      const fenetre = fenetreAutourDe(racine);
      if (fenetre && perso && !vues.has(fenetre) && getComputedStyle(fenetre).display !== "none") vues.set(fenetre, perso);
    }
    return [...vues].map(([fenetre, perso]) => ({ fenetre, perso }));
  }

  function rangerFiche(fenetre) {
    fenetre.style.setProperty("translate", "-300vw 0", "important");
    rangees.set(fenetre, fenetre.style.zIndex);
  }

  function sortirFiche(fenetre) {
    fenetre.style.removeProperty("translate");
    rangees.delete(fenetre);
  }

  /** Affiche cette fiche devant les autres fenêtres, et range les autres fiches. */
  function montrerSeule(fenetre) {
    for (const f of fenetresDeFiche()) if (f.fenetre !== fenetre) rangerFiche(f.fenetre);
    sortirFiche(fenetre);
    const plans = [...document.querySelectorAll(".ui-dialog")].map((d) => Number(getComputedStyle(d).zIndex) || 0);
    fenetre.style.zIndex = String(Math.max(...plans) + 1);
  }

  function boutonBarre(texte, enfonce, action) {
    const b = document.createElement("button");
    b.type = "button";
    b.style.cssText =
      "all: initial; box-sizing: border-box; max-width: 180px; padding: 6px 12px; border-radius: 7px; cursor: pointer; " +
      "font: 600 14px/1.3 system-ui, sans-serif; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; " +
      (enfonce ? "background: #fff; color: #241a18;" : "background: transparent; color: #fff;");
    b.textContent = texte;
    b.addEventListener("focus", () => (b.style.outline = b.matches(":focus-visible") ? "2px solid #ffd27a" : "none"));
    b.addEventListener("blur", () => (b.style.outline = "none"));
    b.addEventListener("click", () => {
      action();
      rafraichirBarre();
    });
    return b;
  }

  function rafraichirBarre() {
    const fiches = fenetresDeFiche();
    for (const [fenetre, plan] of rangees) {
      // Fermée, ou remise au premier plan par Roll20 (rouverte depuis le journal) : elle redevient normale.
      if (!fiches.some((f) => f.fenetre === fenetre) || fenetre.style.zIndex !== plan) sortirFiche(fenetre);
    }

    const contenu = JSON.stringify([langue, ...fiches.map((f) => [f.perso, rangees.has(f.fenetre)])]);
    if (contenu === contenuBarre && (fiches.length === 0 || barreFiches?.isConnected)) return;
    contenuBarre = contenu;
    barreFiches?.remove();
    if (fiches.length === 0) return;

    barreFiches = bloc(
      "position: fixed; bottom: 8px; left: 50%; transform: translateX(-50%); z-index: 2147483646; display: flex; flex-wrap: wrap; " +
      "justify-content: center; align-items: center; gap: 2px; max-width: 60vw; padding: 4px; border-radius: 10px; " +
      "background: rgba(36,26,24,.92); box-shadow: 0 2px 10px rgba(0,0,0,.4); pointer-events: auto;"
    );
    barreFiches.id = "pjpoche-fiches";
    barreFiches.setAttribute("role", "toolbar");
    barreFiches.setAttribute("aria-label", TEXTES[langue].barre);
    for (const { fenetre, perso } of fiches) {
      const affichee = !rangees.has(fenetre);
      const b = boutonBarre(perso, affichee, () => (rangees.has(fenetre) ? montrerSeule(fenetre) : rangerFiche(fenetre)));
      b.title = affichee ? TEXTES[langue].ranger(perso) : TEXTES[langue].afficher(perso);
      b.setAttribute("aria-pressed", String(affichee));
      barreFiches.append(b);
    }
    if (fiches.length > 1 && fiches.some((f) => !rangees.has(f.fenetre))) {
      const tout = boutonBarre(TEXTES[langue].toutRanger, false, () => fenetresDeFiche().forEach((f) => rangerFiche(f.fenetre)));
      tout.style.color = "#ffd27a";
      tout.title = TEXTES[langue].aideToutRanger;
      barreFiches.append(tout);
    }
    document.body.append(barreFiches);
  }

  if (EST_CADRE_PRINCIPAL) {
    setInterval(() => {
      try {
        rafraichirBarre();
      } catch {
        // La barre est un confort : elle ne doit jamais gêner les jets.
      }
    }, PERIODE_BARRE_MS);
  }

  // ------------------------------------------------------------
  // Liaison avec l'extension
  // ------------------------------------------------------------

  // Exposé pour la page de test locale (outils/maquette-roll20.html).
  window.__pjpoche = { envoyerDansChat, lancerEtAnnoncer, diagnostiquer, trouverChat, listerBoutons, lireResume, modifierPv, chacunSonTour, changerLangue };

  const chromeDispo = typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage;
  if (!chromeDispo) return;

  chrome.runtime.onMessage.addListener((msg, _expediteur, repondre) => {
    if (!msg || !["commande", "diagnostic", "boutons", "resume", "pv"].includes(msg.type)) return false;

    if (msg.type === "pv") {
      if (!EST_CADRE_PRINCIPAL) return false;
      chacunSonTour(() => modifierPv(msg)).then(repondre, (e) => repondre({ ok: false, erreur: `écriture des PV impossible : ${e?.message || e}` }));
      return true;
    }

    // Fiche : seul le cadre principal répond (il fouille aussi les iframes).
    if (msg.type === "boutons" || msg.type === "resume") {
      if (!EST_CADRE_PRINCIPAL) return false;
      try {
        if (msg.type === "resume") {
          repondre(lireResume(msg.perso));
        } else {
          const reponse = listerBoutons(msg.perso);
          reponse.resume = lireResume(msg.perso).resume;
          if (!reponse.resume && reponse.boutons.length > 0) {
            // Boutons trouvés mais aucun champ attr_ : on montre les noms de champs réels.
            reponse.indicesResume = documentsAccessibles().map((d) => ({
              cadre: d === document ? "page" : "iframe",
              champs: [...new Set([...d.querySelectorAll("input[name], span[name], [data-attr]")].map(
                (e) => e.getAttribute("name") || e.getAttribute("data-attr")))].slice(0, 60),
            }));
          }
          repondre(reponse);
        }
      } catch (e) {
        repondre({ ok: false, erreur: `lecture de la fiche impossible : ${e && e.message ? e.message : e}` });
      }
      return false;
    }

    const chatIci = Boolean(trouverChat());

    // Plusieurs cadres reçoivent le message : seul celui qui a le chat répond.
    // Le cadre principal répond quand même, un peu plus tard, si personne n'a le chat.
    if (!chatIci && !EST_CADRE_PRINCIPAL) return false;

    if (msg.type === "diagnostic") {
      if (chatIci) {
        repondre({ ok: true, diagnostic: diagnostiquer() });
        return false;
      }
      setTimeout(() => repondre({ ok: true, diagnostic: diagnostiquer() }), 400);
      return true;
    }

    if (!chatIci) {
      // Laisse le temps à un cadre qui a le chat de confirmer son envoi (~600 ms max).
      setTimeout(
        () => repondre({ ok: false, erreur: "zone de chat introuvable", diagnostic: diagnostiquer() }),
        1500
      );
      return true;
    }

    chacunSonTour(() => lancerEtAnnoncer(msg)).then(repondre, (e) =>
      repondre({ ok: false, erreur: `exception : ${e && e.message ? e.message : e}` })
    );
    return true; // réponse asynchrone
  });

  // Signe de vie : réveille le service worker tant que la partie est ouverte.
  if (EST_CADRE_PRINCIPAL) {
    const signeDeVie = () => {
      try {
        chrome.runtime.sendMessage({ type: "signe-de-vie" }).then((r) => changerLangue(r?.langue)).catch(() => {});
      } catch {
        // extension rechargée : ce script est orphelin, on arrête
        clearInterval(minuterie);
      }
    };
    const minuterie = setInterval(signeDeVie, 20000);
    signeDeVie();
  }
})();
