//! Le relais : sert la page téléphone et fait passer les actions vers l'extension du navigateur.
//!
//!   Téléphone ──ws /telephone?cle=…──▶ relais ──ws /pont──▶ extension ──▶ chat Roll20
//!
//! - /pont      : l'extension. Acceptée uniquement depuis ce PC, et jamais depuis une page web.
//! - /telephone : la page téléphone. Exige la clé du QR code.
//! - le reste   : les fichiers de relais/public, embarqués dans le programme.

use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use axum::Router;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use include_dir::{Dir, include_dir};
use serde_json::{Map, Value, json};
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use tokio::time::Instant;

static PAGE: Dir = include_dir!("$CARGO_MANIFEST_DIR/../relais/public");

/// Version du dialogue avec la page téléphone : doit valoir VERSION_ATTENDUE de public/app.js.
const VERSION_PROTOCOLE: u32 = 7;
const INTERVALLE_PING: Duration = Duration::from_secs(20);
/// Un téléphone muet depuis ce temps (écran éteint, Wi-Fi perdu) est considéré comme parti.
const SILENCE_MAX: Duration = Duration::from_secs(65);

pub enum Nouvelle {
    /// Le port est ouvert, les téléphones peuvent se connecter.
    Pret,
    /// Le port est déjà pris : on réessaie toutes les deux secondes.
    PortPris,
    Liaisons { pont: bool, telephones: usize },
}

type Prevenir = Arc<dyn Fn(Nouvelle) + Send + Sync>;
type Sortie = UnboundedSender<Message>;

#[derive(Default)]
struct Liaisons {
    dernier_numero: u64,
    /// L'extension (une seule : la plus récente gagne).
    pont: Option<(u64, Sortie)>,
    telephones: HashMap<u64, Sortie>,
    /// Actions en attente d'accusé : id → téléphone.
    en_attente: HashMap<String, u64>,
}

pub struct Relais {
    cle: Mutex<String>,
    langue: Mutex<String>,
    delai_ack: Duration,
    liaisons: Mutex<Liaisons>,
    prevenir: Prevenir,
}

impl Relais {
    pub fn new(cle: String, langue: String, delai_ack: Duration, prevenir: Prevenir) -> Arc<Self> {
        Arc::new(Self { cle: Mutex::new(cle), langue: Mutex::new(langue), delai_ack, liaisons: Mutex::default(), prevenir })
    }

    /// Change la clé et déconnecte les téléphones entrés avec l'ancienne.
    pub fn changer_cle(&self, cle: String) {
        *self.cle.lock().unwrap() = cle;
        for sortie in self.liaisons().telephones.values() {
            let _ = sortie.send(Message::Close(None));
        }
    }

    /// La barre des fiches, dans Roll20, suit la langue de la fenêtre.
    pub fn changer_langue(&self, langue: String) {
        *self.langue.lock().unwrap() = langue;
        let ping = self.ping();
        if let Some((_, sortie)) = &self.liaisons().pont {
            let _ = sortie.send(ping);
        }
    }

    /// Garde l'extension éveillée, et lui donne la langue choisie.
    fn ping(&self) -> Message {
        Message::Text(json!({ "type": "ping", "langue": *self.langue.lock().unwrap() }).to_string().into())
    }

    pub async fn servir(self: Arc<Self>, port: u16) {
        let ecoute = loop {
            match tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)).await {
                Ok(e) => break e,
                Err(_) => {
                    (self.prevenir)(Nouvelle::PortPris);
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
        };
        (self.prevenir)(Nouvelle::Pret);
        let routes = Router::new()
            .route("/pont", get(entrer_pont))
            .route("/telephone", get(entrer_telephone))
            .fallback(servir_page)
            .with_state(self);
        let _ = axum::serve(ecoute, routes.into_make_service_with_connect_info::<SocketAddr>()).await;
    }

    fn liaisons(&self) -> MutexGuard<'_, Liaisons> {
        self.liaisons.lock().unwrap()
    }

    /// Annonce aux téléphones et à la fenêtre qui est relié.
    fn diffuser_etat(&self) {
        let (pont, telephones) = {
            let l = self.liaisons();
            let pont = l.pont.is_some();
            for sortie in l.telephones.values() {
                envoyer(sortie, &etat(pont));
            }
            (pont, l.telephones.len())
        };
        (self.prevenir)(Nouvelle::Liaisons { pont, telephones });
    }

    fn repondre(&self, telephone: u64, reponse: &Value) {
        if let Some(sortie) = self.liaisons().telephones.get(&telephone) {
            envoyer(sortie, reponse);
        }
    }

    fn refuser(&self, telephone: u64, id: &str, erreur: &str) {
        self.repondre(telephone, &json!({ "type": "ack", "id": id, "ok": false, "erreur": erreur }));
    }
}

fn etat(pont: bool) -> Value {
    json!({ "type": "etat", "pont": pont, "version": VERSION_PROTOCOLE })
}

fn envoyer(sortie: &Sortie, objet: &Value) {
    let _ = sortie.send(Message::Text(objet.to_string().into()));
}

// ------------------------------------------------------------
// Construction des commandes
// ------------------------------------------------------------

/// Un texte de chat tient sur une ligne : les retours à la ligne enverraient plusieurs messages.
fn nettoyer(valeur: Option<&Value>) -> String {
    let texte = match valeur {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => return String::new(),
    };
    texte.split(['\r', '\n']).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" ").trim().to_string()
}

fn ou_null(texte: String) -> Value {
    if texte.is_empty() { Value::Null } else { Value::String(texte) }
}

fn entier(valeur: &Value) -> Option<i64> {
    let n = valeur.as_f64().or_else(|| valeur.as_str()?.trim().parse().ok())?;
    (n.fract() == 0.0 && n.abs() < 1e9).then_some(n as i64)
}

/// Transforme une action venue du téléphone en message pour l'extension.
fn construire_commande(action: &Value) -> Result<Map<String, Value>, String> {
    let perso = nettoyer(action.get("perso"));
    let genre = action.get("genre").and_then(Value::as_str).ok_or("action absente")?;
    let message = match genre {
        "chat" => {
            let texte = nettoyer(action.get("texte"));
            if texte.is_empty() {
                return Err("texte vide".into());
            }
            if texte.chars().count() > 2000 {
                return Err("texte trop long (2000 caractères max)".into());
            }
            let annonce: String = nettoyer(action.get("annonce")).chars().take(80).collect();
            let mut m = json!({
                "type": "commande", "texte": texte,
                "enTantQue": ou_null(nettoyer(action.get("enTantQue"))),
                "annonce": ou_null(annonce),
            });
            // Niveau de lancement d'un sort : l'extension le donne à Roll20 s'il le demande.
            if let Some(niveau) = action.get("niveau").filter(|n| !n.is_null()) {
                let n = entier(niveau).filter(|n| (1..=9).contains(n)).ok_or("niveau de sort invalide")?;
                m["niveau"] = n.into();
            }
            m
        }
        "pv" => {
            if perso.is_empty() {
                return Err("nom du personnage manquant".into());
            }
            let operation = action.get("operation").and_then(Value::as_str)
                .filter(|o| ["degats", "soins", "fixer"].contains(o))
                .ok_or("opération sur les PV inconnue")?;
            let valeur = action.get("valeur").and_then(entier)
                .filter(|v| (0..=9999).contains(v))
                .ok_or("nombre de PV invalide")?;
            json!({ "type": "pv", "perso": perso, "operation": operation, "valeur": valeur })
        }
        "diagnostic" => json!({ "type": "diagnostic" }),
        "boutons" | "resume" => json!({ "type": genre, "perso": ou_null(perso) }),
        autre => return Err(format!("genre d'action inconnu : {autre} (PJPoche est-il à jour ?)")),
    };
    match message {
        Value::Object(m) => Ok(m),
        _ => unreachable!(),
    }
}

// ------------------------------------------------------------
// Page téléphone
// ------------------------------------------------------------

async fn servir_page(uri: Uri) -> Response {
    let chemin = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        c => c,
    };
    let Some(fichier) = PAGE.get_file(chemin) else {
        return (StatusCode::NOT_FOUND, "Introuvable").into_response();
    };
    let genre = match chemin.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    };
    ([(header::CONTENT_TYPE, genre), (header::CACHE_CONTROL, "no-store")], fichier.contents()).into_response()
}

// ------------------------------------------------------------
// WebSockets
// ------------------------------------------------------------

type Partage = State<Arc<Relais>>;
type Adresse = ConnectInfo<SocketAddr>;

async fn entrer_pont(State(r): Partage, ConnectInfo(a): Adresse, entetes: HeaderMap, ws: WebSocketUpgrade) -> Response {
    // Une page web ouverte sur ce PC pourrait sinon se faire passer pour l'extension.
    let origine = entetes.get(header::ORIGIN).map(|o| o.to_str().unwrap_or("?"));
    let origine_admise = origine.is_none_or(|o| o.starts_with("chrome-extension://"));
    if !a.ip().is_loopback() || !origine_admise {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.on_upgrade(move |ws| tenir_pont(r, ws))
}

async fn entrer_telephone(State(r): Partage, Query(q): Query<HashMap<String, String>>, ws: WebSocketUpgrade) -> Response {
    if q.get("cle") != Some(&*r.cle.lock().unwrap()) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    ws.on_upgrade(move |ws| tenir_telephone(r, ws))
}

async fn tenir_pont(r: Arc<Relais>, ws: WebSocket) {
    let (mut vers, mut depuis) = ws.split();
    let (sortie, mut file) = unbounded_channel();
    let numero = {
        let mut l = r.liaisons();
        l.dernier_numero += 1;
        let numero = l.dernier_numero;
        if let Some((_, ancien)) = l.pont.replace((numero, sortie)) {
            let _ = ancien.send(Message::Close(None));
        }
        numero
    };
    r.diffuser_etat();

    let mut ping = tokio::time::interval(INTERVALLE_PING);
    loop {
        tokio::select! {
            Some(m) = file.recv() => {
                let fin = matches!(m, Message::Close(_));
                if vers.send(m).await.is_err() || fin { break }
            }
            _ = ping.tick() => if vers.send(r.ping()).await.is_err() { break },
            recu = depuis.next() => match recu {
                Some(Ok(Message::Text(t))) => {
                    let Ok(msg) = serde_json::from_str::<Value>(&t) else { continue };
                    if msg["type"] != "ack" { continue }
                    let telephone = msg["id"].as_str().and_then(|id| r.liaisons().en_attente.remove(id));
                    if let Some(t) = telephone { r.repondre(t, &msg) }
                }
                Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                Some(Ok(_)) => {}
            },
        }
    }

    let courant = {
        let mut l = r.liaisons();
        let courant = l.pont.as_ref().is_some_and(|(n, _)| *n == numero);
        if courant { l.pont = None }
        courant
    };
    if courant { r.diffuser_etat() }
}

async fn tenir_telephone(r: Arc<Relais>, ws: WebSocket) {
    let (mut vers, mut depuis) = ws.split();
    let (sortie, mut file) = unbounded_channel();
    let numero = {
        let mut l = r.liaisons();
        l.dernier_numero += 1;
        let numero = l.dernier_numero;
        l.telephones.insert(numero, sortie);
        numero
    };
    r.diffuser_etat();

    let mut ping = tokio::time::interval(INTERVALLE_PING);
    let mut dernier_signe = Instant::now();
    loop {
        tokio::select! {
            Some(m) = file.recv() => {
                let fin = matches!(m, Message::Close(_));
                if vers.send(m).await.is_err() || fin { break }
            }
            _ = ping.tick() => {
                if dernier_signe.elapsed() > SILENCE_MAX || vers.send(Message::Ping(Default::default())).await.is_err() { break }
            }
            recu = depuis.next() => {
                dernier_signe = Instant::now();
                match recu {
                    Some(Ok(Message::Text(t))) => traiter_action(&r, numero, &t),
                    Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                    Some(Ok(_)) => {}
                }
            }
        }
    }

    {
        let mut l = r.liaisons();
        l.telephones.remove(&numero);
        l.en_attente.retain(|_, t| *t != numero);
    }
    r.diffuser_etat();
}

fn traiter_action(r: &Arc<Relais>, telephone: u64, texte: &str) {
    let Ok(msg) = serde_json::from_str::<Value>(texte) else { return };
    let Some(id) = msg["id"].as_str().filter(|_| msg["type"] == "action").map(String::from) else { return };

    let mut commande = match construire_commande(&msg["action"]) {
        Ok(c) => c,
        Err(e) => return r.refuser(telephone, &id, &e),
    };
    commande.insert("id".into(), id.clone().into());

    let partie = {
        let mut l = r.liaisons();
        let pont = l.pont.as_ref().map(|(_, s)| s.clone());
        if let Some(pont) = &pont {
            l.en_attente.insert(id.clone(), telephone);
            envoyer(pont, &Value::Object(commande));
        }
        pont.is_some()
    };
    if !partie {
        return r.refuser(telephone, &id, "extension non connectée (Roll20 est-il ouvert sur le PC ?)");
    }

    let r = r.clone();
    tokio::spawn(async move {
        tokio::time::sleep(r.delai_ack).await;
        let muette = r.liaisons().en_attente.remove(&id).is_some();
        if muette {
            r.refuser(telephone, &id, "pas de réponse de l'extension (délai dépassé)");
        }
    });
}
