import sys
sys.path.insert(0, r"C:\Users\ibnus\code\uninstaller\tools")
import ui_mock as M
R = chr(92)
w = M.Win(1.0)
w.background()
w.chrome()
apps = [
  {"name":"Adobe Illustrator 2025","ver":"29.6.1","pub":"Adobe Inc."},
  {"name":"ACDSee Photo Studio Ultimate 2025","ver":"18.1.0","pub":"ACD Systems International"},
  {"name":"Android SDK Platform-Tools","ver":"37.0.1","pub":"Google LLC"},
  {"name":"Audacity 3.7.7","ver":"3.7.7","pub":"Audacity Team"},
  {"name":"Cherry Studio","ver":"2.0.14","pub":"CherryHQ"},
  {"name":"Cloudflare One Client","ver":"26.8.2115.0","pub":"Cloudflare Inc."},
  {"name":"DeepSeek Harness","ver":"1.0.0","pub":"DeepSeek"},
  {"name":"Discord","ver":"1.0.9184","pub":"Discord Inc."},
  {"name":"Git","ver":"2.47.1","pub":"The Git Development Community"},
  {"name":"Google Chrome","ver":"141.0.7390","pub":"Google LLC"},
  {"name":"Node.js 22.14.0","ver":"22.14.0","pub":"OpenJS Foundation"},
  {"name":"Rust 1.95.0","ver":"1.95.0","pub":"Rust Foundation"},
  {"name":"Steam","ver":"2.10.91","pub":"Valve Corporation"},
  {"name":"Visual Studio Code","ver":"1.99.3","pub":"Microsoft Corporation"},
]
w.rail(apps, 0)
targets = [
  {"label":"INSTALL DIRECTORY","path":"C:"+R+"Program Files"+R+"Adobe"+R+"Adobe Illustrator 2025","size":"9.8 GB","meta":"26 477 files"},
  {"label":"APPDATA / ROAMING","path":"C:"+R+"Users"+R+"ibnus"+R+"AppData"+R+"Roaming"+R+"Adobe"+R+"Illustrator","size":"1.1 GB","meta":"3 918 files"},
  {"label":"PROGRAMDATA","path":"C:"+R+"ProgramData"+R+"Adobe"+R+"Illustrator_29","size":"412 MB","meta":"1 204 files"},
  {"label":"REGISTRY KEY (UNINSTALL)","path":"HKLM"+R+"SOFTWARE"+R+"Microsoft"+R+"Windows"+R+"CurrentVersion"+R+"Uninstall"+R+"{F5A1C0E4-…}","size":"—","meta":"key + subtree","risk":True},
  {"label":"REGISTRY KEY (PRODUCT)","path":"HKLM"+R+"SOFTWARE"+R+"Adobe"+R+"Illustrator"+R+"29.0","size":"—","meta":"subtree"},
  {"label":"SERVICE","path":"AdobeGenuine Monitor Service (AGSService)","size":"—","meta":"auto / running"},
  {"label":"SCHEDULED TASK","path":R+"Adobe"+R+"Adobe Acrobat Update Task","size":"—","meta":"daily 03:00"},
  {"label":"RUNNING PROCESS","path":"Illustrator.exe   ·   PID 21484","size":"—","meta":"needs termination","risk":True},
]
sub = "Adobe Inc.   ·   v29.6.1   ·   C:"+R+"Program Files"+R+"Adobe"+R+"Adobe Illustrator 2025"
w.stage_apps({"scope":"MACHINE · HKLM 64 · INSTALLED 2024-11-02","name":"Adobe Illustrator 2025","sub":sub},
  [("TRACES","16",False),("FOOTPRINT","11.4 GB",False),("FILES","26 477",False),("PROCESSES","2",True),("SCAN","624 ms",False)],
  targets, ("16 traces selected","11.4 GB"),
  [("Run vendor uninstaller first",True),("Terminate blocking processes",True),("Secure overwrite (shred)",True),
   ("Wipe registry keys",True),("Recycle bin instead of delete",False),("System restore point first",False),("Dry run (simulate)",False)])
w.img.convert("RGB").save(r"C:\Users\ibnus\code\uninstaller\promo\_win1.png")
print("ok", w.img.size)
