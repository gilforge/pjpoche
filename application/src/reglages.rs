//! Ce que PJPoche retient d'un lancement à l'autre, et le dossier de l'extension.

use std::path::PathBuf;

use include_dir::{Dir, include_dir};
use serde_json::{Value, json};

static EXTENSION: Dir = include_dir!("$CARGO_MANIFEST_DIR/../extension");

pub struct Reglages {
    fichier: PathBuf,
    pub cle: String,
    pub navigateur: Option<String>,
    /// « fr » ou « en » : la fenêtre, et la barre des fiches dans Roll20.
    pub langue: String,
    /// L'extension s'est déjà connectée une fois : inutile de remontrer l'installation.
    pub deja_relie: bool,
}

/// Dossier privé de PJPoche (réglages, cache de la fenêtre).
pub fn dossier_donnees() -> PathBuf {
    std::env::var_os("PJPOCHE_DONNEES").map(PathBuf::from).unwrap_or_else(|| {
        dirs::data_local_dir().unwrap_or_else(std::env::temp_dir).join("PJPoche")
    })
}

/// Dans Documents, car le joueur doit pouvoir le retrouver, et le navigateur le relit à chaque démarrage.
pub fn dossier_extension() -> PathBuf {
    let base = std::env::var_os("PJPOCHE_DONNEES").map(PathBuf::from);
    base.or_else(|| dirs::document_dir().map(|d| d.join("PJPoche"))).unwrap_or_else(dossier_donnees).join("extension")
}

pub fn nouvelle_cle() -> String {
    const LETTRES: &[u8; 32] = b"abcdefghijkmnpqrstuvwxyz23456789";
    let mut hasard = [0u8; 16];
    getrandom::fill(&mut hasard).expect("hasard du système indisponible");
    hasard.iter().map(|o| LETTRES[(o % 32) as usize] as char).collect()
}

fn langue_de_windows() -> &'static str {
    const FRANCAIS: u16 = 0x0C; // langue principale : les 10 bits de poids faible
    let langue = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
    if langue & 0x3FF == FRANCAIS { "fr" } else { "en" }
}

impl Reglages {
    pub fn lire() -> Self {
        let fichier = dossier_donnees().join("reglages.json");
        let lus: Value = std::fs::read_to_string(&fichier).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let r = Self {
            fichier,
            cle: std::env::var("PJPOCHE_CLE").ok()
                .or_else(|| lus["cle"].as_str().map(String::from))
                .filter(|c| !c.is_empty())
                .unwrap_or_else(nouvelle_cle),
            navigateur: lus["navigateur"].as_str().map(String::from),
            langue: lus["langue"].as_str().filter(|l| ["fr", "en"].contains(l)).unwrap_or_else(|| langue_de_windows()).into(),
            deja_relie: lus["dejaRelie"] == true,
        };
        r.enregistrer();
        r
    }

    pub fn enregistrer(&self) {
        let texte = json!({ "cle": self.cle, "navigateur": self.navigateur, "langue": self.langue, "dejaRelie": self.deja_relie }).to_string();
        if let Some(dossier) = self.fichier.parent() {
            let _ = std::fs::create_dir_all(dossier);
        }
        let _ = std::fs::write(&self.fichier, texte);
    }
}

/// Écrit l'extension sur le disque.
pub fn ecrire_extension() -> std::io::Result<PathBuf> {
    let dossier = dossier_extension();
    std::fs::create_dir_all(&dossier)?;
    for f in EXTENSION.files() {
        let cible = dossier.join(f.path());
        if std::fs::read(&cible).ok().as_deref() != Some(f.contents()) {
            std::fs::write(cible, f.contents())?;
        }
    }
    Ok(dossier)
}
