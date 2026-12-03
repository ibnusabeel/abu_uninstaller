
//! tiny boot tracer used while diagnosing GUI startup
use std::io::Write;

pub fn log(msg: &str) {
    let path = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("abu-boot.log")))
        .unwrap_or_else(|| std::path::PathBuf::from("abu-boot.log"));
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{msg}");
        let _ = f.flush();
    }
}

pub fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        log(&format!("PANIC: {info}"));
    }));
}
