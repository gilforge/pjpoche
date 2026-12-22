// Service worker de l'extension : tient la connexion au relais local
// et transmet chaque commande à l'onglet Roll20 ouvert.
//
// La WebSocket vit ici, et pas dans la page Roll20 : ainsi ni la politique
// de sécurité (CSP) de Roll20 ni le blocage « contenu mixte » (ws:// depuis
// une page https) ne peuvent l'empêcher.

// 127.0.0.1 plutôt que localhost : sous Windows, localhost peut tenter l'IPv6 (::1)
// alors que le relais écoute en IPv4.
const URL_RELAIS = "ws://127.0.0.1:8787/pont";
const MOTIF_ONGLET_ROLL20 = "https://app.roll20.net/editor*";

let ws = null;
let delaiReconnexion = 1000;
let reconnexionPrevue = null;
let langue = null; // donnée par PJPoche ; à défaut, celle du navigateur

// ------------------------------------------------------------
// Connexion au relais
// ------------------------------------------------------------

function connecter() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(reconnexionPrevue);
  reconnexionPrevue = null;

  try {
    ws = new WebSocket(URL_RELAIS);
  } catch (e) {
    console.warn("[pont] connexion impossible :", e);
    prevoirReconnexion();
    return;
  }

  ws.onopen = () => {
    console.log("[pont] connecté au relais");
    delaiReconnexion = 1000;
    afficherEtat(true);
  };

  ws.onmessage = async (evenement) => {
    let msg;
    try {
      msg = JSON.parse(evenement.data);
    } catch {
      return;
    }
    if (msg.type === "ping") {
      envoyer({ type: "pong" });
      if (msg.langue && msg.langue !== langue) {
        langue = msg.langue;
        afficherEtat(true);
      }
      return;
    }
    if (["commande", "diagnostic", "boutons", "resume", "pv"].includes(msg.type)) {
      const reponse = await transmettreAOnglet(msg);
      envoyer({ type: "ack", id: msg.id, ...reponse });
    }
  };

  ws.onclose = () => {
    console.log("[pont] déconnecté du relais");
    ws = null;
    afficherEtat(false);
    prevoirReconnexion();
  };

  ws.onerror = () => {
    // onclose suit toujours : la reconnexion se fait là.
  };
}

function prevoirReconnexion() {
  if (reconnexionPrevue) return;
  reconnexionPrevue = setTimeout(() => {
    reconnexionPrevue = null;
    connecter();
  }, delaiReconnexion);
  delaiReconnexion = Math.min(delaiReconnexion * 2, 15000);
}

function envoyer(objet) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(objet));
}

function afficherEtat(connecte) {
  chrome.action.setBadgeText({ text: connecte ? "ON" : "OFF" });
  chrome.action.setBadgeBackgroundColor({ color: connecte ? "#2e7d32" : "#9e9e9e" });
  const francais = langue ? langue === "fr" : /^fr/i.test(navigator.language);
  chrome.action.setTitle({
    title: francais
      ? connecte ? "PJPoche : relié" : "PJPoche : introuvable (lancez PJPoche)"
      : connecte ? "PJPoche: connected" : "PJPoche: not found (start PJPoche)",
  });
}

// ------------------------------------------------------------
// Transmission à l'onglet Roll20
// ------------------------------------------------------------

async function transmettreAOnglet(msg) {
  const onglets = await chrome.tabs.query({ url: MOTIF_ONGLET_ROLL20 });
  if (onglets.length === 0) {
    return { ok: false, erreur: "aucun onglet Roll20 (app.roll20.net/editor) ouvert" };
  }
  // S'il y en a plusieurs, on prend celui qui a servi le plus récemment.
  onglets.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const onglet = onglets[0];

  try {
    const reponse = await chrome.tabs.sendMessage(onglet.id, msg);
    if (!reponse) return { ok: false, erreur: "l'onglet Roll20 n'a pas répondu" };
    return reponse;
  } catch (e) {
    return {
      ok: false,
      erreur: "script absent de l'onglet Roll20 : rechargez la page Roll20 (F5) après avoir installé l'extension",
      details: String(e && e.message ? e.message : e),
    };
  }
}

// ------------------------------------------------------------
// Réveils : un service worker MV3 s'endort après ~30 s d'inactivité.
// Les pings du relais le gardent éveillé tant que la connexion vit ;
// ces événements le relancent sinon.
// ------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("reveil", { periodInMinutes: 0.5 });
  connecter();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("reveil", { periodInMinutes: 0.5 });
  connecter();
});

chrome.alarms.onAlarm.addListener((alarme) => {
  if (alarme.name === "reveil") connecter();
});

// La page Roll20 envoie un signe de vie régulier (voir roll20.js).
chrome.runtime.onMessage.addListener((msg, _expediteur, repondre) => {
  if (msg && msg.type === "signe-de-vie") {
    connecter();
    repondre({ relais: Boolean(ws && ws.readyState === WebSocket.OPEN), langue });
  }
});

afficherEtat(false);
connecter();
