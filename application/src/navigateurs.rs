//! Navigateurs compatibles installés sur ce PC.

use std::path::PathBuf;
use std::process::Command;

use winreg::RegKey;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

pub struct Navigateur {
    pub nom: &'static str,
    /// L'adresse à taper pour gérer les extensions.
    pub extensions: &'static str,
    pub chemin: PathBuf,
}

const CONNUS: [(&str, &str, &str, &[&str]); 4] = [
    ("Chrome", "chrome://extensions", "chrome.exe", &["Google/Chrome/Application/chrome.exe"]),
    ("Edge", "edge://extensions", "msedge.exe", &["Microsoft/Edge/Application/msedge.exe"]),
    ("Brave", "brave://extensions", "brave.exe", &["BraveSoftware/Brave-Browser/Application/brave.exe"]),
    ("Opera", "opera://extensions", "opera.exe", &["Programs/Opera/opera.exe", "Opera/opera.exe"]),
];

pub fn installes() -> Vec<Navigateur> {
    CONNUS
        .iter()
        .filter_map(|&(nom, extensions, exe, dossiers)| {
            let chemin = par_registre(exe).or_else(|| par_dossiers(dossiers))?;
            Some(Navigateur { nom, extensions, chemin })
        })
        .collect()
}

/// Windows note l'emplacement des programmes dans « App Paths ».
fn par_registre(exe: &str) -> Option<PathBuf> {
    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().find_map(|ruche| {
        let cle = format!(r"Software\Microsoft\Windows\CurrentVersion\App Paths\{exe}");
        let valeur: String = RegKey::predef(ruche).open_subkey(cle).ok()?.get_value("").ok()?;
        Some(PathBuf::from(valeur.trim_matches('"'))).filter(|c| c.is_file())
    })
}

fn par_dossiers(dossiers: &[&str]) -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .flat_map(|base| dossiers.iter().map(move |d| PathBuf::from(&base).join(d)))
        .find(|c| c.is_file())
}

impl Navigateur {
    pub fn ouvrir(&self, adresse: &str) -> std::io::Result<()> {
        Command::new(&self.chemin).arg(adresse).spawn().map(|_| ())
    }
}
