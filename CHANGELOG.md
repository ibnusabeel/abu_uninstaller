# Changelog

ประวัติการเปลี่ยนแปลงทั้งหมดของ ABU Uninstaller

## 2.2.1 — 2026-12-05
- เพิ่ม motion layer แบบ GSAP และ three.js ใน UI ของแอป พร้อม ambient 3D scene, shred animation และ fallback เมื่อ WebGL ใช้งานไม่ได้
- เพิ่มปุ่มเปิด/ปิด motion และรองรับ prefers-reduced-motion
- ปรับ installer UI ให้มี ambient transition ที่เคลื่อนไหวอย่างนุ่มนวล

## 2.2.0 — 2026-12-04
- เพิ่มแถบลากปรับขนาดความกว้าง Sidebar (`.rail-resizer`) ใช้ได้ทุกแท็บ พร้อมจดจำค่าความกว้างใน `localStorage` และดับเบิลคลิกเพื่อรีเซ็ต
- เพิ่มระบบแจ้งเตือน Popup อัปเดตอัตโนมัติเมื่อเปิดแอปและพบเวอร์ชันใหม่ พร้อมแสดง Changelog
- เพิ่มปุ่มดาวน์โหลดและติดตั้งอัปเดตในตัวแอป (`DOWNLOAD & INSTALL`) ผ่าน WinHTTP HTTPS พร้อมหลอด Progress สด ตรวจ PE Header และค่า `SHA-256` แล้วติดตั้งทับตัวเองและรีสตาร์ทอัตโนมัติ (รองรับทั้งโหมด Installed และ Portable)
- ปรับแต่ง Scrollbar ทั้งแนวตั้งและแนวนอนในแท็บ Processes (`.pt-body`) และหน้าต่างย่อยให้สวยงามกลมกลืนกับแท็บอื่นทั้งในโหมดมืดและโหมดสว่าง

## 2.1.1 — 2026-12-04
- เพิ่มการดึงไอคอนจริง 32×32 RGBA ของโปรแกรมบน Windows ด้วย Win32 API (`ExtractIconExW`, `SHGetFileInfoW`, `GetDIBits`) แสดงด้านหน้ารายการในแท็บ Uninstall, ส่วนหัวโปรแกรมที่เลือก, Startup Manager และ Process Manager
- เพิ่ม Favicon (`favicon.ico`) และไอคอนแอปจริงบนหน้าเว็บไซต์และกล่องดาวน์โหลด

## 2.1.0 — 2026-12-03
- ขยายแท็บ Utility เป็นชุดปรับแต่งให้ Windows เบาลงครบ 5 โหมด: Service Presets (เพิ่มเป็น 13 ชุด รวมถึง Ultra Slim Windows, Bloat & Background, Gaming Low Latency, Touch/Sensors, Hyper-V Guest, Network Lean)
- เพิ่มหน้า Windows Debloat & Tweaks 35 รายการ แยกหมวด Visual, Privacy, Performance, Power, Storage, Network และ Scheduled Tasks ตรวจสถานะจริงและกด Apply หรือ Revert คืนค่าได้ทุกข้อ
- เพิ่มหน้า Deep System Cleaner สแกนและล้างไฟล์ขยะ 12 จุด (User/System Temp, Windows Update/DO Cache, Browser Disk/GPU Caches โดยไม่แตะคุกกี้หรือรหัสผ่าน, DirectX/GPU Shader Caches, Crash Dumps, Logs และ Recycle Bin)
- เพิ่มหน้า UWP Bloatware Remover สแกนและถอนแอปติดเครื่องจาก Microsoft Store พร้อมตัวเลือก Deprovision และระบบป้องกันแพ็กเกจสำคัญของระบบอัตโนมัติ
- เพิ่มหน้า RAM & System Boost สำหรับสั่ง Trim RAM Working Set สด, เปิด/ปิด CompactOS บีบอัดไฟล์ระบบ, ล้าง WinSxS ด้วย DISM, Flush DNS, Reset Winsock, Restart Explorer และสร้างจุด Restore Point
- เพิ่มคำสั่ง Headless CLI: `--cli tweaks`, `--cli clean`, `--cli ram`, `--cli bloat`

## 2.0.1 — 2026-12-03
- แก้ปัญหารายการโปรแกรมที่ถอนเสร็จแล้วยังค้างอยู่ในแถบด้านซ้ายจนกว่าจะกดรีเฟรชเอง และแก้ไขการตรวจสอบร่องรอยหลังการลบ (`verify_app`)
- เพิ่มแท็บ Startup Manager จัดการโปรแกรมเปิดพร้อม Windows ผ่าน `StartupApproved`
- เพิ่มโหมด Batch Uninstall เลือกถอนหลายโปรแกรมต่อเนื่องในคิวเดียว
- เพิ่มตัวกรอง Scope/Trace, ปุ่มเปิดโฟลเดอร์และคัดลอกพาธรายร่องรอย, ปุ่ม Delete All Ghosts, ปุ่มกระโดดเปิดคีย์ใน Regedit, การส่งออกรายการโปรแกรมเป็นไฟล์ CSV และการนำทางด้วยคีย์บอร์ด
- เพิ่มคำสั่ง Headless CLI: `--cli startup` และ `--cli ghosts`
