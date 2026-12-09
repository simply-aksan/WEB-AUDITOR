# Web Auditor

Platform audit otomatis full-stack (**React + Express + TypeScript + Playwright + SQLite**) untuk mengecek **kualitas web, keamanan, aksesibilitas, performa, dan source code** dalam satu dashboard, lengkap dengan export **HTML Report** mandiri.

---

## Fitur Utama

| Kategori | Cakupan |
| :--- | :--- |
| **Functional & Links** | Multi-page crawl, console/JS error, failed request (4xx/5xx), broken links, negative form test |
| **UI/UX & Responsive** | Screenshot & cek overflow di **5 viewport** (`1920`, `1366`, `768`, `390`, `320` px), tap target |
| **Accessibility** | Audit **WCAG 2.1** multi-halaman via `axe-core` offline |
| **Performance & SEO** | Web Vitals (`TTFB`, `FCP`, `LCP`, `CLS`), kompresi, render-blocking, tag SEO, `robots.txt` |
| **Security & RBAC** | Security headers, cookie flags, CORS, Open Redirect, debug panel probe, Multi-Role RBAC |
| **Code & Database** | N+1 query, duplikasi kode, `.env.example` drift, SoftDeletes/FK, test suite & CVE scanner |
| **Laporan & AI** | Rubrik skor fleksibel, **Agentic AI (BYOK)** opsional, export `Laporan-Audit.html` offline |

---

## 1. Instalasi Awal

Prasyarat: **Node.js v20+** dan **npm**.

```bash
npm install
npx playwright install chromium
```

---

## 2. Menjalankan Web Auditor

Pilih salah satu mode di bawah ini:

### Mode A — Development (Localhost)

```bash
npm run dev
```

- **Dashboard UI:** `http://localhost:5173`
- **Backend API:** `http://127.0.0.1:4100`

### Mode B — Production (Build Lokal)

```bash
npm run build
npm run start
```

- **Dashboard UI + API:** `http://127.0.0.1:4100`

---

## 3. Cara Pakai (Step-by-Step)

### Step 1: Pasang API Key AI *(Opsional)*

Aplikasi tetap berjalan **100% tanpa API key**. Isi bagian ini hanya jika ingin mengaktifkan **Agentic AI Code Auditor**:

1. Buka menu **Pengaturan & AI** (`/settings`).
2. Pilih provider:
   - **Google Gemini** (`gemini-3.5-flash`, `gemini-3.8-flash`, dll.)
   - **OpenAI / Compatible** (OpenAI, OpenRouter, Groq, Ollama) — isi juga **Base URL**
3. Masukkan **API Key** *(tersimpan lokal di `server/data/auditor.db`)*.
4. Klik **Test Koneksi AI** -> pastikan berhasil -> klik **Simpan Pengaturan**.

> Untuk menghapus key kapan saja, klik **Hapus Key** di sebelah kolom API Key.

---

### Step 2: Pilih Target Audit (2 Versi)

Buka menu **Audit Baru** (`/audit/new`), lalu ikuti sesuai lokasi web target Anda:

#### Versi 1 — Web dari `localhost`

1. Jalankan server web target di terminal terpisah (contoh: `http://localhost:3000` atau `http://127.0.0.1:8000`).
   > Pastikan port target **tidak bentrok** dengan port Web Auditor (`4100` dan `5173`).
2. Pastikan web target bisa dibuka di browser.
3. Di form **Audit Baru**, isi **URL Website Live** dengan alamat localhost target:
   ```text
   http://localhost:3000
   ```
4. *(Opsional)* Drag & drop **Folder Proyek Lokal** agar audit Source Code, Database, dan Test Suite ikut berjalan.

#### Versi 2 — Web yang Sudah Di-deploy

1. Pastikan URL publik target bisa diakses online.
2. Di form **Audit Baru**, isi **URL Website Live** lengkap dengan `https://`:
   ```text
   https://domain-anda.com
   ```
3. *(Opsional)* Tambahkan **URL GitHub** atau **Folder Proyek Lokal** jika ingin menggabungkan audit web live dengan audit source code.

---

### Step 3: Konfigurasi & Jalankan Audit

1. Pilih **Proyek** (atau buat baru) dan atur **Maksimal Halaman Crawl (1–20)**.
2. Centang **Modul Audit** yang dibutuhkan.
3. *(Opsional)* Buka panel **Autentikasi** jika web target butuh login (Form Login, Cookie, Auth Header, atau akun Multi-Role RBAC).
4. Pilih **Rubrik Skor** -> aktifkan toggle **Gunakan Agentic AI** *(jika API key sudah terpasang)* -> klik **Mulai Audit**.

---

### Step 4: Pantau & Export Laporan

1. Pantau progres audit secara real-time di halaman **Audit Live**.
2. Setelah selesai, periksa **Skor Total**, daftar temuan (*Critical* s.d. *Info*), dan screenshot **5-Viewport**.
3. Klik **Export HTML** untuk mengunduh `Laporan-Audit.html` (1 file mandiri yang bisa dibuka offline).

---

## Skrip Berguna

| Perintah | Fungsi |
| :--- | :--- |
| `npm run dev` | Jalankan mode development (`5173` + `4100`) |
| `npm run build` | Build production (`client/dist` & `server/dist`) |
| `npm run start` | Jalankan server production (`4100`) |
| `npm run typecheck` | Cek tipe TypeScript (`server` & `client`) |
| `npm run test` | Jalankan unit test engine audit |
