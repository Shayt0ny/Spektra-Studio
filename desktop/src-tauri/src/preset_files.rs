//! Bounded text interchange for user-selected preset files. No photo writes.
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
const LIMIT: u64 = 8 * 1024 * 1024;
fn allowed(path: &Path, write: bool) -> Result<(), String> {
    let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
    if if write { ext == "json" } else { matches!(ext.as_str(), "json" | "cube" | "xmp" | "lrtemplate" | "sprkpreset") } { Ok(()) }
    else { Err("Choose a supported preset file (.json, .cube, .xmp, .lrtemplate)".into()) }
}
pub fn read_text(path: &Path) -> Result<String, String> {
    allowed(path, false)?;
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    if file.metadata().map_err(|e| e.to_string())?.len() > LIMIT { return Err("Preset exceeds 8 MB".into()); }
    let mut bytes = Vec::new(); file.take(LIMIT + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT { return Err("Preset exceeds 8 MB".into()); }
    String::from_utf8(bytes).map_err(|_| "Preset must be UTF-8 text".into())
}
#[tauri::command]
pub async fn preset_read_text(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_text(Path::new(&path))).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn preset_write_text(path: String, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = Path::new(&path); allowed(target, true)?;
        if text.len() as u64 > LIMIT { return Err("Preset exceeds 8 MB".into()); }
        let value: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        if (value["format"] != "spektra-style" && value["format"] != "spektra-self-test-report") || value["version"] != 1 { return Err("Invalid Spektra style or diagnostic report".into()); }
        // create_new makes a collision explicit and never overwrites a photo or
        // a previous preset, including through an existing symbolic link.
        let mut file = OpenOptions::new().write(true).create_new(true).open(target).map_err(|e| e.to_string())?;
        if let Err(error) = file.write_all(text.as_bytes()).and_then(|_| file.sync_all()) {
            drop(file); let _ = fs::remove_file(target); return Err(error.to_string());
        }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn never_accepts_a_photo_as_a_preset_target() {
        assert!(allowed(Path::new("photo.ARW"), true).is_err());
        assert!(allowed(Path::new("profile.xmp"), false).is_ok());
        assert!(allowed(Path::new("profile.xmp"), true).is_err());
    }
}
