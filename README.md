# Web Auditor — Automated QA, Security & Source Code Audit Platform

Aplikasi lokal full-stack (**Vite + React + Express + TypeScript + Playwright + SQLite**) yang memiliki **engine audit otomatis** sekaligus **dashboard workspace & HTML report exporter** mandiri.

## Fitur Utama
- **Workspace Proyek & Histori Tren Skor:** Kelola banyak proyek dan bandingkan progres skor antar versi audit.
- **Full Audit (Black-Box Web + White-Box Source Code):**
  - **Functional & Stability (Playwright):** Multi-page crawler, deteksi console errors, uncaught JS exceptions, failed network requests (4xx/5xx), broken images, dan Feature Inventory otomatis.
  - **UI/UX & Responsive:** Screenshot otomatis **Desktop (1440×900)**, **Tablet (768×1024)**, dan **Mobile (390×844)** + deteksi horizontal overflow, tap-target kecil, dan unlabeled buttons.
  - **Accessibility (WCAG 2.1):** Scan DOM menggunakan `axe-core` secara offline.
  - **Performance & SEO:** Mengukur `TTFB`, `FCP`, `LCP`, `CLS`, transfer size, large assets, dan kelengkapan tag SEO.
  - **Web Security:** Security headers (`CSP`, `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`), cookie flags, client secret leak scan, dan probe file sensitif non-destruktif.
  - **Source Code & Dependency Audit:** Mendukung folder lokal maupun shallow-clone URL GitHub; deteksi tech stack, `.env`/secret leaks, antipattern keamanan kode, metrik maintainability, serta `npm audit`.
- **Authenticated Audit:** Mendukung Form Login otomatis, Cookie sesi, atau Authorization Header + daftar rute terproteksi (`/dashboard`, `/admin`, dll.).
- **Rubrik Skor Fleksibel:** Preset *Final Project / TRPL Kampus*, *Standard Web QA*, *Security-First*, *UI/UX Focus*, serta bobot kustom per kategori.
- **Hybrid AI Opsional (BYOK):** Integrasi opsional Google Gemini atau OpenAI-compatible API di halaman Pengaturan (100% fungsional tanpa API key).
- **Live HTML Preview & Export `Laporan-Audit.html`:** Menghasilkan 1 file HTML mandiri (CSS inline + screenshot base64) yang bisa langsung dilihat dengan toggle Desktop/Tablet/Mobile atau dibagikan offline.

## Cara Menjalankan

```bash
npm install
npm run dev
```

- Dashboard UI: `http://localhost:5173`
- Backend API: `http://127.0.0.1:4100`

## Skrip Berguna
- `npm run typecheck` — cek TypeScript pada `server` dan `client`
- `npm run test` — jalankan unit test engine audit
- `npm run build` — build production (`server/dist` dan `client/dist`)
- `npm run start` — jalankan server production (melayani API + UI terkompilasi di port 4100)
