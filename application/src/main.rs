//! PJPoche : jouer sa fiche Roll20 depuis son téléphone.
#![windows_subsystem = "windows"]

mod navigateurs;
mod reglages;
mod relais;

use std::net::UdpSocket;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::platform::windows::IconExtWindows;
use tao::window::{Icon, WindowBuilder};
use wry::{WebContext, WebViewBuilder};

use navigateurs::Navigateur;
use reglages::Reglages;
use relais::{Nouvelle, Relais};

/// Fixe : l'extension cherche PJPoche à ce port.
const PORT: u16 = 8787;
const PARTIES: &str = "https://app.roll20.net/campaigns/search/";

enum Evenement {
    Relais(Nouvelle),
    Fenetre(String),
    /// Régulier : le PC a pu changer de réseau.
    Battement,
}

fn nombre(variable: &str) -> Option<u64> {
    std::env::var(variable).ok()?.parse().ok()
}

fn main() {
    let port = nombre("PJPOCHE_PORT").map_or(PORT, |p| p as u16);
    let delai = Duration::from_millis(nombre("PJPOCHE_DELAI_ACK_MS").unwrap_or(8000));
    let reglages = Reglages::lire();

    // Pour les tests : le relais seul.
    if std::env::args().any(|a| a == "--sans-fenetre") {
        let relais = Relais::new(reglages.cle, reglages.langue, delai, Arc::new(|n| match n {
            Nouvelle::Pret => println!("relais démarré"),
            Nouvelle::PortPris => println!("port déjà pris"),
            Nouvelle::Liaisons { .. } => {}
        }));
        moteur().block_on(relais.servir(port));
        return;
    }
    ouvrir_fenetre(reglages, port, delai);
}

fn moteur() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().expect("démarrage impossible")
}

/// L'adresse de ce PC sur le Wi-Fi : celle que Windows utiliserait pour sortir sur Internet.
/// Rien n'est envoyé. Évite les cartes réseau virtuelles (VirtualBox, WSL…).
fn adresse_locale() -> Option<String> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    let ip = s.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then(|| ip.to_string())
}

fn qr(texte: &str) -> String {
    qrcode::QrCode::new(texte)
        .map(|c| c.render::<qrcode::render::svg::Color>().min_dimensions(240, 240).build())
        .unwrap_or_default()
}

struct Etat {
    reglages: Reglages,
    navigateurs: Vec<Navigateur>,
    port: u16,
    port_pris: bool,
    pont: bool,
    telephones: usize,
    erreur: Option<String>,
}

impl Etat {
    fn navigateur(&self) -> Option<&Navigateur> {
        let choisi = self.reglages.navigateur.as_deref();
        self.navigateurs.iter().find(|n| Some(n.nom) == choisi).or(self.navigateurs.first())
    }

    fn json(&self) -> Value {
        let adresse = adresse_locale().map(|ip| format!("http://{ip}:{}/?cle={}", self.port, self.reglages.cle));
        json!({
            "langue": self.reglages.langue,
            "portPris": self.port_pris,
            "pont": self.pont,
            "telephones": self.telephones,
            "dejaRelie": self.reglages.deja_relie,
            "erreur": self.erreur,
            "adresse": adresse,
            "qr": adresse.as_deref().map(qr),
            "navigateurs": self.navigateurs.iter().map(|n| n.nom).collect::<Vec<_>>(),
            "navigateur": self.navigateur().map(|n| n.nom),
            "adresseExtensions": self.navigateur().map(|n| n.extensions),
            "dossierExtension": reglages::dossier_extension(),
        })
    }
}

fn ouvrir_fenetre(reglages: Reglages, port: u16, delai: Duration) {
    let boucle = EventLoopBuilder::<Evenement>::with_user_event().build();

    let messager = boucle.create_proxy();
    let relais = Relais::new(reglages.cle.clone(), reglages.langue.clone(), delai, Arc::new(move |n| {
        let _ = messager.send_event(Evenement::Relais(n));
    }));
    let moteur = moteur();
    moteur.spawn(relais.clone().servir(port));
    let messager = boucle.create_proxy();
    moteur.spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(3)).await;
            let _ = messager.send_event(Evenement::Battement);
        }
    });
    // Une nouvelle version de PJPoche met à jour l'extension déjà installée.
    if reglages::dossier_extension().is_dir() {
        let _ = reglages::ecrire_extension();
    }

    let fenetre = WindowBuilder::new()
        .with_title("PJPoche")
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_inner_size(LogicalSize::new(460.0, 720.0))
        .with_min_inner_size(LogicalSize::new(380.0, 480.0))
        .build(&boucle)
        .expect("fenêtre impossible à créer");

    let page = include_str!("../ressources/fenetre.html")
        .replace("/*CROQUIS*/", include_str!("../../relais/public/croquis.css"))
        .replace("/*LANGUE*/", include_str!("../../relais/public/langue.js"))
        .replace("/*STYLE*/", include_str!("../../relais/public/style.css"));
    let messager = boucle.create_proxy();
    let mut contexte = WebContext::new(Some(reglages::dossier_donnees().join("fenetre")));
    let vue = WebViewBuilder::new_with_web_context(&mut contexte)
        .with_html(page)
        .with_ipc_handler(move |requete| {
            let _ = messager.send_event(Evenement::Fenetre(requete.into_body()));
        })
        .build(&fenetre);
    let vue = match vue {
        Ok(v) => v,
        Err(_) => {
            prevenir_sans_webview();
            return;
        }
    };

    let mut etat = Etat {
        reglages,
        navigateurs: navigateurs::installes(),
        port,
        port_pris: false,
        pont: false,
        telephones: 0,
        erreur: None,
    };

    let mut affiche = String::new();
    boucle.run(move |evenement, _, suite| {
        *suite = ControlFlow::Wait;
        let _garder = (&moteur, &contexte, &fenetre);
        match evenement {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                *suite = ControlFlow::Exit;
                return;
            }
            Event::UserEvent(Evenement::Relais(n)) => match n {
                Nouvelle::Pret => etat.port_pris = false,
                Nouvelle::PortPris => etat.port_pris = true,
                Nouvelle::Liaisons { pont, telephones } => {
                    etat.pont = pont;
                    etat.telephones = telephones;
                    if pont && !etat.reglages.deja_relie {
                        etat.reglages.deja_relie = true;
                        etat.reglages.enregistrer();
                    }
                }
            },
            Event::UserEvent(Evenement::Fenetre(texte)) => {
                traiter(&mut etat, &relais, &texte);
                affiche.clear();
            }
            Event::UserEvent(Evenement::Battement) => {}
            _ => return,
        }
        // Sans changement, on ne touche à rien : une liste ouverte se refermerait.
        let nouveau = etat.json().to_string();
        if nouveau != affiche {
            let _ = vue.evaluate_script(&format!("afficher({nouveau})"));
            affiche = nouveau;
        }
    });
}

/// Un clic dans la fenêtre.
fn traiter(etat: &mut Etat, relais: &Relais, texte: &str) {
    let demande: Value = serde_json::from_str(texte).unwrap_or_default();
    etat.erreur = None;
    match demande["action"].as_str() {
        Some("navigateur") => {
            etat.reglages.navigateur = demande["nom"].as_str().map(String::from);
            etat.reglages.enregistrer();
        }
        Some("langue") => {
            etat.reglages.langue = if demande["langue"] == "en" { "en" } else { "fr" }.into();
            etat.reglages.enregistrer();
            relais.changer_langue(etat.reglages.langue.clone());
        }
        Some("ouvrir-roll20") => {
            if let Some(Err(e)) = etat.navigateur().map(|n| n.ouvrir(PARTIES)) {
                etat.erreur = Some(format!("Le navigateur ne s'ouvre pas : {e}"));
            }
        }
        Some("preparer-extension") => {
            if let Err(e) = reglages::ecrire_extension() {
                etat.erreur = Some(format!("Impossible d'écrire le dossier de l'extension : {e}"));
            }
        }
        Some("nouveau-code") => {
            etat.reglages.cle = reglages::nouvelle_cle();
            etat.reglages.enregistrer();
            relais.changer_cle(etat.reglages.cle.clone());
        }
        _ => {} // « pret » : la page vient de se charger, elle attend l'état
    }
}

/// WebView2 est fourni avec Windows 11 et presque tous les Windows 10.
fn prevenir_sans_webview() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONWARNING, MessageBoxW};
    let large = |t: &str| t.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let texte = large("Il manque un composant de Windows : « Microsoft Edge WebView2 Runtime ».\n\nInstallez-le depuis le site de Microsoft, puis relancez PJPoche.\n\n\
        A Windows component is missing: \"Microsoft Edge WebView2 Runtime\".\n\nInstall it from the Microsoft website, then start PJPoche again.");
    let titre = large("PJPoche");
    unsafe { MessageBoxW(std::ptr::null_mut(), texte.as_ptr(), titre.as_ptr(), MB_ICONWARNING) };
}
