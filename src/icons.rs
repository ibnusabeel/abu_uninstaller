//! Native Win32 application icon extractor + zero-dependency PNG encoder.
//!
//! Resolves an installed program's icon (from `DisplayIcon`, MSI `ProductIcon`,
//! `InstallLocation` executables, or `UninstallString`), extracts the 32x32
//! `HICON` via `ExtractIconExW` / `SHGetFileInfoW`, converts BGRA pixels to
//! RGBA (synthesizing alpha from the 1-bit mask for legacy icons), encodes a
//! compact valid PNG, and caches `data:image/png;base64,...` strings in memory.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use windows::core::PCWSTR;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
};
use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
use windows::Win32::UI::Shell::{
    ExtractIconExW, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};
use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, KEY_READ};
use winreg::RegKey;

use crate::model::AppEntry;
use crate::win;

static ICON_CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

// --------------------------------------------------------- source resolution

fn expand_env_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if let Some(rel) = input[i + 1..].find('%') {
                let end = i + 1 + rel;
                let var = &input[i + 1..end];
                if !var.is_empty() {
                    if let Ok(val) = std::env::var(var) {
                        out.push_str(&val);
                        i = end + 1;
                        continue;
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Parses a Windows icon specification like:
///   `"C:\Program Files\App\app.exe",0`
///   `C:\Program Files\App\app.exe,-101`
///   `C:\Program Files\App\app.ico`
pub fn parse_icon_spec(raw: &str) -> Option<(PathBuf, i32)> {
    let expanded = expand_env_vars(raw.trim());
    if expanded.is_empty() {
        return None;
    }

    // Split optional trailing `,index` when the suffix is a valid integer.
    let (mut path_part, index) = match expanded.rsplit_once(',') {
        Some((left, right)) => match right.trim().parse::<i32>() {
            Ok(idx) => (left.trim(), idx),
            Err(_) => (expanded.as_str(), 0),
        },
        None => (expanded.as_str(), 0),
    };

    path_part = path_part.trim().trim_matches('"').trim();
    // If DisplayIcon actually holds a command line (`"C:\...\app.exe" --foo`), extract the path.
    if let Some(stripped) = extract_exe_from_cmdline(path_part) {
        return Some((stripped, index));
    }
    if path_part.is_empty() {
        return None;
    }
    Some((PathBuf::from(path_part), index))
}

fn extract_exe_from_cmdline(raw: &str) -> Option<PathBuf> {
    let s = raw.trim();
    if let Some(rest) = s.strip_prefix('"') {
        let end = rest.find('"')?;
        return Some(PathBuf::from(&rest[..end]));
    }
    let low = s.to_lowercase();
    for ext in [".exe", ".ico", ".dll", ".lnk"] {
        if let Some(pos) = low.find(ext) {
            let end = pos + ext.len();
            if end == s.len() || s.as_bytes().get(end) == Some(&b' ') {
                return Some(PathBuf::from(s[..end].trim()));
            }
        }
    }
    None
}

/// Converts a standard MSI GUID `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}` into
/// the packed 32-hex Windows Installer registry key format.
fn pack_msi_guid(guid: &str) -> Option<String> {
    let g = guid.trim().trim_start_matches('{').trim_end_matches('}');
    let parts: Vec<&str> = g.split('-').collect();
    if parts.len() != 5
        || parts[0].len() != 8
        || parts[1].len() != 4
        || parts[2].len() != 4
        || parts[3].len() != 4
        || parts[4].len() != 12
        || !parts.iter().all(|p| p.chars().all(|c| c.is_ascii_hexdigit()))
    {
        return None;
    }
    let mut out = String::with_capacity(32);
    // First 3 groups: reverse every character
    for p in &parts[0..3] {
        out.extend(p.chars().rev());
    }
    // Last 2 groups: swap pairs of hex digits
    for p in &parts[3..5] {
        let chars: Vec<char> = p.chars().collect();
        for pair in chars.chunks(2) {
            out.push(pair[1]);
            out.push(pair[0]);
        }
    }
    Some(out.to_uppercase())
}

fn resolve_msi_icon(product_code: &str) -> Option<(PathBuf, i32)> {
    if let Some(packed) = pack_msi_guid(product_code) {
        let hkcr_path = format!(r"Installer\Products\{packed}");
        if let Ok(k) = RegKey::predef(HKEY_CLASSES_ROOT).open_subkey_with_flags(&hkcr_path, KEY_READ) {
            if let Ok(icon) = k.get_value::<String, _>("ProductIcon") {
                if let Some((p, idx)) = parse_icon_spec(&icon) {
                    if p.exists() {
                        return Some((p, idx));
                    }
                }
            }
        }
        let hkcu_path = format!(r"Software\Microsoft\Installer\Products\{packed}");
        if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(&hkcu_path, KEY_READ) {
            if let Ok(icon) = k.get_value::<String, _>("ProductIcon") {
                if let Some((p, idx)) = parse_icon_spec(&icon) {
                    if p.exists() {
                        return Some((p, idx));
                    }
                }
            }
        }
    }

    let win = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
    let dir = Path::new(&win).join("Installer").join(product_code);
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file() {
                return Some((p, 0));
            }
        }
    }
    None
}

fn pick_exe_in_dir(dir: &Path, app_name: &str) -> Option<PathBuf> {
    let rd = std::fs::read_dir(dir).ok()?;
    let needle: String = app_name
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    let mut best: Option<(i32, PathBuf)> = None;

    for ent in rd.flatten() {
        let p = ent.path();
        if !p.is_file() {
            continue;
        }
        let ext = p
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if ext != "exe" && ext != "ico" {
            continue;
        }
        let stem = p
            .file_stem()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let norm: String = stem.chars().filter(|c| c.is_ascii_alphanumeric()).collect();

        let mut score = if ext == "ico" { 15 } else { 10 };
        if stem.starts_with("unins")
            || stem.contains("uninstall")
            || stem.contains("crash")
            || stem.contains("helper")
            || stem.contains("update")
            || stem == "createdump"
        {
            score -= 50;
        }
        if !needle.is_empty() && !norm.is_empty() {
            if norm == needle {
                score += 100;
            } else if needle.contains(&norm) || norm.contains(&needle) {
                score += 45;
            }
        }
        if best.as_ref().map(|(b, _)| score > *b).unwrap_or(true) {
            best = Some((score, p));
        }
    }
    best.and_then(|(score, p)| if score > -20 { Some(p) } else { None })
}

fn resolve_app_source(app: &AppEntry) -> Option<(PathBuf, i32)> {
    if let Some(ref raw) = app.display_icon {
        if let Some((p, idx)) = parse_icon_spec(raw) {
            if p.exists() {
                return Some((p, idx));
            }
        }
    }
    if let Some(ref code) = app.product_code {
        if let Some(hit) = resolve_msi_icon(code) {
            return Some(hit);
        }
    }
    if app.key_name.starts_with('{') && app.key_name.ends_with('}') {
        if let Some(hit) = resolve_msi_icon(&app.key_name) {
            return Some(hit);
        }
    }
    if let Some(ref loc) = app.install_location {
        let dir = Path::new(loc);
        if dir.is_dir() {
            if let Some(exe) = pick_exe_in_dir(dir, &app.name) {
                return Some((exe, 0));
            }
            // Check 1 level deep (`bin\app.exe`)
            let bin = dir.join("bin");
            if bin.is_dir() {
                if let Some(exe) = pick_exe_in_dir(&bin, &app.name) {
                    return Some((exe, 0));
                }
            }
        }
    }
    if let Some(ref uninst) = app.uninstall_string {
        let expanded = expand_env_vars(uninst);
        if let Some(exe) = extract_exe_from_cmdline(&expanded) {
            let low = exe
                .file_name()
                .map(|s| s.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            if !matches!(
                low.as_str(),
                "msiexec.exe" | "cmd.exe" | "powershell.exe" | "rundll32.exe"
            ) && exe.exists()
            {
                return Some((exe, 0));
            }
        }
    }
    None
}

// ------------------------------------------------------ Win32 HICON -> RGBA

fn extract_hicon(path: &Path, index: i32) -> Option<HICON> {
    let wpath = win::wide(path.as_os_str());
    unsafe {
        if index != 0
            || path
                .extension()
                .map(|e| {
                    let s = e.to_string_lossy().to_lowercase();
                    s == "exe" || s == "dll" || s == "ico"
                })
                .unwrap_or(false)
        {
            let mut large = HICON::default();
            let count = ExtractIconExW(
                PCWSTR(wpath.as_ptr()),
                index,
                Some(&mut large),
                None,
                1,
            );
            if count > 0 && !large.is_invalid() && !large.0.is_null() {
                return Some(large);
            }
        }

        let mut sfi = SHFILEINFOW::default();
        let res = SHGetFileInfoW(
            PCWSTR(wpath.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut sfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if res != 0 && !sfi.hIcon.is_invalid() && !sfi.hIcon.0.is_null() {
            return Some(sfi.hIcon);
        }
    }
    None
}

fn hicon_to_rgba(hicon: HICON) -> Option<(u32, u32, Vec<u8>)> {
    unsafe {
        let mut ii = ICONINFO::default();
        if GetIconInfo(hicon, &mut ii).is_err() {
            return None;
        }
        let hbm_color = ii.hbmColor;
        let hbm_mask = ii.hbmMask;

        let target_bmp = if !hbm_color.is_invalid() && !hbm_color.0.is_null() {
            hbm_color
        } else {
            hbm_mask
        };

        let mut bm = BITMAP::default();
        let got = GetObjectW(
            target_bmp.into(),
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut bm as *mut _ as *mut _),
        );
        if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
            if !hbm_color.is_invalid() {
                let _ = DeleteObject(hbm_color.into());
            }
            if !hbm_mask.is_invalid() {
                let _ = DeleteObject(hbm_mask.into());
            }
            return None;
        }

        let w = bm.bmWidth as u32;
        let h = if hbm_color.is_invalid() || hbm_color.0.is_null() {
            (bm.bmHeight / 2).max(1) as u32
        } else {
            bm.bmHeight as u32
        };

        if w > 256 || h > 256 {
            if !hbm_color.is_invalid() {
                let _ = DeleteObject(hbm_color.into());
            }
            if !hbm_mask.is_invalid() {
                let _ = DeleteObject(hbm_mask.into());
            }
            return None;
        }

        let screen_dc = GetDC(None);
        let mem_dc = CreateCompatibleDC(Some(screen_dc));

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w as i32,
                biHeight: -(h as i32), // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut bgra = vec![0u8; (w * h * 4) as usize];
        let lines = if !hbm_color.is_invalid() && !hbm_color.0.is_null() {
            GetDIBits(
                mem_dc,
                hbm_color,
                0,
                h,
                Some(bgra.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        let has_alpha = bgra.chunks_exact(4).any(|px| px[3] != 0);
        if !has_alpha && !hbm_mask.is_invalid() && !hbm_mask.0.is_null() {
            let mut mask_bgra = vec![0u8; (w * h * 4) as usize];
            let mut mask_bmi = bmi;
            let mlines = GetDIBits(
                mem_dc,
                hbm_mask,
                0,
                h,
                Some(mask_bgra.as_mut_ptr() as *mut _),
                &mut mask_bmi,
                DIB_RGB_COLORS,
            );
            if mlines > 0 {
                for (px, mpx) in bgra.chunks_exact_mut(4).zip(mask_bgra.chunks_exact(4)) {
                    // In AND mask: white (255) = transparent, black (0) = opaque
                    px[3] = if mpx[0] > 127 { 0 } else { 255 };
                }
            } else {
                for px in bgra.chunks_exact_mut(4) {
                    px[3] = 255;
                }
            }
        }

        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);
        if !hbm_color.is_invalid() {
            let _ = DeleteObject(hbm_color.into());
        }
        if !hbm_mask.is_invalid() {
            let _ = DeleteObject(hbm_mask.into());
        }

        if lines == 0 {
            return None;
        }

        // Convert BGRA -> RGBA
        for px in bgra.chunks_exact_mut(4) {
            px.swap(0, 2);
        }
        Some((w, h, bgra))
    }
}

// -------------------------------------------------- minimal PNG + Base64

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            if crc & 1 != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let mut a: u32 = 1;
    let mut b: u32 = 0;
    for &byte in data {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn write_png_chunk(out: &mut Vec<u8>, tag: &[u8; 4], payload: &[u8]) {
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend_from_slice(tag);
    out.extend_from_slice(payload);
    let c = crc32(&out[start..]);
    out.extend_from_slice(&c.to_be_bytes());
}

/// Encodes RGBA8 pixels into a standards-compliant PNG using uncompressed zlib blocks.
pub fn encode_png_rgba(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let row_len = (w * 4) as usize;
    let mut raw = Vec::with_capacity((row_len + 1) * h as usize);
    for y in 0..h as usize {
        raw.push(0); // filter type 0 (None)
        let s = y * row_len;
        raw.extend_from_slice(&rgba[s..s + row_len]);
    }

    // Zlib stream with stored (BTYPE=00) deflate blocks (max 65535 bytes each)
    let mut z = Vec::with_capacity(raw.len() + 32);
    z.push(0x78);
    z.push(0x01);
    let chunks: Vec<&[u8]> = if raw.is_empty() {
        vec![&[]]
    } else {
        raw.chunks(65_535).collect()
    };
    for (i, blk) in chunks.iter().enumerate() {
        let is_last = i + 1 == chunks.len();
        z.push(if is_last { 0x01 } else { 0x00 });
        let len = blk.len() as u16;
        z.extend_from_slice(&len.to_le_bytes());
        z.extend_from_slice(&(!len).to_le_bytes());
        z.extend_from_slice(blk);
    }
    z.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut png = Vec::with_capacity(z.len() + 64);
    png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.push(8); // bit depth 8
    ihdr.push(6); // color type 6 = RGBA
    ihdr.push(0); // compression
    ihdr.push(0); // filter
    ihdr.push(0); // interlace
    write_png_chunk(&mut png, b"IHDR", &ihdr);
    write_png_chunk(&mut png, b"IDAT", &z);
    write_png_chunk(&mut png, b"IEND", &[]);
    png
}

pub fn base64_encode(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(T[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(T[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn icon_data_url_for_spec(path: &Path, index: i32) -> Option<String> {
    let key = format!("{}|{}", path.to_string_lossy().to_lowercase(), index);
    if let Ok(guard) = cache().lock() {
        if let Some(cached) = guard.get(&key) {
            return cached.clone();
        }
    }
    let _ = OsStr::new(""); // keep import clean
    let computed = extract_hicon(path, index).and_then(|hicon| {
        let rgba = hicon_to_rgba(hicon);
        unsafe {
            let _ = DestroyIcon(hicon);
        }
        let (w, h, pixels) = rgba?;
        let png = encode_png_rgba(w, h, &pixels);
        Some(format!("data:image/png;base64,{}", base64_encode(&png)))
    });
    if let Ok(mut guard) = cache().lock() {
        guard.insert(key, computed.clone());
    }
    computed
}

pub fn icon_for_app(app: &AppEntry) -> Option<String> {
    let (path, idx) = resolve_app_source(app)?;
    icon_data_url_for_spec(&path, idx)
}

pub fn icon_for_path(raw: &str) -> Option<String> {
    let (path, idx) = parse_icon_spec(raw)?;
    if !path.exists() {
        return None;
    }
    icon_data_url_for_spec(&path, idx)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_quoted_and_indexed_display_icons() {
        let (p, idx) = parse_icon_spec(r#""C:\Program Files\Demo\app.exe", -101"#).unwrap();
        assert_eq!(p, PathBuf::from(r"C:\Program Files\Demo\app.exe"));
        assert_eq!(idx, -101);

        let (p2, idx2) = parse_icon_spec(r"C:\Apps\Demo\icon.ico").unwrap();
        assert_eq!(p2, PathBuf::from(r"C:\Apps\Demo\icon.ico"));
        assert_eq!(idx2, 0);
    }

    #[test]
    fn packs_msi_guid_correctly() {
        // {12345678-ABCD-EF01-2345-6789ABCDEF01}
        let packed = pack_msi_guid("{12345678-ABCD-EF01-2345-6789ABCDEF01}").unwrap();
        assert_eq!(packed, "87654321DCBA10FE32547698BADCFE10");
        assert!(pack_msi_guid("not-a-guid").is_none());
    }

    #[test]
    fn png_encoder_emits_valid_signature_and_chunks() {
        let rgba = vec![255u8, 0, 128, 255, 0, 255, 0, 128, 0, 0, 255, 255, 255, 255, 255, 0];
        let png = encode_png_rgba(2, 2, &rgba);
        assert_eq!(&png[0..8], &[137, 80, 78, 71, 13, 10, 26, 10]);
        assert!(png.windows(4).any(|w| w == b"IHDR"));
        assert!(png.windows(4).any(|w| w == b"IDAT"));
        assert!(png.windows(4).any(|w| w == b"IEND"));
    }

    #[test]
    fn extracts_real_windows_explorer_icon() {
        let win = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
        let explorer = Path::new(&win).join("explorer.exe");
        if explorer.exists() {
            let url = icon_data_url_for_spec(&explorer, 0);
            assert!(url.as_deref().unwrap_or("").starts_with("data:image/png;base64,"));
        }
    }
}
