# 📋 Standar Operasional Prosedur (SOP) & Aturan Deploy Proyek SIMNI Next ke Firebase

Dokumen ini menetapkan aturan baku, checklist keamanan, dan tata cara deployment aplikasi **SIMNI (Sistem Informasi Manajemen Nilai & Informasi)** berbasis Next.js ke ekosistem **Google Firebase**.

---

## 1. Ringkasan Arsitektur & Kriteria Hosting

### 1.1 Karakteristik Aplikasi SIMNI
- **Framework**: Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4.
- **Model Rendering**: Hybrid (Client Components, Server Components, dan Node.js Route Handlers / API).
- **Ketergantungan Backend Server**:
  - `server-only` logic & cookie HMAC signing (`SESSION_SECRET`).
  - Autentikasi sesi server (`/api/auth/session`, `/api/auth/register`, `/api/auth/otp`).
  - `firebase-admin` SDK untuk operasi administratif berprivilese tinggi.
  - Export laporan Excel di server via `exceljs`.
  - Tanda tangan upload gambar siswa via Cloudinary API.

### 1.2 ⚠️ Larangan Keras: Tidak Menggunakan Static Export
> [!CAUTION]
> **DILARANG MENGGUNAKAN `output: 'export'` (Next.js Static HTML Export).**
> Penggunaan static export akan menonaktifkan seluruh API Route Handlers (`src/app/api/*`), cookie-based session authentication, middleware server, serta Firebase Admin SDK. Aplikasi SIMNI **wajib** dideploy pada lingkungan yang mendukung runtime Node.js / Server-Side Rendering (SSR).

### 1.3 Pilihan Target Hosting: Skema Berbayar vs 100% Gratis (0 Rupiah Selamanya)

| Parameter | Opsi 1: Firebase App Hosting (Google) | Opsi 2: Vercel Hobby + Firebase Spark (100% GRATIS) |
|---|---|---|
| **Biaya** | Pay-as-you-go (Gratis kuota bulanan, tapi...) | **Rp 0 (100% Gratis Selamanya)** |
| **Kartu Kredit** | **WAJIB** (Harus upgrade ke paket Blaze) | **TIDAK PERLU KARTU KREDIT SAMA SEKALI** |
| **Dukungan Next.js 16** | Cloud Run (Native) | Native (Dibuat langsung oleh tim Next.js) |
| **API Route Handlers** | Didukung penuh | Didukung penuh (Node.js Serverless) |
| **Firebase RTDB & Auth** | Firebase Realtime Database | Firebase Realtime Database (Spark Plan) |
| **Rekomendasi** | Untuk organisasi dengan kartu kredit | **Solusi Terbaik untuk 0 Rupiah Selamanya** |

> [!IMPORTANT]
> **Mengapa Firebase murni tidak bisa 0 rupiah tanpa kartu kredit untuk Next.js?**
> Di Firebase, paket gratis (**Spark Plan**) hanya menyediakan *Static Hosting* (hanya file HTML/CSS/JS statis). Semua komputasi server (Cloud Functions, Cloud Run, dan App Hosting) dikunci oleh Google dan mewajibkan kartu kredit (Blaze Plan). Karena aplikasi SIMNI memiliki **12+ API Route Handlers** dan dependensi `firebase-admin` untuk mutasi data, aplikasi **tidak dapat berjalan sebagai static hosting murni**.
> 
> **Solusi 100% Gratis 0 Rupiah Selamanya:**
> Pisahkan beban komputasi:
> 1. **Server & Web App (Next.js 16)**: Dideploy ke **Vercel Hobby Plan** (Gratis selamanya, tanpa kartu kredit, kapasitas sangat besar: 100GB bandwidth/bulan).
> 2. **Database & Autentikasi**: Tetap berada di **Firebase Spark Plan** (`admin-kelas-3a`) yang 100% gratis selamanya (1 GB database, 10 GB download/bulan, security rules sudah aktif).

---

## 2. Aturan Mutlak Sebelum Deploy (Pre-Deployment Quality Gates)

Setiap deployment ke production **WAJIB** melewati gerbang pengujian (quality gates) berikut secara berurutan:

| No | Tahap Verifikasi | Perintah | Kriteria Lolos |
|---|---|---|---|
| 1 | **TypeScript Check** | `npm run typecheck` | 0 errors, tidak ada pelanggaran tipe data |
| 2 | **ESLint Check** | `npm run lint` | 0 errors |
| 3 | **Unit & Integration Tests** | `npm run test` | Semua test suite lulus (100% pass) |
| 4 | **Production Build** | `npm run build` | Berhasil menghasilkan artifact `.next` tanpa kegagalan kompilasi |
| 5 | **Database Rules Test** | `npm run test:rules` | Seluruh skenario izin baca/tulis RTDB terverifikasi aman |

> [!TIP]
> Jalankan perintah gabungan:
> ```bash
> npm run ci
> ```
> Jika ada satu saja tahap yang gagal, proses deployment **HARUS DIBATALKAN** dan diperbaiki terlebih dahulu.

---

## 3. Aturan Manajemen Lingkungan & Keamanan Rahasia (Environment & Secrets)

### 3.1 Klasifikasi Variabel Lingkungan

#### A. Public Client Variables (Dapat diakses browser)
Variabel ini aman disertakan di build client:
```env
NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSy...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
NEXT_PUBLIC_FIREBASE_DATABASE_URL=https://your-project-id-default-rtdb.asia-southeast1.firebasedatabase.app
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=000000000000
NEXT_PUBLIC_FIREBASE_APP_ID=1:000000000000:web:...
NEXT_PUBLIC_MOCK_DATABASE=false
```
> [!IMPORTANT]
> Di production, pastikan `NEXT_PUBLIC_MOCK_DATABASE` diset ke `false` agar aplikasi terhubung ke database live.

#### B. Server-Only Secrets (Wajib Dirahasiakan & Terisolasi)
Variabel ini **TIDAK BOLEH** bocor ke client:
```env
# Kunci enkripsi sesi HMAC-SHA256 (Wajib minimal 32 karakter acak yang kuat)
SESSION_SECRET=your_32_character_minimum_random_secret_string

# Kebijakan verifikasi email
REQUIRE_EMAIL_VERIFIED=false

# Kredensial Firebase Admin SDK (JSON string)
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"...","private_key":"..."}

# Kredensial Cloudinary (Opsional untuk upload foto siswa)
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

### 3.2 ⚠️ Kebijakan Zero-Leak Kredensial
1. **Dilarang keras melakukan commit file `.env.local` atau file Service Account Key `.json` ke Git repository.**
2. Pastikan file `.gitignore` selalu menyertakan:
   ```gitignore
   .env*.local
   service-account*.json
   firebase-debug.log
   ```
3. Pada **Firebase App Hosting**, rahasia server (`SESSION_SECRET`, `FIREBASE_SERVICE_ACCOUNT_KEY`, `CLOUDINARY_*`) wajib dikelola melalui **Google Cloud Secret Manager**:
   ```bash
   npx firebase-tools apphosting:secrets:set SESSION_SECRET
   npx firebase-tools apphosting:secrets:set FIREBASE_SERVICE_ACCOUNT_KEY
   ```

---

## 4. Konfigurasi File Deployment

### 4.1 Konfigurasi `firebase.json`
Pastikan file `firebase.json` mendefinisikan rules database dan konfigurasi hosting yang sesuai:

```json
{
  "database": {
    "rules": "database.rules.json"
  },
  "apphosting": {
    "backendId": "simni-app",
    "rootDir": "/",
    "ignore": [
      "node_modules",
      ".git",
      "firebase-debug.log",
      "firebase-debug.*.log",
      "tests",
      "coverage"
    ]
  },
  "emulators": {
    "database": {
      "port": 9000
    },
    "ui": {
      "enabled": false
    }
  }
}
```

### 4.2 Konfigurasi `apphosting.yaml`
Untuk deployment via Firebase App Hosting, buat atau sesuaikan `apphosting.yaml`:

```yaml
# Pengaturan Firebase App Hosting untuk SIMNI Next.js
runConfig:
  cpu: 1
  memoryMiB: 1024
  minInstances: 0
  maxInstances: 5
  concurrency: 80

env:
  - variable: NEXT_PUBLIC_MOCK_DATABASE
    value: "false"
  - variable: SESSION_SECRET
    secret: SESSION_SECRET
  - variable: FIREBASE_SERVICE_ACCOUNT_KEY
    secret: FIREBASE_SERVICE_ACCOUNT_KEY
```

---

## 5. Prosedur Eksekusi Deployment (Langkah demi Langkah)

### Langkah 1: Persiapan Akun & Login Firebase CLI
Pastikan developer atau CI runner sudah terautentikasi ke akun Google yang memiliki hak akses pemilik/editor di project Firebase:
```bash
# Login ke Firebase CLI
npx firebase-tools login

# Melihat daftar project yang tersedia
npx firebase-tools projects:list

# Memilih active project
npx firebase-tools use <YOUR_PROJECT_ID>
```

### Langkah 2: Verifikasi & Audit Kesiapan Kode Lokal
Sebelum melakukan pengunggahan apa pun, jalankan pipeline validasi:
```bash
npm run ci
```
Pastikan status keluar dengan kode `0` (lulus semua tahap).

### Langkah 3: Deploy Security Rules Realtime Database
Deploy aturan keamanan database terlebih dahulu:
```bash
npx firebase-tools deploy --only database
```
> [!NOTE]
> Periksa pesan konfirmasi dari CLI bahwa aturan `database.rules.json` telah aktif terpasang pada instance Realtime Database target.

### Langkah 4: Setup & Deploy Web Application

#### Opsi A: Deployment 100% Gratis (0 Rupiah Selamanya Tanpa Kartu Kredit) - SANGAT DIREKOMENDASIKAN
Gunakan kombinasi **Vercel Hobby Plan (Frontend & API Serverless)** + **Firebase Spark (Database & Auth)**:

1. **Install Vercel CLI (atau gunakan web dashboard Vercel)**:
   ```bash
   npx vercel login
   ```
2. **Deploy Aplikasi ke Production**:
   ```bash
   npx vercel --prod
   ```
3. **Konfigurasi Environment Variables di Vercel Dashboard** (Settings > Environment Variables):
   - Masukkan seluruh variabel dari `.env.local`:
     - `NEXT_PUBLIC_FIREBASE_API_KEY`
     - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
     - `NEXT_PUBLIC_FIREBASE_DATABASE_URL`
     - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
     - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
     - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
     - `NEXT_PUBLIC_FIREBASE_APP_ID`
     - `NEXT_PUBLIC_MOCK_DATABASE=false`
     - `SESSION_SECRET` (string acak minimal 32 karakter)
     - `FIREBASE_SERVICE_ACCOUNT_KEY` (jika menggunakan fitur Admin SDK penuh)
4. **Hasil**: Aplikasi langsung aktif di domain gratis `*.vercel.app` (atau domain sekolah Anda), SSL gratis otomatis, kecepatan CDN global, dan **Rp 0 selamanya**.

#### Opsi B: Melalui Firebase App Hosting (Memerlukan Blaze Plan / Kartu Kredit)
1. Upgrade project ke Blaze di Firebase Console.
2. Inisialisasi backend App Hosting di project:
   ```bash
   npx firebase-tools apphosting:backends:create --location asia-southeast1
   ```
3. Lakukan deploy dari source:
   ```bash
   npx firebase-tools deploy --only apphosting
   ```

#### Opsi C: Melalui GitHub Actions (CI/CD Otomatis)
Hubungkan repository GitHub ke Vercel atau Firebase App Hosting:
- Setiap push ke `main` otomatis dites (`npm run ci`) dan dideploy ke production.

---

## 6. Verifikasi Pasca Deploy (Post-Deployment Smoke Test)

Setelah deployment berhasil, lakukan uji coba langsung (smoke test) pada URL live:
1. **Akses Halaman Publik**:
   - Buka `/login` dan pastikan halaman memuat dengan status HTTP 200 tanpa error CSP di console browser.
2. **Pengujian Autentikasi**:
   - Coba lakukan autentikasi login pengguna.
   - Periksa bahwa cookie sesi terenkripsi (`session`) berhasil dibuat dengan atribut `HttpOnly`, `Secure`, dan `SameSite`.
3. **Pengujian Navigasi & Hak Akses (RBAC)**:
   - Akses `/dashboard`, `/students`, dan `/grades`.
   - Pastikan data berhasil dimuat dari Realtime Database live.
4. **Pengujian Route Handlers & Admin SDK**:
   - Uji pembuatan laporan atau verifikasi token pada endpoint `/api/auth/session`.
   - Pastikan tidak ada kegagalan koneksi Firebase Admin SDK di server logs.

---

## 7. Rencana Kontinjensi & Strategi Rollback

1. **Rollback Aplikasi Web**:
   - Pada Firebase Console (App Hosting / Cloud Run), pilih versi deployment sebelumnya (previous healthy rollout) dan lakukan *traffic rollback* instan (100% traffic dialihkan ke versi sehat).
2. **Rollback Security Rules**:
   - Jika security rules menimbulkan kendala izin darurat, kembalikan commit `database.rules.json` ke versi stabil sebelumnya dan jalankan:
     ```bash
     npx firebase-tools deploy --only database
     ```
3. **Pemeriksaan Log Insiden**:
   - Pantau Google Cloud Logging untuk mendeteksi stack trace error server:
     ```bash
     gcloud logging read "resource.type=cloud_run_revision" --limit 50
     ```
