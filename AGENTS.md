# AGENTS.md — กติกาการทำงานในรีโปนี้

รีโปนี้มีสองผิวที่ต้องไปด้วยกันเสมอ:

| ผิว | ที่อยู่ | ธรรมชาติ |
|---|---|---|
| แอป Windows | `src/` (Rust/Tauri 2) + `ui/` (HTML/CSS/JS เขียนมือ ไม่มี bundler) | ตัวโปรแกรมจริง |
| เว็บไซต์ | `web/` (static, ไม่มี build step) | หน้าขาย/ดาวน์โหลดที่คนเห็นก่อนโหลดแอป |

เว็บไม่ได้อยู่แค่ในเครื่อง — มันถูกเสิร์ฟจาก VPS จริงที่ `https://uninstaller.abuc0de.com` (ข้อ 2)

## 1. แก้แอป = แก้ `web/` ด้วย ในชุดการเปลี่ยนแปลงเดียวกัน

เมื่อเพิ่มฟีเจอร์ แก้พฤติกรรม หรือเปลี่ยนสิ่งที่ผู้ใช้เห็นในแอป ต้องอัปเดต `web/index.html` ให้ตรงกันในรอบเดียวกัน ไม่ใช่ "ค่อยไปแก้ทีหลัง"

จุดที่ต้องตรวจจริงใน `web/index.html`:

- `#tools` — การ์ดชุด Utility: ตัวเลข 13 Service Presets / 35 Tweaks / 12 Deep Cleaner targets และคำอธิบาย ต้องตรงกับที่แอปทำได้จริง
- `#download` — ป้าย `DOWNLOAD · vX.Y.Z`, ลิงก์ไฟล์ `download/AbuUninstaller-Setup-X.Y.Z.exe`, `<dt>VERSION</dt>`
- hero meta และ footer — ป้าย `vX.Y.Z`
- `<meta name="description">` และ `og:description` — ตัวเลข/คำโปรยฟีเจอร์
- `#faq` และ `#safety` — ถ้าคำตอบเดิมกลายเป็นเท็จเพราะฟีเจอร์ใหม่ ต้องแก้

ข้อบังคับ:

- `web/` เป็นหน้าขาย ไม่ใช่สำเนาของ `ui/` — ห้ามคัดลอกโค้ดหรือสไตล์ของแอปเข้าไป และห้ามให้เว็บสัญญาสิ่งที่แอปยังทำไม่ได้
- งานภายในที่ไม่กระทบผู้ใช้ (refactor, perf, test) ไม่ต้องแก้เว็บ — แต่ต้องบอกให้ชัดว่า "ไม่กระทบหน้าเว็บ" ไม่ใช่เงียบ
- แก้เว็บแล้วต้องเปิดดูจริงก่อนสรุป: `node web/serve.js` → `http://127.0.0.1:8080`

## 2. commit + push = deploy ขึ้น VPS ทุกครั้ง

เป้าหมายคือ VPS เครื่อง `Genfa` (ssh alias ใน `~/.ssh/config`, 217.216.109.180):

- checkout ที่ deploy: `/www/wwwroot/uninstaller.abuc0de.com` (branch `main`, remote เดียวกับรีโปนี้)
- nginx root ชี้ที่ `/www/wwwroot/uninstaller.abuc0de.com/web`
- โดเมน: `https://uninstaller.abuc0de.com`

เพราะ root ชี้เข้า checkout โดยตรง **deploy = fast-forward pull บนเซิร์ฟเวอร์** ไม่ต้อง build ไม่ต้อง rsync/scp:

```bash
git push origin main
ssh Genfa "cd /www/wwwroot/uninstaller.abuc0de.com && git pull --ff-only origin main && git log --oneline -1"
```

ต้องตรวจหลัง deploy (ห้ามประกาศว่า "ขึ้นแล้ว" โดยไม่ตรวจ):

```bash
curl -sI https://uninstaller.abuc0de.com/ | head -1                  # ต้องได้ 200
curl -s  https://uninstaller.abuc0de.com/updates/latest.json        # version ต้องตรงกับที่เพิ่งปล่อย
```

แล้วเปิดหน้าเว็บยืนยันว่าป้ายเวอร์ชันและลิงก์ดาวน์โหลดเป็นของใหม่จริง

กติกาปลอดภัย:

- deploy ได้หลัง push สำเร็จจริงเท่านั้น (pull เอาจาก GitHub ไม่ใช่จากเครื่องนี้)
- ห้าม `git reset --hard` / `git checkout -- .` บน checkout ของเซิร์ฟเวอร์เพื่อ "เคลียร์ให้ pull ผ่าน" — ถ้า pull ไม่ fast-forward หรือมีไฟล์แปลกปลอม ให้หยุดและรายงาน (`.user.ini` เป็นไฟล์ที่คาดว่า untracked อยู่แล้ว)
- ถ้า push จาก sandbox ล้มด้วย `schannel: ... SEC_E_NO_CREDENTIALS` แปลว่า credential ของ GitHub ไม่ถึง agent — ให้ขอให้ผู้ใช้ push เอง แล้วรอ push ลงก่อนจึง deploy ต่อ ห้ามข้าม deploy เพราะ push ไม่ได้
- ถ้า deploy ล้ม ให้บอกตรง ๆ ว่า "ยังไม่ขึ้น" พร้อม error ไม่ใช่ปล่อยผ่าน

## 3. ทุกการอัปเดต = changelog เต็มบนหน้าเว็บ

changelog มีแหล่งความจริงเดียว และต้องตรงกันสามที่:

1. `CHANGELOG.md` ที่รากรีโป — ใหม่สุดอยู่บนสุด
2. `web/index.html` ส่วน `#changelog` — แสดงรายการเดียวกับข้อ 1
3. `web/updates/latest.json` → `release_notes` — ข้อความล้วนสำหรับ in-app update dialog (manifest ต้อง ≤ 64 KiB)

รูปแบบ entry (ภาษาไทยให้เข้ากับเว็บ, ศัพท์เทคนิคคงภาษาอังกฤษ):

```md
## 2.1.2 — 2026-12-04
- เพิ่ม ...
- แก้ ...
```

- ทุกครั้งที่ bump เวอร์ชัน ต้องมี entry ใหม่ + อัปเดต `release_notes` และส่วนบนเว็บพร้อมกัน
- **ห้ามลบหรือเขียนทับ entry เก่า** — changelog คือประวัติเต็ม แก้ได้แค่คำผิด
- เขียนตามที่ทำจริง ไม่อ้างฟีเจอร์ที่ยังไม่เสร็จหรือผลที่ยังไม่พิสูจน์
- เวอร์ชันต้องตรงกันทุกจุด: `Cargo.toml`, `tauri.conf.json`, `src/install.rs` (`APP_VERSION`), `src/main.rs`, `src/cli.rs`, `ui/index.html`, `ui/install.html`, `web/index.html`, `web/updates/latest.json`
- สถานะปัจจุบัน: `#changelog` มีแล้ว (วางหลัง `#download` ก่อน `#faq`, ใช้คลาส `.sect`/`.cl-entry`) — เพิ่ม entry ใหม่บนสุดทุกครั้ง ห้ามลบของเก่า

## Definition of done — งานที่แตะตัวแอป

- [ ] โค้ดแอปแก้เสร็จและทดสอบตามวิธีของรีโป (`cargo build --release --offline`, harness ใน `tools/`)
- [ ] `web/index.html` สะท้อนฟีเจอร์/เวอร์ชันใหม่ (ข้อ 1)
- [ ] `CHANGELOG.md` + `#changelog` + `release_notes` อัปเดตครบ (ข้อ 3)
- [ ] commit + push สำเร็จ
- [ ] deploy แล้ว และ `curl`/เปิดหน้าเว็บยืนยันของใหม่ขึ้นจริง (ข้อ 2)

ลำดับการเผยแพร่ยังตาม `docs/RELEASE.md`: ไบนารีและหน้าเว็บก่อน, `updates/latest.json` ทีหลัง — กติกาข้อ 2–3 ไม่ได้แทนที่ลำดับนั้น
