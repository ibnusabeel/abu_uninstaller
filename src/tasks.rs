//! Scheduled task discovery + removal via schtasks.exe.

use std::process::Command;

use crate::win;

pub fn list_tasks() -> Vec<(String, String)> {
    let mut cmd = Command::new("schtasks.exe");
    cmd.args(["/query", "/fo", "CSV", "/nh"]);
    win::hide_console(&mut cmd);
    let out = match cmd.output() {
        Ok(o) => o,
        Err(_) => return Vec::new(),
    };
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    parse_csv(&text)
}

fn parse_csv(text: &str) -> Vec<(String, String)> {
    let mut rows = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if !line.starts_with('"') {
            continue;
        }
        let cols = split_csv(line);
        if cols.len() >= 3 {
            let name = cols[0].clone();
            let command = cols[cols.len() - 1].clone();
            rows.push((name, command));
        }
    }
    rows
}

fn split_csv(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if in_quotes && chars.peek() == Some(&'"') => {
                cur.push('"');
                chars.next();
            }
            '"' => in_quotes = !in_quotes,
            ',' if !in_quotes => {
                out.push(cur.trim().to_string());
                cur.clear();
            }
            _ => cur.push(c),
        }
    }
    out.push(cur.trim().to_string());
    out
}

pub fn matching_tasks(needles: &[String]) -> Vec<String> {
    let mut hits = Vec::new();
    for (name, command) in list_tasks() {
        let name_l = name.to_lowercase();
        let cmd_l = command.to_lowercase();
        if name_l.contains("\\microsoft\\windows\\") {
            continue;
        }
        let hit = needles.iter().any(|n| {
            let n = n.to_lowercase();
            n.len() > 4 && (name_l.contains(&n) || cmd_l.contains(&n))
        });
        if hit {
            hits.push(name);
        }
    }
    hits.sort();
    hits.dedup();
    hits
}

pub fn delete_task(name: &str) -> Result<(), String> {
    let mut cmd = Command::new("schtasks.exe");
    cmd.args(["/delete", "/tn", name, "/f"]);
    win::hide_console(&mut cmd);
    match cmd.output() {
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
            if out.status.success() && !text.contains("error") {
                Ok(())
            } else {
                Err(text.trim().chars().take(160).collect())
            }
        }
        Err(e) => Err(e.to_string()),
    }
}
