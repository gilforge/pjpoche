fn main() {
    println!("cargo:rerun-if-changed=../relais/public");
    println!("cargo:rerun-if-changed=../extension");
    println!("cargo:rerun-if-changed=ressources");
    winresource::WindowsResource::new()
        .set_icon("ressources/pjpoche.ico")
        .set("ProductName", "PJPoche")
        .set("FileDescription", "PJPoche")
        .set("LegalCopyright", "gilforge, licence MIT")
        .compile()
        .expect("ressources Windows");
}
