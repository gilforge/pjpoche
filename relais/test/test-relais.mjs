// Test de bout en bout du relais, avec une fausse extension et un faux téléphone.
// Lance : npm test (depuis relais/)

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import WebSocket from "ws";

const PORT = Number(process.env.PORT_TEST) || 8799;
const CLE = "cle-de-test";
const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// EXE=chemin/vers/PJPoche.exe teste le programme Windows au lieu du serveur Node.js.
const [programme, options] = process.env.EXE
  ? [path.resolve(process.env.EXE), ["--sans-fenetre"]]
  : [process.execPath, ["serveur.js"]];
const serveur = spawn(programme, options, {
  cwd: RACINE,
  env: {
    ...process.env, PORT: String(PORT), CLE, SANS_QR: "1", DELAI_ACK_MS: "600",
    PJPOCHE_PORT: String(PORT), PJPOCHE_CLE: CLE, PJPOCHE_DELAI_ACK_MS: "600",
    PJPOCHE_DONNEES: path.join(os.tmpdir(), "pjpoche-test"),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let journalServeur = "";
serveur.stdout.on("data", (d) => (journalServeur += d));
serveur.stderr.on("data", (d) => (journalServeur += d));

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

/** Client WebSocket qui met les messages reçus dans une file. */
function client(chemin, options = {}) {
  return new Promise((resoudre, rejeter) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}${chemin}`, options);
    const file = [];
    const attenteurs = [];
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      const i = attenteurs.findIndex((a) => a.filtre(msg));
      if (i >= 0) attenteurs.splice(i, 1)[0].resoudre(msg);
      else file.push(msg);
    });
    ws.prochain = (filtre = () => true, delai = 2000) => {
      const i = file.findIndex(filtre);
      if (i >= 0) return Promise.resolve(file.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const a = { filtre, resoudre: res };
        attenteurs.push(a);
        setTimeout(() => rej(new Error(`rien reçu sur ${chemin} en ${delai} ms`)), delai);
      });
    };
    ws.envoyer = (o) => ws.send(JSON.stringify(o));
    ws.on("open", () => resoudre(ws));
    ws.on("error", rejeter);
  });
}

const resultats = [];
async function cas(nom, fn) {
  try {
    await fn();
    resultats.push(`  ok   ${nom}`);
  } catch (e) {
    resultats.push(`  ÉCHEC ${nom}\n       ${e.message}`);
    process.exitCode = 1;
  }
}

try {
  // Attendre que le serveur écoute.
  for (let i = 0; i < 50 && !journalServeur.includes("relais démarré"); i++) await attendre(100);

  await cas("la page téléphone est servie", async () => {
    const r = await fetch(`http://127.0.0.1:${PORT}/`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /PJPoche/);
  });

  await cas("pas d'accès aux fichiers hors de public/", async () => {
    const r = await fetch(`http://127.0.0.1:${PORT}/..%2Fserveur.js`);
    assert.notEqual(r.status, 200);
  });

  await cas("téléphone refusé sans la bonne clé", async () => {
    await assert.rejects(client("/telephone?cle=mauvaise"));
  });

  if (process.env.EXE) {
    await cas("une page web ne peut pas se faire passer pour l'extension", async () => {
      await assert.rejects(client("/pont", { origin: "https://exemple.fr" }));
      const ext = await client("/pont", { origin: "chrome-extension://abcdef" });
      ext.close();
      await attendre(100);
    });
  }

  const tel = await client(`/telephone?cle=${CLE}`);

  await cas("le téléphone voit que l'extension est absente", async () => {
    const etat = await tel.prochain((m) => m.type === "etat");
    assert.equal(etat.pont, false);
    assert.equal(typeof etat.version, "number", "le relais annonce sa version");
  });

  await cas("action sans extension → erreur claire", async () => {
    tel.envoyer({ type: "action", id: "a1", action: { genre: "chat", texte: "/r 1d20" } });
    const ack = await tel.prochain((m) => m.id === "a1");
    assert.equal(ack.ok, false);
    assert.match(ack.erreur, /extension non connectée/);
  });

  const pont = await client("/pont");

  await cas("l'extension reçoit la langue à afficher", async () => {
    const ping = await pont.prochain((m) => m.type === "ping");
    assert.ok(["fr", "en"].includes(ping.langue), `langue reçue : ${ping.langue}`);
  });

  await cas("le téléphone voit l'extension arriver", async () => {
    const etat = await tel.prochain((m) => m.type === "etat");
    assert.equal(etat.pont, true);
  });

  await cas("jet de chat : transmis, accusé renvoyé au téléphone", async () => {
    tel.envoyer({ type: "action", id: "a2", action: { genre: "chat", texte: "%{Thorin|initiative}\nsuite", enTantQue: "Thorin", annonce: "Initiative" } });
    const cmd = await pont.prochain((m) => m.type === "commande");
    assert.equal(cmd.id, "a2");
    assert.equal(cmd.texte, "%{Thorin|initiative} suite", "les retours à la ligne sont aplatis");
    assert.equal(cmd.enTantQue, "Thorin");
    assert.equal(cmd.annonce, "Initiative");
    pont.envoyer({ type: "ack", id: "a2", ok: true, strategie: "classique" });
    const ack = await tel.prochain((m) => m.id === "a2");
    assert.equal(ack.ok, true);
    assert.equal(ack.strategie, "classique");
  });

  await cas("sort : niveau de lancement transmis, valeurs invalides refusées", async () => {
    tel.envoyer({ type: "action", id: "s1", action: { genre: "chat", texte: "%{Thorin|x}", enTantQue: "Thorin", niveau: 3 } });
    const cmd = await pont.prochain((m) => m.id === "s1");
    assert.equal(cmd.niveau, 3);
    pont.envoyer({ type: "ack", id: "s1", ok: true, niveau: 3 });
    assert.equal((await tel.prochain((m) => m.id === "s1")).niveau, 3);
    for (const [id, niveau] of [["s2", 0], ["s3", 10], ["s4", "a"]]) {
      tel.envoyer({ type: "action", id, action: { genre: "chat", texte: "x", niveau } });
      assert.match((await tel.prochain((m) => m.id === id)).erreur, /niveau de sort invalide/);
    }
  });

  await cas("PV : opération transmise à l'extension", async () => {
    tel.envoyer({ type: "action", id: "a3", action: { genre: "pv", operation: "degats", perso: "Thorin", valeur: 5 } });
    const cmd = await pont.prochain((m) => m.id === "a3");
    assert.deepEqual(cmd, { type: "pv", perso: "Thorin", operation: "degats", valeur: 5, id: "a3" });
    pont.envoyer({ type: "ack", id: "a3", ok: true, pv: { avant: 17, apres: 12 } });
    const ack = await tel.prochain((m) => m.id === "a3");
    assert.equal(ack.pv.apres, 12);
  });

  await cas("PV : valeurs et opérations invalides refusées", async () => {
    for (const [id, champs] of [["a4", { operation: "degats", valeur: -5 }], ["a5", { operation: "autre", valeur: 5 }]]) {
      tel.envoyer({ type: "action", id, action: { genre: "pv", perso: "Thorin", ...champs } });
      const ack = await tel.prochain((m) => m.id === id);
      assert.equal(ack.ok, false);
    }
  });

  await cas("diagnostic transmis", async () => {
    tel.envoyer({ type: "action", id: "a6", action: { genre: "diagnostic" } });
    const cmd = await pont.prochain((m) => m.id === "a6");
    assert.equal(cmd.type, "diagnostic");
    pont.envoyer({ type: "ack", id: "a6", ok: true, diagnostic: { chatTrouve: true } });
    const ack = await tel.prochain((m) => m.id === "a6");
    assert.equal(ack.diagnostic.chatTrouve, true);
  });

  await cas("lecture des boutons de la fiche transmise", async () => {
    tel.envoyer({ type: "action", id: "a8", action: { genre: "boutons", perso: "Thorin" } });
    const cmd = await pont.prochain((m) => m.id === "a8");
    assert.deepEqual(cmd, { type: "boutons", perso: "Thorin", id: "a8" });
    const boutons = [{ perso: "Thorin", section: "Attaques", libelle: "Hache", appel: "repeating_attack_-M1_attack", visible: true }];
    pont.envoyer({ type: "ack", id: "a8", ok: true, boutons });
    const ack = await tel.prochain((m) => m.id === "a8");
    assert.deepEqual(ack.boutons, boutons);
  });

  await cas("relecture du résumé transmise avec le nom du personnage", async () => {
    tel.envoyer({ type: "action", id: "a9", action: { genre: "resume", perso: "Thorin" } });
    const cmd = await pont.prochain((m) => m.id === "a9");
    assert.equal(cmd.type, "resume");
    assert.equal(cmd.perso, "Thorin");
    pont.envoyer({ type: "ack", id: "a9", ok: true, resume: { perso: "Thorin", valeurs: { hp: "12" } } });
    const ack = await tel.prochain((m) => m.id === "a9");
    assert.equal(ack.resume.valeurs.hp, "12");
  });

  await cas("extension muette → délai dépassé signalé", async () => {
    tel.envoyer({ type: "action", id: "a7", action: { genre: "chat", texte: "/r 1d6" } });
    await pont.prochain((m) => m.id === "a7");
    const ack = await tel.prochain((m) => m.id === "a7", 3000);
    assert.equal(ack.ok, false);
    assert.match(ack.erreur, /délai dépassé/);
  });

  await cas("extension qui part → le téléphone le voit", async () => {
    pont.close();
    const etat = await tel.prochain((m) => m.type === "etat" && m.pont === false);
    assert.equal(etat.pont, false);
  });

  tel.close();
} finally {
  serveur.kill();
  console.log("Relais :");
  console.log(resultats.join("\n"));
  if (process.exitCode) console.log("\n--- journal du serveur ---\n" + journalServeur);
}
