# ABU Uninstaller — Root & Branch Uninstaller (v2.1.0)

ถอนโปรแกรมแบบ **ถอนรากถอนโคน** สำหรับ Windows: ลบโฟลเดอร์ติดตั้ง, ข้อมูลผู้ใช้ (APPDATA / LOCALAPPDATA / PROGRAMDATA),
registry keys (รวม orphan keys ที่โปรแกรมอื่นทิ้งไว้), services, scheduled tasks, shortcuts — เขียนทับข้อมูลก่อนลบ (secure overwrite)
ได้ และมี UI สไตล์ hacker ที่แสดงการลบข้อมูลให้เห็นทีละบรรทัด

Built with **Rust + Tauri 2** (frontend = hand-written HTML/CSS/JS, ไม่มี bundler, ไม่มี dependency จาก npm)

---

## 1. ใช้งาน

```
dist\AbuUninstaller.exe
```

1. พิมพ์ชื่อโปรแกรมในช่องค้นหา (หรือกด `/`) — อ่านจาก registry ทั้ง HKLM/HKCU x x64/x86
2. เลือกโปรแกรม → กด **SCAN TRACES** เพื่อดูร่องรอยทั้งหมด (ขนาด, จำนวนไฟล์, process ที่ค้างอยู่)
3. ติ๊กตัวเลือก แล้วกด **EXECUTE REMOVAL**

### ตัวเลือก

| ตัวเลือก | ผล |
|---|---|
| Create restore point | สร้าง System Restore checkpoint ก่อนลงมือ (แนะนำเมื่อจะลบจริง) |
| Run vendor uninstaller first | เรียก uninstaller ของเจ้าของโปรแกรมก่อน |
| Terminate blocking processes | ปิด process ที่อยู่ในโฟลเดอร์ของโปรแกรม (กันไฟล์ถูกล็อก) |
| Secure overwrite (shred) | เขียนทับ 3 รอบ (0x00 → 0xFF → สุ่ม) ก่อนลบไฟล์ |
| Wipe registry keys | ลบ uninstall key + orphan keys ที่เกี่ยวข้อง |
| Recycle bin instead of delete | ย้ายลงถังขยะแทนการลบถาวร |
| Dry run (simulate) | จำลองทั้งหมด ไม่เขียนอะไรลงดิสก์ |

### FORCED UNINSTALL คืออะไร

ปุ่มสีแดง **FORCED UNINSTALL** สำหรับกรณีที่การถอนปกติไม่จบ:

- **ข้าม uninstaller ของเจ้าของโปรแกรม** (ตัวที่มักค้าง/เด้ง dialog/ล้มเหลว)
- **ฆ่า process ที่เกี่ยวข้องทั้งหมด** ทั้งที่อยู่ในโฟลเดอร์ติดตั้ง และ process ที่ชื่อตรงกับชื่อโปรแกรม
- **ลบไฟล์ที่ถูกล็อก**: ถ้าลบตอนนี้ไม่ได้และรันแบบ administrator จะฝาก kernel ลบให้ตอนรีบูต
  (`PendingFileRenameOperations`) แล้วรายงานสถานะ `queued`
- ถ้ารันแบบไม่ elevated จะรายงานตามจริงว่าไฟล์ยังถูกล็อกอยู่และต้องปิดโปรแกรมก่อน — ไม่สัญญาว่ารีบูตแล้วจะหาย
- **บังคับลบ registry ซ้ำทั้งสอง view** (x64/x86) ถ้ารอบแรกพลาด

### หลังลบเสร็จ ระบบตรวจซ้ำให้ (Verify)

หลัง EXECUTE REMOVAL ตัวโปรแกรมจะ**อ่าน registry กับโฟลเดอร์จริงอีกรอบ** แล้วขึ้นแบนเนอร์:

- `VERIFIED CLEAN` — คีย์และโฟลเดอร์หายจริง
- `RESIDUE DETECTED` — ยังเหลืออะไร ระบุเป็นรายการ (พร้อมเหตุผล) และรีเฟรชรายการโปรแกรมให้ทันที

รายการโปรแกรมจะถูก**ดึงใหม่จาก registry ทันที**หลังการลบ (ไม่ต้องกด RESCAN เอง) — นี่คือสาเหตุอันดับหนึ่งของ
คำถาม "ลบแล้วทำไมโปรแกรมยังอยู่": เดิม UI แค่เอาข้อมูลเก่าในหน่วยความจำมาแสดงต่อ

### ทำไมบางทีลบแล้วยังเห็นอยู่ใน Apps & Features

1. **UI ยังไม่อัปเดต** — แก้แล้ว: ตอนนี้ re-enumerate registry ทันทีหลังลบ
2. **ไม่มีสิทธิ์ admin** — คีย์ใต้ HKLM และไฟล์ใน Program Files ลบไม่ได้ถ้าไม่ elevated → สถานะ `blocked`
3. **โปรแกรมเป็น MSI** — ต้องสั่ง `msiexec /x {ProductCode} /qn` ไม่งั้น Windows Installer อาจสร้าง entry กลับมาเอง
   (แก้แล้ว: ตรวจ ProductCode จาก UninstallString แล้วเรียก msiexec ให้)
4. **มี security software บล็อกการเขียน registry ของไฟล์ที่ยังไม่เซ็นชื่อ** — จะขึ้น error พร้อมคำใบ้ให้รัน as admin หรือใส่ exclusion

### GHOSTS (รายการผี)

ปุ่ม **GHOSTS** แสดง entry ใน Apps & Features ที่**ไฟล์ปลายทางหายไปแล้ว** (โฟลเดอร์ติดตั้งหรือ uninstaller.exe ไม่มีอยู่)
— คือขยะที่ทำให้リストรก กด `DELETE KEY` ลบได้ทีละรายการ

### EXPORT LOG

หลังลบจริง มีปุ่ม **EXPORT LOG** เขียน `PURGE-<ชื่อโปรแกรม>-<วันที่-เวลา>.log` ลง Desktop (ถ้าเขียนไม่ได้จะลง temp)

### อื่น ๆ

- **Startup Manager** (แท็บ `STARTUP`): ดู เปิด/ปิด (ผ่าน Windows `StartupApproved`) เปิดโฟลเดอร์ หรือลบรายการที่รันอัตโนมัติตอนเปิดเครื่อง ทั้งจาก Registry (`HKCU`/`HKLM` Run) และโฟลเดอร์ Startup พร้อมแจ้งเตือนรายการที่ไฟล์หาย (`MISSING`)
- **Batch Uninstall** (`BATCH`): ติ๊กเลือกหลายโปรแกรมพร้อมกันใน sidebar เพื่อสแกนและถอนต่อเนื่องในครั้งเดียว
- **Scope & Trace Filters**: กรองรายการโปรแกรมตาม `ALL` / `MACHINE` / `USER` / `MSI` / `LARGE` และกรองร่องรอยตาม `FILES` / `REGISTRY` / `SYSTEM` พร้อมปุ่ม `OPEN` และ `COPY` พาธในแต่ละแถว
- **DELETE ALL Ghosts**: ลบ Ghost entries ทั้งหมดในคลิกเดียว พร้อมรีเฟรช sidebar อัตโนมัติ
- **REGEDIT & CSV Export**: ปุ่มเปิดคีย์ถอนการติดตั้งใน Registry Editor โดยตรง, ส่งออกรายการโปรแกรมทั้งหมดเป็นไฟล์ CSV (`CSV`), และจำค่าตัวเลือก/การเรียงลำดับไว้ให้
- **Keyboard Shortcuts**: กด `/` หรือ `Ctrl+F` ค้นหา, `↑`/`↓` เลื่อนรายการ, `Enter` สแกน, `F5` รีสแกน
- **CLI ใหม่**: `--cli startup [filter]` และ `--cli ghosts`
- เรียงรายการได้ตาม **NAME / PUBLISHER / SIZE / DATE** และแสดงขนาดโดยประมาณกับเวอร์ชันในแต่ละแถว
- ปุ่ม **ADMIN** บน titlebar: relaunch แบบ elevated (UAC)
- ปุ่ม **OPEN FOLDER** เปิดโฟลเดอร์ติดตั้งใน Explorer

### ต้องรันเป็น Administrator ไหม
- per-user (HKCU) → รันแบบผู้ใช้ธรรมดาได้ครบ
- machine-wide (HKLM / Program Files) → ต้อง **Run as administrator** ไม่งั้นขึ้น `blocked` พร้อมคำใบ้
- ปกติไม่ต้องไปหา Run as administrator เอง: เปิดโปรแกรมแล้วมันจะขอ UAC ให้ (ดูหัวข้อ 2)

---

## 2. ติดตั้งลงเครื่อง (Installer) + สิทธิ์ Administrator

### ติดตั้ง

```
dist\AbuUninstaller-Setup-2.1.0.exe              # เปิดหน้าต่าง setup
dist\AbuUninstaller-Setup-2.1.0.exe --silent    # ติดตั้งเงียบ (ใช้ใน script / ไม่มีหน้าจอ)
```

หน้าต่าง setup ให้เลือก 2 ขอบเขต (เลือกได้ก่อนกด INSTALL):

| ขอบเขต | ตำแหน่งติดตั้ง | shortcut | registry | ต้องมี admin |
|---|---|---|---|---|
| **ALL USERS** | `C:\Program Files\Abu Uninstaller` | Start Menu สาธารณะ + Desktop สาธารณะ | `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\AbuUninstaller` | ใช่ |
| **THIS USER** | `%LOCALAPPDATA%\Programs\Abu Uninstaller` | Start Menu ของผู้ใช้ + Desktop ของผู้ใช้ | `HKCU\SOFTWARE\...\Uninstall\AbuUninstaller` | ไม่ต้อง |

- ลงทะเบียนใน **Apps & Features** ครบทุกฟิลด์: `DisplayName`, `DisplayVersion`, `Publisher`,
  `DisplayIcon`, `InstallLocation`, `UninstallString`, `QuietUninstallString`, `InstallDate`,
  `EstimatedSize`, `NoModify`, `NoRepair`, `Comments`
- หน้าต่าง setup แสดงแผนก่อนลงมือ: โฟลเดอร์ปลายทาง, ขอบเขต, สถานะ elevation, จำนวน shortcut,
  registry key, พื้นที่ว่างบนดิสก์, สถานะติดตั้งอยู่แล้วหรือไม่ — แล้วไล่ทีละ step พร้อมผล OK / SKIP / FAIL
- FAIL จะบอกสาเหตุตรง ๆ (เช่น `Access is denied (os error 5)` → ต้องรันเป็น administrator) และไม่ทิ้งงานค้างครึ่ง ๆ
- ติดตั้งเสร็จมีปุ่ม **LAUNCH** เปิดโปรแกรมทันที
- ไฟล์ที่ชื่อมีคำว่า `setup` (เช่น `AbuUninstaller-Setup-2.1.0.exe`) เข้าโหมด setup เองอัตโนมัติ ไม่ต้องใส่ flag
- **ถอน**: `AbuUninstaller.exe --uninstall` หรือกด Uninstall ใน Apps & Features (เรียก `--uninstall --silent`)
  — ลบ shortcut ทั้งสอง, key ใน Apps & Features, แล้วลบโฟลเดอร์ติดตั้ง (ถ้าไฟล์กำลังรันอยู่จะฝาก `cmd` ลบให้หลัง process จบ)

### สิทธิ์ Administrator

- เปิดโปรแกรมแล้วยังไม่ elevated → **โปรแกรม relaunch ตัวเองผ่าน UAC ให้เอง** (ส่ง argument เดิมไปครบ)
  กด Yes ครั้งเดียว ได้สิทธิ์เต็มสำหรับลบ registry / service / ไฟล์ใน Program Files
- ไม่อยากให้ถาม UAC ทุกครั้ง: `--no-elevate`
- ถ้ากด No ที่หน้า UAC → ทำงานต่อแบบผู้ใช้ธรรมดา (badge ขึ้น `USER`) **ไม่วนถามซ้ำ** และไม่ spawn ตัวเองซ้ำ
- โหมด `--cli ...` ไม่ง้าง UAC เอง (ตั้งใจให้ใช้ใน script) — ต้องการสิทธิ์ให้เปิด PowerShell แบบ Run as administrator
- badge บน titlebar มุมขวา: `ADMIN` (เหลือง) = elevated, `USER` = ธรรมดา (กดเพื่อสั่ง elevate ใหม่ได้)

---
## 3. แท็บ PROCESSES (Process Manager)

แท็บที่สองของหน้าต่าง — ดูว่า**ตอนนี้มีอะไรรันอยู่บ้าง** และจัดการได้ทันที

- ตารางสด รีเฟรชเองทุก 2.5 วินาที (กด **PAUSE LIVE** เพื่อหยุด) แสดง PID, ชื่อ, CPU%, RAM, จำนวน thread, path
- ช่องค้นหา (กด `/`) กรองตามชื่อ / path / PID / parent PID
- เรียงได้ตาม **MEM / CPU / NAME / PID**
- ตัวกรอง **ALL / APPS / SYSTEM / FROZEN**
- ปุ่มในแต่ละแถว: ✕ จบงาน, ❄ freeze (☀ thaw), ↗ เปิดโฟลเดอร์ที่มีไฟล์นั้น
- **Kill** — เลือกแถวแล้วกด **END TASK** (หรือปุ่ม ✕ ในแถว) จะขึ้นกล่องยืนยัน; ติ๊ก
  "also kill child processes" เพื่อฆ่าทั้ง tree (ลูกก่อน พ่อทีหลัง เพื่อไม่ให้พ่อ spawn กลับมา)
- **Freeze / Thaw** — ระงับ process ชั่วคราวด้วย `NtSuspendProcess`; ถ้าเปิด process ไม่ได้จะ fallback
  ไประงับทีละ thread (`SuspendThread`) ให้
- ระบบ**ปฏิเสธ**การฆ่า: pid ≤ 4 (kernel), ตัวโปรแกรมเอง, และ process ที่สำคัญของ Windows —
  `system, registry, smss.exe, csrss.exe, wininit.exe, winlogon.exe, services.exe, lsass.exe, memcompression`
  (แสดงป้าย `CRITICAL` ในตาราง และปุ่มจะถูก disable)
- process ที่สิทธิ์ไม่พอจะอ่าน path/RAM ไม่ได้ จะแสดง path ว่าง — ไม่เดาข้อมูลขึ้นมาเอง

CLI เทียบเท่า:

```
AbuUninstaller.exe --cli procs [filter]
AbuUninstaller.exe --cli kill <pid> [--tree]
AbuUninstaller.exe --cli suspend <pid> [--resume]
```

ตัวอย่างผลจริง (ทดสอบแล้ว): `procs node` ขณะรัน busy loop → `95.8` CPU%, `kill <pid>` → process หายจริง,
`suspend <pid>` → process หยุดเขียนไฟล์ heartbeat จริง และ `--resume` → กลับมาเขียนต่อ

---

## 4. โหมด CLI (ไม่ต้องมีหน้าจอ / ไม่ต้องมี WebView2)

```
AbuUninstaller.exe --cli list
AbuUninstaller.exe --cli scan "Adobe Illustrator"
AbuUninstaller.exe --cli remove "Adobe Illustrator"                     # dry run โดยปริยาย
AbuUninstaller.exe --cli remove "Adobe Illustrator" --execute --no-recycle
AbuUninstaller.exe --cli remove "Adobe Illustrator" --execute --force   # forced uninstall
AbuUninstaller.exe --cli procs [filter]      # ดู process ที่รันอยู่
AbuUninstaller.exe --cli kill <pid> [--tree]
AbuUninstaller.exe --cli suspend <pid> [--resume]
```

flags: `--execute`, `--force`, `--restore` (สร้าง restore point), `--no-recycle` (shred), `--keep-registry`,
`--no-uninstaller`, `--keep-processes`

ติดตั้ง/ถอนตัวโปรแกรมเอง:

```
AbuUninstaller.exe --cli install   [--scope user|machine]   # ติดตั้งแบบไม่มีหน้าจอ
AbuUninstaller.exe --cli uninstall [--scope user|machine]   # ถอนแบบไม่มีหน้าจอ
AbuUninstaller.exe --install  [--silent] [--scope user|machine]
AbuUninstaller.exe --uninstall [--silent] [--scope user|machine]
```

---

## 5. สถานะของแต่ละร่องรอย

| สถานะ | ความหมาย |
|---|---|
| `ok` | ลบสำเร็จ |
| `queued` | ไฟล์ถูกล็อก ฝากลบตอนรีบูต (ต้อง elevated) |
| `skipped` | ข้ามตามตัวเลือก (dry run / recycle) |
| `blocked` | สิทธิ์ไม่พอ (ต้อง elevated) |
| `failed` | ลบไม่สำเร็จด้วยเหตุอื่น — รายงานตามจริง ไม่กลบ error |

---

## 6. build จาก source

ต้องมี: Rust 1.80+, MSVC build tools, WebView2 Runtime

```
cargo build --release --offline
:: ได้ target\release\AbuUninstaller.exe
```

```
src/main.rs      Tauri bootstrap, window + icon, commands, boot log
src/cli.rs       โหมด command line (list / scan / remove / procs / kill / suspend / install / uninstall)
src/install.rs   ตัวติดตั้ง/ถอนตัวเอง: copy, shortcut (IShellLinkW), key ใน Apps & Features
src/procs.rs     process manager engine: snapshot, memory, CPU, kill tree, freeze/thaw
src/model.rs     struct ที่ส่งข้าม IPC (serde camelCase)
src/registry.rs  ค้นหา/ลบ uninstall keys + orphan keys + ghost detection (WOW64 ทั้งสอง view)
src/scanner.rs   สแกนร่องรอย + engine ลบ/เขย่า + reboot queue + verify
src/services.rs  Windows services
src/tasks.rs     scheduled tasks
src/win.rs       Win32 helper (elevation, recycle, process, MoveFileEx reboot queue)
ui/              index.html + app.css + app.js (uninstall) + procs.js (process tab)
                 + install.html (หน้าต่าง setup, สไตล์เดียวกัน)
tools/           static-check.js + proctest.js (headless UI test)
icons/           icon.ico + PNG ทุกขนาด (สร้างจากสคริปต์ ไม่ใช้ dependency)
```

---

## 7. หมายเหตุด้านความปลอดภัย

- ค่าเริ่มต้นคือ **dry run** — ต้องติ๊กเอาเองถึงจะลบจริง
- ก่อนลบ ระบบสแกนและแสดงรายการร่องรอยให้ดูก่อนทุกครั้ง
- ลบ registry แบบ tree (`RegDeleteTreeW` → fallback `reg.exe /f`) กับคีย์ที่ตรวจว่าเป็นของโปรแกรมนั้นเท่านั้น
- ไฟล์ที่ถูกล็อกจะถูกรายงาน ไม่ถูกลบเงียบ ๆ
- ไม่มีการส่งข้อมูลออกอินเทอร์เน็ตใด ๆ
- process manager ไม่แตะ process ของ kernel/ระบบ และไม่ฆ่าตัวเอง
---

## 8. หน้าเว็บ (landing page) — `web/`

หน้าโปรโมทแบบมีแอนิเมชัน เปิดได้ทุกเบราว์เซอร์ ไม่ต้อง build ไม่มี dependency จาก npm (GSAP 3.15.1 ฝังไว้ใน `web/vendor/`)

```
node web\serve.js          # http://127.0.0.1:8080
node web\serve.js 9000     # เปลี่ยนพอร์ต
```

เปิดด้วย `file://` ได้เหมือนกัน แต่การกดดาวน์โหลดจะเสถียรกว่าถ้าเสิร์ฟผ่าน HTTP (server ตั้ง `Content-Disposition: attachment` ให้ไฟล์ .exe)

| ไฟล์ | หน้าที่ |
|---|---|
| `web/index.html` | เนื้อหาทั้งหน้า (hero, 6 ร่องรอย, 3 ขั้นตอน, เขียนทับ 3 รอบ, ความปลอดภัย, ดาวน์โหลด, FAQ) |
| `web/css/styles.css` | ธีม dark hacker: เขียว = สำเร็จ, แดง = ยังเหลือ, เหลือง = เตือน |
| `web/css/fonts.css` | `@font-face` ของฟอนต์ที่โฮสต์เอง (Prompt + Chakra Petch, subset ไทย/ละติน) |
| `web/vendor/fonts/` | ไฟล์ `.woff2` 27 ไฟล์ (~345 KB) — ไม่โหลดจาก Google Fonts ตอนเปิดหน้า |
| `tools/fetch_fonts2.js` | ดึงฟอนต์จาก Google Fonts มาวางในโปรเจกต์ (รันครั้งเดียวเมื่ออยากอัปเดตฟอนต์) |
| `web/js/main.js` | GSAP timeline: hero, terminal demo, reveal ตามสกรอลล์, แถบเขียนทับ 3 รอบ |
| `web/vendor/` | gsap, ScrollTrigger, SplitText, DrawSVGPlugin (ไฟล์ในเครื่อง ไม่โหลดจาก CDN) |
| `web/download/` | ไฟล์แจกจ่าย `.exe` ที่หน้าเว็บลิงก์ไป (2 ไฟล์เดิมจาก `dist/`) |
| `web/serve.js` | static server เล็ก ๆ ด้วย Node built-ins |

**รายละเอียดที่ตั้งใจทำ**

- **ดาวน์โหลดได้จริงในหน้าเดียว** — ลิงก์ชี้ไปที่ `web/download/AbuUninstaller-Setup-2.1.0.exe` (มี `download` attribute + toast ยืนยัน)
- **ไม่พึ่ง CDN** — ทุกสคริปต์อยู่ใน `web/vendor/` เปิดแบบออฟไลน์ได้
- **ฟอนต์** — หัวข้อใช้ **Prompt** (600/700/800) เนื้อหาและ UI ใช้ **Chakra Petch** (400–600) ทั้งคู่มีชุดตัวอักษรไทย+ละติน โฮสต์เองใน `web/vendor/fonts/` พร้อม `unicode-range` แยก subset และ `preload` เฉพาะไฟล์ไทยที่ใช้จริง (ตัวเลข/โค้ดยังเป็น monospace ของระบบ)
- **`prefers-reduced-motion`** — ถ้าผู้ใช้ปิดแอนิเมชัน ทุกอย่างจะแสดงนิ่งแต่ครบ
- **กันหน้าจอว่าง** — ถ้า GSAP ไม่โหลด หรือเบราว์เซอร์ไม่ยอมเดินเฟรม (แท็บพื้นหลัง) watchdog 2.4 วินาทีจะสลับเป็นโหมด `no-anim` ให้เนื้อหาทั้งหน้าขึ้นแทนที่จะโปร่งใสค้าง
- **ตัวเลขบนหน้าเว็บเป็นตัวอย่าง (DEMO)** — การ์ด terminal ใช้ข้อมูลจำลองเพื่ออธิบายขั้นตอน ไม่ใช่ผลรันจริง
- **ภาพตัวอย่างหน้าเว็บ** — `promo/web-preview-desktop.png` (1440×4272) และ `promo/web-preview-mobile.png` (390×6225)

ไฟล์ `.exe` ทั้งสองใน `web/download/` เป็นไบนารีเดียวกับที่อยู่ใน `dist/`
`AbuUninstaller-Setup-2.1.0.exe` จะเข้าสู่โหมดติดตั้งทางลัด เพราะชื่อไฟล์มีคำว่า *setup*,
ส่วน `AbuUninstaller-Portable.exe` เปิดแอปตรง ๆ
#   a b u _ u n i n s t a l l e r  
 