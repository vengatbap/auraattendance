# Aura Attendance V2 — Physical Kiosk & Biometric Hardware Integration Guide

**Version:** 2.0  
**Last Updated:** 2026-12-11  
**Applies To:** Aura Attendance V2 Web Application (`/attendance`, `/dashboard/settings`, `/api/kiosk/devices`, `/api/attendance/*`)

---

## 1. How a Web App Works as Physical Kiosk Hardware

Because Aura Attendance V2 is built as a **Progressive Web App (PWA)** with self-hosted AI face-recognition models (`/models/*`), a Service Worker (`public/sw.js`), hardware camera/GPS APIs, and revocable per-device authentication (`kiosk_devices`), **you do not need a native mobile app to deploy physical wall-mounted kiosks today.**

There are **three hardware integration tiers**, ranging from **ready right now with zero code changes** to **enterprise third-party biometric terminal integration**:

| Tier | Hardware Type | Ready Today? | Best For |
| :--- | :--- | :--- | :--- |
| **Tier 1** | Wall-Mounted Tablet Kiosk (iPad, Android Tablet, Windows Touch PC) running `/attendance` in Kiosk/MDM Mode | **YES — Ready Today** | Offices, retail stores, clinics, restaurants, warehouses, construction site cabins |
| **Tier 2** | Tablet Kiosk + USB/Bluetooth Peripherals (External 1080p Webcam, USB HID RFID/Badge Reader, Android Web NFC) | **Webcam: YES Today**<br>**RFID/NFC: Minor Frontend + DB Adapter** | Sites requiring dual-factor badge + face or gloved workers |
| **Tier 3** | Dedicated Third-Party Biometric Terminals (ZKTeco, Hikvision, Suprema, eSSL fingerprint/face wall units) | **Requires Integration Adapter (Architecture Below)** | Factories, harsh outdoor environments, customers with existing ZKTeco/Hikvision hardware |

---

## 2. Tier 1 (Ready Today): Deploying Physical Tablet Kiosks

### 2.1 Recommended Hardware Bill of Materials (Per Branch/Site)
- **Tablet:**
  - *Android (Recommended for MDM & cost):* Samsung Galaxy Tab A9+ (11") or Lenovo Tab M11 (minimum 4 GB RAM, front camera ≥ 5 MP, Wi-Fi + optional 4G/LTE SIM).
  - *Apple:* iPad 10th Gen (10.9") with Center Stage front camera.
  - *Windows:* 10"–15" All-in-One Touchscreen PC (e.g., Elo Touch) with built-in 1080p webcam.
- **Enclosure & Mount:** Anti-theft VESA wall mount or weighted reception floor/desk stand positioned at **145–155 cm eye level**.
- **Power:** Continuous USB-C / PoE-to-USB-C power splitter (battery health limit set to 80% in Samsung/MDM settings to prevent swelling).
- **Lighting (Important for Face Accuracy):** Avoid mounting directly facing a bright glass doorway/sunlight (strong backlighting causes silhouette frames). For dim corridors, add a low-cost diffused LED ring/bar light above the tablet.

### 2.2 Step-by-Step Provisioning Using Aura's Built-In Kiosk System

Aura already implements secure, user-less kiosk pairing so **no admin stays logged into the physical tablet**:

1. **Create the Site Geofence (Admin Dashboard):**
   - Go to `/dashboard/sites/new`, enter the branch coordinates (latitude/longitude) and geofence radius (e.g., `100`–`300` meters), and set `Allowed Devices` to `kiosk`, `tablet`, or `both`.
2. **Generate a Revocable Kiosk Device Key (Admin Dashboard):**
   - Go to `/dashboard/settings` → **Kiosk Devices** section.
   - Click **Provision New Kiosk Device**, enter a name (e.g., `Manama HQ Lobby Tablet`), a unique `deviceCode` (e.g., `HQ-LOBBY-01`), and bind it to the specific **Site**.
   - Click **Create**. The backend (`POST /api/kiosk/devices`) generates a one-time key `aura_kiosk_<48-hex-chars>`, stores only its SHA-256 hash in `kiosk_devices.token_hash`, and displays the plaintext key **once**. Copy it immediately.
3. **Pair the Physical Tablet (`/attendance`):**
   - Open Chrome (Android/Windows) or Safari (iPad) on the tablet and navigate to `https://<your-domain>/attendance`.
   - *(Note: **HTTPS is mandatory** in all browsers to access the camera `getUserMedia` and GPS `navigator.geolocation`.)*
   - Allow **Camera** and **Location** permissions permanently when prompted.
   - Tap the **Provision / Kiosk Key** icon to open the provisioning modal, paste `aura_kiosk_...`, and submit.
   - The tablet calls `GET /api/attendance/kiosk-sync` with header `x-kiosk-key`:
     - Validates the device key and binds the tablet strictly to that organization and `allowedSiteId`.
     - Downloads a signed short-lived `kioskToken`, organization attendance rules (`faceMatchThreshold`, `gracePeriodMinutes`, `minimumPunchGapMinutes`), site list, and encrypted-at-rest employee face descriptors for that site.
     - Saves them in `localStorage` (`aura_kiosk_device_key`, `aura_kiosk_token`, `aura_kiosk_config`, `aura_kiosk_sites`, `aura_kiosk_profiles`).
     - The Service Worker (`public/sw.js`) precaches all 3 neural networks (`/models/ssd_mobilenetv1_*`, `face_landmark_68_*`, `face_recognition_*`) locally so the kiosk has **zero dependency on external CDNs** and continues recognizing faces offline.
4. **Install as Fullscreen App (PWA):**
   - Because `src/app/manifest.ts` sets `start_url: "/attendance"` and `display: "standalone"`, tap **Add to Home Screen / Install App** so the browser address bar disappears.

### 2.3 Locking Down the Physical Tablet (Single-App Kiosk Mode)

To prevent employees from exiting the browser, changing settings, or opening YouTube/other apps:

| OS | Recommended Lockdown Method | Key Settings to Enable |
| :--- | :--- | :--- |
| **Android (Best Value)** | **Fully Kiosk Browser** (paid license ~€8/device) or **Android Enterprise MDM** (Scalefusion, Hexnode, ManageEngine, Intune) | Start URL = `https://<domain>/attendance`; Keep Screen On = ON; Auto-Brightness or Dim when idle + Motion Detection Wake; Disable Status Bar & Back/Home buttons; Auto-Reload on crash; Grant Camera + Location permanently |
| **iPadOS** | **Apple Supervised Single App Mode** (via Apple Business Manager + MDM) or **Guided Access** (for 1–3 pilot tablets) | Lock to Safari / Kiosk wrapper on `/attendance`; Auto-Lock = Never; Disable touch on top status bar; Set Guided Access passcode |
| **Windows Touch PC** | **Edge / Chrome Kiosk Mode** (`msedge.exe --kiosk https://<domain>/attendance --edge-kiosk-type=fullscreen`) or Windows Assigned Access | Auto-login Windows kiosk account; auto-launch Edge in fullscreen; allow camera & geolocation via Group Policy for your domain |

### 2.4 How Online & Offline Kiosk Punching Works Under the Hood

```
Employee stands in front of tablet camera (/attendance)
   │
   ├─► 1. Frame Quality & Anti-Spoofing (Browser)
   │      • Lighting check (rejects too-dark frames)
   │      • Single-face check (rejects multi-face frames: faceCount > 1)
   │      • Active PAD / Liveness: Eye Aspect Ratio (EAR) blink OR head-motion nose-delta
   │      • Generates 128-D face embedding via self-hosted @vladmandic/face-api
   │
   ├─► 2A. ONLINE MODE → POST /api/attendance/punch (with kioskToken + embedding + liveness + GPS)
   │      • Server verifies kioskToken JWT & device org/site scope
   │      • Server runs Euclidean distance match against DB face_profiles (<= faceMatchThreshold)
   │      • Server enforces geofence, shift grace period, duplicate punch gap, multiple-punch policy
   │      • Writes attendance_logs + audit_logs atomically
   │      • Tablet shows green confirmation card (Name, Check-In/Out, Site) and resets in 3s
   │
   └─► 2B. OFFLINE MODE (Wi-Fi drops)
          • Face is matched locally against cached aura_kiosk_profiles
          • Punch is queued in localStorage ("aura_pending_punches") with original capturedAt + clientEventId
          • NOTE: PIN fallback is strictly blocked offline (OFFLINE_PIN_PROHIBITED) for security
          • When Wi-Fi returns, tablet auto-drains up to 50 punches/batch to POST /api/attendance/sync
          • Server re-verifies each queued face embedding, preserves original capturedAt, and deduplicates via clientEventId
```

### 2.5 Revoking a Lost or Stolen Tablet
If a tablet is damaged, replaced, or stolen:
1. Admin goes to `/dashboard/settings` → **Kiosk Devices** → clicks **Revoke** (`DELETE /api/kiosk/devices?id=<uuid>`).
2. The device key is immediately marked inactive and logged in `audit_logs` (`KIOSK_DEVICE_REVOKED`).
3. Any subsequent sync or punch attempt from that tablet fails with HTTP `401 Unauthorized`.

---

## 3. Tier 2: USB / Bluetooth Peripherals on a Tablet Kiosk

If a customer wants **RFID Cards**, **NFC Badges**, or **High-Sensitivity Cameras** connected to the web kiosk:

1. **External USB 1080p Wide-Dynamic-Range (WDR) Webcam (Works Today):**
   - Plug into a Windows touch PC or Android tablet via USB-C OTG hub. Chrome automatically exposes it via `navigator.mediaDevices.getUserMedia()`. Useful for outdoor/backlit entrances where built-in tablet cameras struggle.
2. **USB HID RFID Card Reader (125kHz EM / 13.56MHz Mifare) — ~1 Day Implementation:**
   - Standard USB RFID readers emulate a USB keyboard: when a badge is tapped, the reader types `0012485921` + `Enter`.
   - **Integration design:**
     - Add `cardUid` (unique per organization) to `employees` via Drizzle migration.
     - Add a hidden keyboard-wedge listener in `/attendance` (when `RFID` mode is active) that captures rapid keystrokes ending in `Enter`.
     - Submit `{ method: "RFID", cardUid, kioskToken }` to `POST /api/attendance/punch` → `AuthenticationService` resolves employee by `(organizationId, cardUid)` and feeds directly into the existing 7-stage `AttendanceEngine`.
3. **Android Tablet Built-In NFC (Web NFC API) — ~1 Day Implementation:**
   - Chrome on Android supports `new NDEFReader().scan()` over HTTPS.
   - Tapping an NFC employee card reads `serialNumber` and submits `{ method: "NFC", cardUid: serialNumber, kioskToken }` to `POST /api/attendance/punch`.

---

## 4. Tier 3: Integrating Dedicated Biometric Terminals (ZKTeco, Hikvision, Suprema, eSSL)

> **Current Status:** Third-party hardware biometric terminal integrations (ZKTeco, Hikvision, Suprema, eSSL) are **not yet built** in Aura Attendance V2. Below is the recommended production architecture when a customer requires existing wall-mounted fingerprint/face devices.

### 4.1 Architecture Option A: Cloud Push Protocol (Recommended — Zero On-Premises Server)
Modern ZKTeco (`WDMS / ADMS / iClock HTTP Push`) and Hikvision (`ISAPI / HikConnect Event Push`) terminals push attendance punches directly over HTTP/HTTPS to a cloud endpoint.

```
[ZKTeco / Hikvision Terminal] ──HTTPS Push──► [POST /api/integrations/biometric/push]
                                                      │
                                                      ├─ Authenticate terminal via kiosk_devices (deviceCode + secret)
                                                      ├─ Normalize payload (deviceUserId → employeeCode, timestamp, verifyMode)
                                                      ├─ Deduplicate via (organizationId, deviceCode, externalEventId)
                                                      └─ Invoke AttendanceEngine.processPunch({ authMethod: "HARDWARE_TERMINAL" })
                                                                 │
                                                                 ▼
                                                      [attendance_logs + audit_logs → Feeds Payroll Automatically]
```

**Why this fits Aura cleanly:**
- Reuses `kiosk_devices` table (adding `deviceType: "web_kiosk" | "zkteco_adms" | "hikvision_isapi"`) for authentication and site binding.
- Reuses `AttendanceEngine` (shift matching, late/grace calculation, overtime, duplicate-gap filtering, overnight shift handling, and payroll summaries).
- No SQL in route handlers; all persistence goes through repositories and `AuditService.log()`.

### 4.2 Architecture Option B: Local Edge Sync Agent (For Legacy LAN-Only Devices)
Older ZKTeco / eSSL terminals only speak binary TCP on port `4370` inside a private office LAN and cannot reach the public internet directly.

- Deploy a lightweight **Aura Edge Bridge** (Docker container or Windows Service on a local mini-PC / Raspberry Pi inside the branch LAN).
- Every 30 seconds, the bridge pulls new punch records from the terminal over LAN (`TCP 4370`), attaches the branch's provisioned `x-kiosk-key`, and pushes batches to Aura's cloud endpoint `POST /api/attendance/sync` over HTTPS.
- If branch internet goes down, the Edge Bridge buffers punches in local SQLite until connectivity returns.

### 4.3 Hardware Procurement & Pilot Recommendation
- **For Pilot Customers (Phase 7):** Deploy **Tier 1 (Samsung/Lenovo Android Tablet + Fully Kiosk Browser + VESA Wall Mount)**. It requires **zero new hardware drivers**, supports Face + Active Liveness + PIN fallback + Offline queuing today, and costs ~\$200–\$300 per site.
- **For Industrial/Factory Customers requesting Fingerprint/ZKTeco:** Scope **Tier 3 Option A (ADMS Push Endpoint)** as a Phase 6/8 connector (~3–5 engineering days + 1 physical ZKTeco test device in your office).
