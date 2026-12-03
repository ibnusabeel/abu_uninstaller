# -*- coding: utf-8 -*-
"""Copy + data used by the promo renders."""
R = chr(92)

APPS = [
    {"name": "ACDSee Photo Studio Ultimate 2025", "ver": "18.1.0.4072", "pub": "ACD Systems International"},
    {"name": "Adobe Illustrator 2025", "ver": "29.6.1", "pub": "Adobe Inc."},
    {"name": "Adobe Photoshop 2024", "ver": "25.12.1.994", "pub": "Adobe Inc."},
    {"name": "Android SDK Platform-Tools", "ver": "37.0.1", "pub": "Google LLC"},
    {"name": "Angry IP Scanner", "ver": "3.9.2", "pub": "Anton Keks"},
    {"name": "Audacity 3.7.7", "ver": "3.7.7", "pub": "Audacity Team"},
    {"name": "Cherry Studio", "ver": "2.0.14", "pub": "CherryHQ"},
    {"name": "Cloudflare One Client", "ver": "26.8.2115.0", "pub": "Cloudflare Inc."},
    {"name": "DeepSeek Harness", "ver": "0.2.2", "pub": "DeepSeek"},
    {"name": "Discord", "ver": "1.0.9184", "pub": "Discord Inc."},
    {"name": "Foxit PDF Editor", "ver": "2025.1.0.27937", "pub": "Foxit Software"},
    {"name": "Git", "ver": "2.55.0.5", "pub": "The Git Development Community"},
    {"name": "GitHub Desktop", "ver": "3.5.11", "pub": "GitHub Inc."},
    {"name": "Google Chrome", "ver": "141.0.7390", "pub": "Google LLC"},
    {"name": "Node.js 22.14.0", "ver": "22.14.0", "pub": "OpenJS Foundation"},
    {"name": "Rust 1.95.0", "ver": "1.95.0", "pub": "Rust Foundation"},
    {"name": "Steam", "ver": "2.10.91", "pub": "Valve Corporation"},
    {"name": "Visual Studio Code", "ver": "1.99.3", "pub": "Microsoft Corporation"},
]

TARGETS = [
    {"label": "INSTALL DIRECTORY", "path": "C:" + R + "Program Files" + R + "Adobe" + R + "Adobe Illustrator 2025",
     "size": "9.8 GB", "meta": "26 477 files"},
    {"label": "APPDATA / ROAMING", "path": "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Roaming" + R + "Adobe" + R + "Illustrator",
     "size": "1.1 GB", "meta": "3 918 files"},
    {"label": "PROGRAMDATA", "path": "C:" + R + "ProgramData" + R + "Adobe" + R + "Illustrator_29",
     "size": "412 MB", "meta": "1 204 files"},
    {"label": "REGISTRY KEY (UNINSTALL)", "path": "HKLM" + R + "SOFTWARE" + R + "Microsoft" + R + "Windows" + R + "CurrentVersion" + R + "Uninstall" + R + "{F5A1C0E4-8C31-4C2E-9A17}",
     "size": "\u2014", "meta": "subtree + 12 values", "risk": True},
    {"label": "REGISTRY KEY (PRODUCT)", "path": "HKLM" + R + "SOFTWARE" + R + "Adobe" + R + "Illustrator" + R + "29.0",
     "size": "\u2014", "meta": "subtree"},
    {"label": "SERVICE", "path": "AdobeGenuine Monitor Service (AGSService)",
     "size": "\u2014", "meta": "auto / running"},
    {"label": "SCHEDULED TASK", "path": R + "Adobe" + R + "Adobe Acrobat Update Task",
     "size": "\u2014", "meta": "daily 03:00"},
    {"label": "RUNNING PROCESS", "path": "Illustrator.exe   \u00b7   PID 21484",
     "size": "\u2014", "meta": "must terminate first", "risk": True},
]

SUBTITLE = ("Adobe Inc.   \u00b7   v29.6.1   \u00b7   C:" + R + "Program Files" + R + "Adobe" + R + "Adobe Illustrator 2025")
SCOPE = "MACHINE \u00b7 HKLM 64 \u00b7 INSTALLED 2024-11-02"
STATS = [("TRACES", "16", False), ("FOOTPRINT", "11.4 GB", False), ("FILES", "26 477", False),
         ("PROCESSES", "3", True), ("SCAN", "624 ms", False)]
OPTS = [("Run vendor uninstaller first", True), ("Terminate blocking processes", True),
        ("Secure overwrite (shred)", True), ("Wipe registry keys", True),
        ("Recycle bin instead of delete", False), ("System restore point first", False),
        ("Dry run (simulate)", False)]
SEL = ("16 traces selected", "11.4 GB")

CONSOLE = [
    ("[ok]  ", (0, 229, 160), "vendor uninstaller exit 0  \u00b7  41.2 s"),
    ("[kill]", (255, 84, 56), "pid 21484 Illustrator.exe, 21990 CEPHTMLEngine terminated"),
    ("[wipe]", (0, 229, 160), "C:" + R + "Program Files" + R + "Adobe" + R + "Illustrator 2025 \u00b7 3 passes"),
    ("[ok]  ", (0, 229, 160), "9.8 GB overwritten with /dev/urandom stream, unlinked"),
    ("[wipe]", (0, 229, 160), "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Roaming" + R + "Adobe"),
    ("[reg] ", (0, 229, 160), "HKLM" + R + "SOFTWARE" + R + "Adobe" + R + "Illustrator" + R + "29.0 deleted"),
    ("[reg] ", (0, 229, 160), "HKLM" + R + "SOFTWARE" + R + "Microsoft" + R + "...Uninstall" + R + "{F5A1C0E4} deleted"),
    ("[svc] ", (0, 229, 160), "AdobeGenuine Monitor Service stopped + removed"),
    ("[task]", (0, 229, 160), R + "Adobe" + R + "Adobe Acrobat Update Task unregistered"),
    ("[wipe]", (255, 176, 32), "1 204 orphan keys swept from HKCU installer cache"),
    ("[done]", (0, 229, 160), "16 / 16 traces removed \u00b7 0 leftovers \u00b7 4.8 s"),
]
METRICS = [("FILES ERASED", "26 477", False), ("DATA SHREDDED", "11.4 GB", False),
           ("REGISTRY KEYS", "31", False), ("LEFT BEHIND", "0", True)]

PROCS = [
    {"pid": "21484", "name": "Illustrator.exe", "badge": "HOLD", "badge_color": (255, 84, 56),
     "cpu": "31.4%", "mem": "2.6 GB", "thr": "38", "path": "C:" + R + "Program Files" + R + "Adobe" + R + "Adobe Illustrator 2025" + R + "Illustrator.exe", "sel": True},
    {"pid": "21990", "name": "CEPHTMLEngine.exe", "badge": "HOLD", "badge_color": (255, 84, 56),
     "cpu": "0.7%", "mem": "214.8 MB", "thr": "22", "path": "C:" + R + "Program Files (x86)" + R + "Common Files" + R + "Adobe" + R + "CEP" + R + "CEPHTMLEngine.exe"},
    {"pid": "43516", "name": "DeepSeek Harness.exe", "badge": "SELF", "badge_color": (70, 200, 255),
     "cpu": "45.8%", "mem": "1.1 GB", "thr": "21", "path": "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Local" + R + "Programs" + R + "DeepSeek Harness"},
    {"pid": "42344", "name": "chrome.exe", "cpu": "0.0%", "mem": "516.4 MB", "thr": "34",
     "path": "C:" + R + "Program Files" + R + "Google" + R + "Chrome" + R + "Application" + R + "chrome.exe"},
    {"pid": "41444", "name": "chrome.exe", "cpu": "0.0%", "mem": "392.5 MB", "thr": "24",
     "path": "C:" + R + "Program Files" + R + "Google" + R + "Chrome" + R + "Application" + R + "chrome.exe"},
    {"pid": "30032", "name": "chrome.exe", "cpu": "0.0%", "mem": "347.8 MB", "thr": "27",
     "path": "C:" + R + "Program Files" + R + "Google" + R + "Chrome" + R + "Application" + R + "chrome.exe"},
    {"pid": "43744", "name": "msedgewebview2.exe", "cpu": "23.0%", "mem": "97.3 MB", "thr": "24",
     "path": "C:" + R + "Program Files (x86)" + R + "Microsoft" + R + "EdgeWebView" + R + "Application" + R + "158.0.4370.45"},
    {"pid": "12176", "name": "WeChatAppEx.exe", "cpu": "0.0%", "mem": "91.4 MB", "thr": "42",
     "path": "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Roaming" + R + "Tencent" + R + "xwechat"},
    {"pid": "39160", "name": "DeepSeek Harness.exe", "cpu": "26.7%", "mem": "130.3 MB", "thr": "59",
     "path": "C:" + R + "Users" + R + "ibnus" + R + "AppData" + R + "Local" + R + "Programs" + R + "DeepSeek Harness"},
    {"pid": "652", "name": "dwm.exe", "badge": "SYS", "badge_color": (255, 176, 32),
     "cpu": "3.1%", "mem": "188.2 MB", "thr": "41", "path": "C:" + R + "Windows" + R + "System32" + R + "dwm.exe"},
    {"pid": "1832", "name": "explorer.exe", "badge": "SYS", "badge_color": (255, 176, 32),
     "cpu": "0.4%", "mem": "142.7 MB", "thr": "78", "path": "C:" + R + "Windows" + R + "explorer.exe"},
    {"pid": "11024", "name": "notepad.exe", "badge": "FROZEN", "badge_color": (70, 200, 255),
     "cpu": "0.0%", "mem": "12.4 MB", "thr": "4", "path": "C:" + R + "Windows" + R + "System32" + R + "notepad.exe"},
]
