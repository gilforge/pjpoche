// Relais PJPoche
// ------------------------------------------------------------
// Fait passer les actions du téléphone vers l'extension Chrome
// ouverte sur Roll20, et renvoie l'accusé de réception au téléphone.
//
//   Téléphone ──ws /telephone?cle=…──▶ relais ──ws /pont──▶ extension ──▶ chat Roll20
//
// - /pont        : l'extension. Acceptée uniquement depuis cette machine (loopback).
// - /telephone   : la page téléphone. Exige la clé affichée au démarrage.
// - le reste     : fichiers statiques de public/ (la page téléphone).

import http from "node:http";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const DOSSIER = path.dirname(fileURLToPath(import.meta.url));
const DOSSIER_PUBLIC = path.join(DOSSIER, "public");
const FICHIER_CLE = path.join(DOSSIER, ".cle");

const PORT = Number(process.env.PORT) || 8787;
const CLE = process.env.CLE || lireOuCreerCle();
const DELAI_ACK_MS = Number(process.env.DELAI_ACK_MS) || 8000;
/**
 * Version du dialogue relais ↔ page téléphone. La page est relue sur le disque à chaque
 * chargement, mais le relais garde son code tant qu'on ne le relance pas : la page compare
 * ce numéro au sien et prévient si le relais est périmé. À augmenter avec public/app.js.
 */
const VERSION_PROTOCOLE = 7;
const INTERVALLE_PING_MS = 20000;

/**
 * La clé est gardée d'un lancement à l'autre (fichier .cle) : le téléphone
 * n'a pas à rescanner le QR code à chaque démarrage. Supprimer .cle en crée une neuve.
 */
function lireOuCreerCle() {
  if (existsSync(FICHIER_CLE)) {
    const cle = readFileSync(FICHIER_CLE, "utf8").trim();
    if (cle) return cle;
  }
  const cle = crypto.randomBytes(9).toString("base64url");
  writeFileSync(FICHIER_CLE, cle + "\n", "utf8");
  return cle;
}
const TYPES_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

// ------------------------------------------------------------
// Construction des commandes de chat
// ------------------------------------------------------------

/** Un texte de chat tient sur une ligne : les retours à la ligne enverraient plusieurs messages. */
function nettoyerTexte(texte) {
  return String(texte ?? "").replace(/[\r\n]+/g, " ").trim();
}

/**
 * Transforme une action structurée venue du téléphone en message pour l'extension.
 * Renvoie { message } ou { erreur }.
 */
function construireCommande(action) {
  if (!action || typeof action !== "object") return { erreur: "action absente" };

  switch (action.genre) {
    case "chat": {
      const texte = nettoyerTexte(action.texte);
      if (!texte) return { erreur: "texte vide" };
      if (texte.length > 2000) return { erreur: "texte trop long (2000 caractères max)" };
      // Niveau de lancement d'un sort : l'extension le donne à Roll20 s'il le demande.
      const niveau = action.niveau == null ? null : Number(action.niveau);
      if (niveau !== null && !(Number.isInteger(niveau) && niveau >= 1 && niveau <= 9)) return { erreur: "niveau de sort invalide" };
      return {
        message: {
          type: "commande",
          texte,
          enTantQue: nettoyerTexte(action.enTantQue) || null,
          // Affiché sur l'écran du PC à côté du nom. Absent pour une commande libre (peut être un chuchotement).
          annonce: nettoyerTexte(action.annonce).slice(0, 80) || null,
          ...(niveau ? { niveau } : {}),
        },
      };
    }

    case "pv": {
      // Écrits par l'extension dans la fiche ouverte (aucun script Mod nécessaire).
      const perso = nettoyerTexte(action.perso);
      const valeur = Number(action.valeur);
      if (!perso) return { erreur: "nom du personnage manquant" };
      if (!["degats", "soins", "fixer"].includes(action.operation)) return { erreur: "opération sur les PV inconnue" };
      if (!Number.isInteger(valeur) || valeur < 0 || valeur > 9999) return { erreur: "nombre de PV invalide" };
      return { message: { type: "pv", perso, operation: action.operation, valeur } };
    }

    case "diagnostic":
      return { message: { type: "diagnostic" } };

    case "boutons":
      // Personnages dont la fiche est ouverte, et boutons de jet de celui demandé.
      return { message: { type: "boutons", perso: nettoyerTexte(action.perso) || null } };

    case "resume":
      // PV, CA, caractéristiques… lus sur la fiche ouverte.
      return { message: { type: "resume", perso: nettoyerTexte(action.perso) || null } };

    default:
      return { erreur: `genre d'action inconnu : ${action.genre} (relais périmé ? relancez-le)` };
  }
}

// ------------------------------------------------------------
// Serveur HTTP (page téléphone)
// ------------------------------------------------------------

const serveurHttp = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    let chemin = decodeURIComponent(url.pathname);
    if (chemin.endsWith("/")) chemin += "index.html";
    const fichier = path.normalize(path.join(DOSSIER_PUBLIC, chemin));
    if (!fichier.startsWith(DOSSIER_PUBLIC + path.sep)) {
      res.writeHead(403).end("Interdit");
      return;
    }
    const contenu = await readFile(fichier);
    res.writeHead(200, {
      "Content-Type": TYPES_MIME[path.extname(fichier)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(contenu);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Introuvable");
  }
});

// ------------------------------------------------------------
// WebSockets
// ------------------------------------------------------------

/** Langue de la barre des fiches dans Roll20 : LANGUE=en, sinon celle du système. */
const LANGUE = process.env.LANGUE || (/^fr/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? "fr" : "en");

const wss = new WebSocketServer({ noServer: true });

/** La connexion de l'extension (une seule : la plus récente gagne). */
let pont = null;
/** Les pages téléphone connectées. */
const telephones = new Set();
/** Actions en attente d'accusé : id → { telephone, minuterie }. */
const enAttente = new Map();

function envoyer(ws, objet) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(objet));
}

function diffuserEtat() {
  const etat = { type: "etat", pont: Boolean(pont), version: VERSION_PROTOCOLE };
  for (const t of telephones) envoyer(t, etat);
}

function estLocal(adresse) {
  return adresse === "127.0.0.1" || adresse === "::1" || adresse === "::ffff:127.0.0.1";
}

serveurHttp.on("upgrade", (req, socket, tete) => {
  const url = new URL(req.url, "http://localhost");
  const adresse = req.socket.remoteAddress;

  if (url.pathname === "/pont") {
    if (!estLocal(adresse)) {
      console.warn(`[pont] refusé : ${adresse} n'est pas cette machine`);
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, tete, (ws) => brancherPont(ws));
    return;
  }

  if (url.pathname === "/telephone") {
    if (url.searchParams.get("cle") !== CLE) {
      console.warn(`[téléphone] refusé : mauvaise clé depuis ${adresse}`);
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, tete, (ws) => brancherTelephone(ws, adresse));
    return;
  }

  socket.destroy();
});

function brancherPont(ws) {
  if (pont) {
    console.log("[pont] nouvelle extension : l'ancienne connexion est fermée");
    pont.close(4000, "remplacée");
  }
  pont = ws;
  console.log("[pont] extension connectée");
  diffuserEtat();

  const pinger = () => envoyer(ws, { type: "ping", langue: LANGUE });
  pinger();
  const ping = setInterval(pinger, INTERVALLE_PING_MS);

  ws.on("message", (donnees) => {
    let msg;
    try {
      msg = JSON.parse(donnees);
    } catch {
      return;
    }
    if (msg.type === "ack" && enAttente.has(msg.id)) {
      const { telephone, minuterie } = enAttente.get(msg.id);
      clearTimeout(minuterie);
      enAttente.delete(msg.id);
      if (!msg.resume || msg.boutons || msg.pv) console.log(`[ack] ${msg.id} ok=${msg.ok} ${msg.strategie || ""} ${msg.erreur || ""}`);
      envoyer(telephone, msg);
    }
  });

  ws.on("close", () => {
    clearInterval(ping);
    if (pont === ws) {
      pont = null;
      console.log("[pont] extension déconnectée");
      diffuserEtat();
    }
  });
}

function brancherTelephone(ws, adresse) {
  telephones.add(ws);
  console.log(`[téléphone] connecté depuis ${adresse} (${telephones.size} en tout)`);
  envoyer(ws, { type: "etat", pont: Boolean(pont), version: VERSION_PROTOCOLE });

  ws.on("message", (donnees) => {
    let msg;
    try {
      msg = JSON.parse(donnees);
    } catch {
      return;
    }
    if (msg.type !== "action") return;

    const id = String(msg.id || crypto.randomUUID());
    const repondre = (champs) => envoyer(ws, { type: "ack", id, ...champs });

    const { message, erreur } = construireCommande(msg.action);
    if (erreur) {
      repondre({ ok: false, erreur });
      return;
    }
    if (!pont) {
      repondre({ ok: false, erreur: "extension non connectée (Roll20 est-il ouvert sur le PC ?)" });
      return;
    }

    const minuterie = setTimeout(() => {
      enAttente.delete(id);
      repondre({ ok: false, erreur: "pas de réponse de l'extension (délai dépassé)" });
    }, DELAI_ACK_MS);
    enAttente.set(id, { telephone: ws, minuterie });

    // Le résumé est relu toutes les quelques secondes : inutile d'encombrer le journal.
    if (message.type !== "resume") {
      console.log(`[action] ${id} → ${message.type === "commande" ? message.texte : message.type}`);
    }
    envoyer(pont, { ...message, id });
  });

  ws.on("close", () => {
    telephones.delete(ws);
    for (const [id, attente] of enAttente) {
      if (attente.telephone === ws) {
        clearTimeout(attente.minuterie);
        enAttente.delete(id);
      }
    }
    console.log(`[téléphone] déconnecté (${telephones.size} restant)`);
  });
}

// ------------------------------------------------------------
// Démarrage
// ------------------------------------------------------------

function adressesReseau() {
  const resultat = [];
  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const i of interfaces || []) {
      if (i.family === "IPv4" && !i.internal) resultat.push(i.address);
    }
  }
  return resultat;
}

serveurHttp.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error("");
    console.error(`!!! Le port ${PORT} est déjà pris : un autre relais tourne sans doute déjà.`);
    console.error("    Fermez l'ancienne fenêtre du relais (ou Ctrl+C dedans), puis relancez npm start.");
    console.error("    Sinon, c'est l'ancienne version du relais qui continue de répondre.");
    console.error("");
    process.exit(1);
  }
  throw e;
});

serveurHttp.listen(PORT, "0.0.0.0", async () => {
  const adresses = adressesReseau();
  console.log("");
  console.log("=== PJPoche — relais démarré ===");
  console.log(`Extension : ws://localhost:${PORT}/pont`);
  console.log("Téléphone (même Wi-Fi) :");
  for (const a of adresses) console.log(`   http://${a}:${PORT}/?cle=${CLE}`);
  if (adresses.length === 0) console.log("   (aucune adresse réseau trouvée)");
  console.log(`Sur ce PC : http://localhost:${PORT}/?cle=${CLE}`);

  if (adresses.length > 0 && !process.env.SANS_QR) {
    try {
      const { default: qrcode } = await import("qrcode-terminal");
      console.log("\nScannez avec le téléphone :");
      qrcode.generate(`http://${adresses[0]}:${PORT}/?cle=${CLE}`, { small: true });
    } catch {
      // QR facultatif
    }
  }
  console.log("");
});
