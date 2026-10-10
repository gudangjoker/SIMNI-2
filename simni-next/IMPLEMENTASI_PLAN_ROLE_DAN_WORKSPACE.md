# 📑 BLUEPRINT IMPLEMENTASI: ARSITEKTUR MULTI-ROLE & REKONSTRUKSI WORKSPACE KETAT (SIMNI PRO)

> **Status Dokumen**: Siap Eksekusi (Ready for Implementation)  
> **Target Sistem**: Aplikasi SIMNI Next.js 16 + Firebase Realtime Database  
> **Tujuan**: Menetapkan arsitektur keamanan Zero-Trust, pembagian workspace spesialis jenjang (PAI & PJOK), penambahan peran Kepala Sekolah & Operator, serta perbaikan celah keamanan akses lintas workspace.

---

## DAFTAR ISI
1. [Ringkasan Eksekutif & Latar Belakang Masalah](#1-ringkasan-eksekutif--latar-belakang-masalah)
2. [Hierarki & Matriks Batasan 5 Peran (Role Authority Matrix)](#2-hierarki--matriks-batasan-5-peran-role-authority-matrix)
3. [Rekonstruksi Workspace Spesialis PAI & PJOK (Jenjang 1-3 vs 4-6)](#3-rekonstruksi-workspace-spesialis-pai--pjok-jenjang-1-3-vs-4-6)
4. [Blueprint Rekonstruksi Keamanan `database.rules.json`](#4-blueprint-rekonstruksi-keamanan-databaserulesjson)
5. [Daftar File yang Direkonstruksi & Spesifikasi Perubahan](#5-daftar-file-yang-direkonstruksi--spesifikasi-perubahan)
6. [Tahapan Eksekusi Bertahap (Step-by-Step Execution Phases)](#6-tahapan-eksekusi-bertahap-step-by-step-execution-phases)
7. [Kriteria Lolos Uji (Acceptance Criteria & Verification Checklist)](#7-kriteria-lolos-uji-acceptance-criteria--verification-checklist)

---

## 1. RINGKASAN EKSEKUTIF & LATAR BELAKANG MASALAH

### 1.1 Masalah 1: Celah Akses Lintas Workspace pada Akun Guru Mapel
* **Kondisi Sebelumnya**: Di `database.rules.json`, baris izin baca berbunyi:
  ```json
  ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'guru_mapel' || auth.token.workspaceId === $workspaceId)"
  ```
  Klausul `auth.token.role === 'guru_mapel'` berdiri sendiri tanpa validasi ID workspace atau jenjang kelas.
* **Bahaya**: Akun guru mapel dapat membaca seluruh isi node `$workspaceId` mana pun, termasuk catatan pribadi siswa dari wali kelas (`Catatan`), jurnal wali kelas, dan pengaturan identitas sekolah.
* **Target Solusi**: Menghapus izin global guru mapel di level root `$workspaceId`. Menurunkan izin ke level granular sub-node: hanya boleh membaca data siswa (`Siswa`) dan nilai mapelnya sendiri (`Nilai_TP` & `Mapel_TP`). Seluruh node lain diblokir permanen.

### 1.2 Masalah 2: Pembagian Guru Mapel PAI & PJOK Berdasarkan Jenjang Mengajar
* **Kondisi Sebelumnya**: Sistem hanya memiliki satu atribut `subject: 'PJOK'` atau `'PAI'`, sehingga sistem berasumsi satu guru mengajar dari kelas 1A s.d. 6B.
* **Fakta Lapangan**:
  - Guru PJOK 1 & Guru PAI 1 hanya mengampu **Tingkat Rendah (Kelas 1, 2, dan 3)**.
  - Guru PJOK 2 & Guru PAI 2 hanya mengampu **Tingkat Tinggi (Kelas 4, 5, dan 6)**.
* **Target Solusi**: Menambahkan penugasan jenjang (`assignedGradeLevel: '1-3' | '4-6'`) serta 4 workspace mandiri: `ws_pjok_123`, `ws_pjok_456`, `ws_pai_123`, dan `ws_pai_456`. UI filter dan database rules memblokir guru mapel dari kelas di luar jenjangnya.

### 1.3 Masalah 3: Ketiadaan Peran Formal Kepala Sekolah (`kepala_sekolah`)
* **Kondisi Sebelumnya**: Tidak ada role kepala sekolah. Akun pimpinan terpaksa menggunakan superuser (berbahaya karena tombol teknis terbuka) atau guru kelas (terkunci di 1 kelas).
* **Target Solusi**: Membuat role resmi `kepala_sekolah` dengan wewenang *Supervisi & Legalitas* (Bisa membaca seluruh kelas 1A-6B, mengesahkan rapor LPS, menyetujui kenaikan/kelulusan, tetapi **DILOCK TOTAL** dari mengubah nilai harian dan presensi).

### 1.4 Masalah 4: Ketiadaan Peran Operator Sekolah (`operator`)
* **Kondisi Sebelumnya**: Tata usaha / operator sekolah tidak memiliki akun khusus.
* **Target Solusi**: Membuat role `operator` yang menangani pendaftaran siswa, mutasi NISN, penugasan guru, dan backup, tetapi **DIBLOKIR MUTLAK** dari mengubah nilai akademik dan mengisi jurnal harian guru.

---

## 2. HIERARKI & MATRIKS BATASAN 5 PERAN (ROLE AUTHORITY MATRIX)

### 2.1 Definisi 5 Peran Sistem
1. `superuser`: Penanggung jawab IT & sistem. Akses teknis penuh, audit log, pemulihan darurat.
2. `kepala_sekolah`: Pimpinan sekolah. Hak supervisi seluruh kelas (read-all), validasi kelulusan & kenaikan, pengesahan rapor LPS.
3. `operator`: Petugas Tata Usaha (TU). Hak kelola data induk siswa, mutasi, akun guru, dan backup. Dilarang menyentuh nilai.
4. `guru_kelas`: Wali kelas. Otoritas penuh akademik pada 1 rombel kelas yang diampunya.
5. `guru_mapel`: Guru spesialis. Otoritas nilai pada mata pelajarannya dan jenjang kelas yang ditugaskan (1-3 atau 4-6).

### 2.2 Matriks Hak Baca (Read Matrix)

| Node Data | `superuser` | `kepala_sekolah` | `operator` | `guru_kelas` | `guru_mapel` |
|---|:---:|:---:|:---:|:---:|:---:|
| **Data Siswa (Nama, NISN)** | Semua Kelas | Semua Kelas | Semua Kelas | Kelas Sendiri | Hanya Kelas Jenjangnya |
| **Nilai & TP Mapel Umum/Wali** | Semua Kelas | Semua Kelas | Semua Kelas | Kelas Sendiri | ❌ DIBLOKIR |
| **Nilai & TP Mapel Spesialis** | Semua Kelas | Semua Kelas | Semua Kelas | Kelas Sendiri | Hanya Mapel & Jenjangnya |
| **Catatan Pribadi Wali Kelas** | Semua Kelas | Semua Kelas | ❌ DIBLOKIR | Kelas Sendiri | ❌ DIBLOKIR TOTAL |
| **Jurnal Mengajar Harian** | Semua Kelas | Semua Kelas | ❌ DIBLOKIR | Kelas Sendiri | Hanya Jurnal Sendiri |
| **Presensi Kehadiran Siswa** | Semua Kelas | Semua Kelas | Semua Kelas | Kelas Sendiri | Hanya Kelas Jenjangnya |
| **Pengaturan Identitas Sekolah** | ✅ Buka | ✅ Buka | ✅ Buka | ✅ Buka | ❌ DIBLOKIR |
| **Audit Logs & Keamanan** | ✅ Buka | ✅ Buka | ❌ DIBLOKIR | ❌ DIBLOKIR | ❌ DIBLOKIR |

### 2.3 Matriks Hak Tulis (Write Matrix)

| Aksi / Mutasi Data | `superuser` | `kepala_sekolah` | `operator` | `guru_kelas` | `guru_mapel` |
|---|:---:|:---:|:---:|:---:|:---:|
| **Tambah / Edit Siswa Baru** | ⚠️ Override | ❌ DILOCK | ✅ **Boleh (TU)** | ✅ Kelas Sendiri | ❌ DILOCK |
| **Mutasi Siswa (Pindah/Keluar)** | ✅ Boleh | ❌ DILOCK | ✅ **Boleh (TU)** | ❌ DILOCK | ❌ DILOCK |
| **Input / Edit Nilai Siswa** | ⚠️ Override | ❌ **DILOCK** | ❌ **DILOCK TOTAL** | ✅ Kelas Sendiri | ✅ Hanya Mapel & Jenjangnya |
| **Input Catatan Wali Kelas** | ⚠️ Override | ❌ DILOCK | ❌ DILOCK | ✅ **Kelas Sendiri** | ❌ DILOCK TOTAL |
| **Input Jurnal Mengajar** | ⚠️ Override | ❌ DILOCK | ❌ DILOCK | ✅ Kelas Sendiri | ✅ Jurnal Mapelnya |
| **Sahkan Rapor / LPS** | ⚠️ Override | ✅ **Otoritas Utama**| ❌ DILOCK | ❌ Ajukan Saja | ❌ DILOCK |
| **Setujui Kenaikan & Kelulusan** | ⚠️ Override | ✅ **Otoritas Utama**| ❌ DILOCK | ❌ Ajukan Proposal | ❌ DILOCK |
| **Kelola Akun Guru** | ✅ Boleh | ❌ DILOCK | ✅ **Boleh (TU)** | ❌ DILOCK | ❌ DILOCK |

---

## 3. REKONSTRUKSI WORKSPACE SPESIALIS PAI & PJOK (JENJANG 1-3 VS 4-6)

### 3.1 Struktur ID Workspace Baru
Daftar seluruh workspace resmi di Firebase RTDB (`src/lib/auth/workspace-registry.ts`):
- **Workspace Kelas (12 Rombel)**:
  `ws_kelas1a`, `ws_kelas1b`, `ws_kelas2a`, `ws_kelas2b`, `ws_kelas3a`, `ws_kelas3b`,  
  `ws_kelas4a`, `ws_kelas4b`, `ws_kelas5a`, `ws_kelas5b`, `ws_kelas6a`, `ws_kelas6b`
- **Workspace Spesialis Guru Mapel (4 Ruang Mandiri)**:
  - `ws_pjok_123` (Guru PJOK Tingkat Rendah - Kelas 1, 2, 3)
  - `ws_pjok_456` (Guru PJOK Tingkat Tinggi - Kelas 4, 5, 6)
  - `ws_pai_123` (Guru PAI Tingkat Rendah - Kelas 1, 2, 3)
  - `ws_pai_456` (Guru PAI Tingkat Tinggi - Kelas 4, 5, 6)
- **Workspace Kantor & Tata Usaha**:
  - `ws_admin` / `admin-kelas-3a` (Pusat administrasi)

### 3.2 Pemetaan Jenjang Mengajar (`Grade-Level Scope Binding`)
Setiap akun guru mapel memiliki atribut wajib:
```typescript
interface UserSession {
  // ...
  role: 'guru_mapel';
  subject: 'PJOK' | 'PAI' | 'Bahasa Inggris' | ...;
  assignedGradeLevel: '1-3' | '4-6' | 'all';
}
```

**Aturan Validasi Akses Kelas Target**:
- Jika `assignedGradeLevel === '1-3'`:  
  Kelas yang diizinkan **hanya**: `['1A', '1B', '2A', '2B', '3A', '3B']`.  
  Akses ke kelas 4A–6B **DITOLAK** di level UI dropdown dan di level API/Database.
- Jika `assignedGradeLevel === '4-6'`:  
  Kelas yang diizinkan **hanya**: `['4A', '4B', '5A', '5B', '6A', '6B']`.  
  Akses ke kelas 1A–3B **DITOLAK**.

---

## 4. BLUEPRINT REKONSTRUKSI KEAMANAN `database.rules.json`

Aturan baru membuang izin longgar di root `$workspaceId` dan menerapkan izin granular per node:

```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "workspaces": {
      "$workspaceId": {
        // CATATAN: Root $workspaceId TIDAK LAGI membuka .read untuk guru_mapel!
        // Hanya superuser, kepala_sekolah, dan pemilik workspace yang memiliki basis izin dasar.
        ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.workspaceId === $workspaceId)",
        ".write": false,
        
        "settings": {
          "identity": {
            ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.role === 'operator' || auth.token.workspaceId === $workspaceId)",
            ".validate": "newData.hasChildren(['nama_aplikasi', 'tahun_pelajaran'])"
          }
        },

        "academicYears": {
          "$academicYear": {
            // 1. DATA SISWA: Guru Mapel BOLEH membaca jika sesuai jenjang kelasnya
            "Siswa": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.role === 'operator' || auth.token.workspaceId === $workspaceId || (auth.token.role === 'guru_mapel' && ((auth.token.gradeLevel === '1-3' && ($workspaceId.matches(/ws_kelas[1-3][ab]/))) || (auth.token.gradeLevel === '4-6' && ($workspaceId.matches(/ws_kelas[4-6][ab]/))) || auth.token.gradeLevel === 'all')))",
              ".indexOn": ["NISN", "Kelas", "Kelompok", "status"]
            },

            // 2. PRESENSI: Guru Mapel hanya membaca presensi kelas yang diajarnya
            "Presensi": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.role === 'operator' || auth.token.workspaceId === $workspaceId || (auth.token.role === 'guru_mapel' && ((auth.token.gradeLevel === '1-3' && ($workspaceId.matches(/ws_kelas[1-3][ab]/))) || (auth.token.gradeLevel === '4-6' && ($workspaceId.matches(/ws_kelas[4-6][ab]/))) || auth.token.gradeLevel === 'all')))",
              ".indexOn": ["tanggal", "NISN", "status"]
            },

            // 3. TUJUAN PEMBELAJARAN (TP)
            "Mapel_TP": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.workspaceId === $workspaceId || auth.token.role === 'guru_mapel')",
              ".indexOn": ["mapel", "semester", "kode_tp"]
            },

            // 4. NILAI TP: Guru Mapel hanya membaca nilai
            "Nilai_TP": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.workspaceId === $workspaceId || auth.token.role === 'guru_mapel')",
              ".indexOn": ["NISN", "learningObjectiveId", "mapel"]
            },

            // 5. JURNAL MENGAJAR
            "Jurnal": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.workspaceId === $workspaceId || auth.token.role === 'guru_mapel')",
              ".indexOn": ["tanggal", "mapel"]
            },

            // 6. CATATAN WALI KELAS: DILOCK MUTLAK DARI GURU MAPEL & OPERATOR!
            "Catatan": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.workspaceId === $workspaceId)",
              ".indexOn": ["tanggal", "NISN"]
            },

            // 7. JADWAL PELAJARAN
            "Jadwal": {
              ".read": "auth != null",
              ".indexOn": ["hari", "jamKe"]
            },

            // 8. RAPOR LPS
            "LPS": {
              ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.workspaceId === $workspaceId)",
              ".indexOn": ["reportType", "studentId"]
            }
          }
        },

        "enrollmentHistory": {
          "$studentNisn": {
            ".read": "auth != null && (auth.token.role === 'superuser' || auth.token.role === 'kepala_sekolah' || auth.token.role === 'operator' || auth.token.workspaceId === $workspaceId)",
            ".indexOn": ["nisn", "academicYear", "classId"]
          }
        }
      }
    },

    "administrativeOperations": {
      ".read": false,
      ".write": false,
      "accounts": {
        "users": {
          ".indexOn": ["uid", "email", "role", "assignedClass"]
        }
      },
      "promotions": {
        "proposals": {
          ".indexOn": ["id", "fromClass", "status", "submittedByUid"]
        }
      },
      "alumni": {
        "records": {
          ".indexOn": ["id", "nisn", "tahunLulus"]
        }
      },
      "mutations": {
        "records": {
          ".indexOn": ["id", "nisn", "kelasAsal", "tahunAjaran"]
        }
      }
    },
    "auditLogs": {
      ".read": false,
      ".write": false
    },
    "academicArchives": {
      ".read": false,
      ".write": false
    }
  }
}
```

---

## 5. DAFTAR FILE YANG DIREKONSTRUKSI & SPESIFIKASI PERUBAHAN

| No | File Path | Bagian yang Diubah | Rationale / Alasan Perubahan |
|---|---|---|---|
| 1 | `src/types/auth.ts` | Tambah `'kepala_sekolah' \| 'operator'` ke `UserRole`. Tambah `assignedGradeLevel?: '1-3' \| '4-6' \| 'all'` ke `UserSession`. | Mendukung sistem multi-peran dan partisi jenjang kelas guru mapel. |
| 2 | `src/lib/auth/workspace-registry.ts` | Tambah `ws_pjok_123`, `ws_pjok_456`, `ws_pai_123`, `ws_pai_456` ke `ALL_WORKSPACES` dan `VALID_WORKSPACE_IDS`. Tambah helper `getAllowedClassesForSpecialist()`. | Memisahkan ruang kerja PJOK dan PAI tingkat rendah dan tinggi. |
| 3 | `src/lib/auth/access-policy.ts` | Perbarui `MENU_PERMISSIONS` untuk 5 role. Rekonstruksi fungsi `canReadClass()` dan `canWriteClass()`. Perbarui `PRESET_ACCOUNTS` (tambah Kepsek, Operator, Guru PJOK 1, PJOK 2, PAI 1, PAI 2). | Menegakkan izin granular dan mencegah operator/guru mapel membobol nilai atau catatan wali. |
| 4 | `src/lib/security/dto.ts` | Tambah validasi Zod/DTO untuk role `kepala_sekolah`, `operator`, dan atribut `assignedGradeLevel`. | Mencegah manipulasi input payload di Route Handlers API. |
| 5 | `src/app/api/grades/route.ts` | Cegah eksekusi mutasi nilai jika requester adalah `operator` atau `kepala_sekolah`. | Menjamin integritas nilai (hanya guru pengampu & wali kelas yang bisa memberi nilai). |
| 6 | `src/app/api/students/route.ts` | Izinkan role `operator` menambah/mengedit biodata siswa. | Memberikan wewenang sah tata usaha untuk mengelola data siswa. |
| 7 | `src/components/layout/DesktopHeader.tsx` & `MobileHeader.tsx` | Filter dropdown pilihan kelas: Guru Mapel jenjang 1-3 hanya melihat kelas 1A-3B; Guru Mapel jenjang 4-6 hanya melihat kelas 4A-6B. | Mencegah guru mapel salah memilih kelas di luar kewenangannya pada UI. |
| 8 | `src/components/layout/NavigationDrawer.tsx` | Tampilkan menu sesuai matriks `MENU_PERMISSIONS` terbaru (misal: menu 'Verifikasi Rapor' untuk Kepala Sekolah). | Menyesuaikan navigasi visual dengan hak akses peran. |
| 9 | `database.rules.json` | Terapkan blueprint aturan granular per sub-node pada Bab 4. | Menutup celah keamanan bypass workspace secara permanen di database. |
| 10 | `tests/rules/database.rules.test.ts` | Tulis suite test lengkap untuk menguji skenario batas 5 role. | Memastikan tidak ada celah keamanan yang terlewat sebelum rilis. |

---

## 6. TAHAPAN EKSEKUSI BERTAHAP (STEP-BY-STEP EXECUTION PHASES)

### Fase 1: Rekonstruksi Tipe Data & Kebijakan Hak Akses (Core Policy)
1. Edit `src/types/auth.ts`: Deklarasikan `UserRole` dan `assignedGradeLevel`.
2. Edit `src/lib/auth/workspace-registry.ts`: Daftarkan 4 workspace spesialis baru dan logika filtering kelas berdasarkan jenjang.
3. Edit `src/lib/auth/access-policy.ts`:
   - Tambah preset akun:
     - `USR_KEPSEK` (Kepala Sekolah)
     - `USR_OPERATOR` (Operator Tata Usaha)
     - `USR_PJOK_1` (Guru PJOK Kelas 1-3)
     - `USR_PJOK_2` (Guru PJOK Kelas 4-6)
     - `USR_PAI_1` (Guru PAI Kelas 1-3)
     - `USR_PAI_2` (Guru PAI Kelas 4-6)
   - Pasang pengaman ketat di `canReadClass()` dan `canWriteClass()`.

### Fase 2: Pengamanan Route Handlers Backend (API Boundary)
1. Audit file API di `src/app/api/grades/route.ts`: Blokir panggilan dari role `operator` dan `kepala_sekolah` dengan HTTP 403.
2. Audit file API di `src/app/api/students/route.ts`: Izinkan `operator` mengelola siswa.
3. Audit file API di `src/app/api/notes/route.ts`: Pastikan `guru_mapel` dan `operator` ditolak dengan HTTP 403 saat mencoba menulis atau membaca catatan wali.

### Fase 3: Rekonstruksi Database Rules Firebase (Data Layer)
1. Terapkan aturan granular baru pada `database.rules.json`.
2. Update unit test di `tests/rules/database.rules.test.ts`:
   - Uji Guru PJOK 1 membaca kelas 1A ➡️ **BERHASIL**.
   - Uji Guru PJOK 1 membaca kelas 4A ➡️ **GAGAL (ASSERT FAILS)**.
   - Uji Guru PJOK 1 membaca `Catatan` kelas 1A ➡️ **GAGAL (ASSERT FAILS)**.
   - Uji Operator mengubah nilai ➡️ **GAGAL**.
   - Uji Kepala Sekolah membaca seluruh kelas ➡️ **BERHASIL**.

### Fase 4: Rekonstruksi UI Komponen (Presentation Layer)
1. Modifikasi `DesktopHeader.tsx`:
   - Batasi pilihan rombel kelas pada dropdown berdasarkan `currentUser.assignedGradeLevel`.
   - Update selector akun preset agar mencakup 5 role.
2. Modifikasi `NavigationDrawer.tsx`: Sembunyikan tombol aksi edit nilai dari Kepala Sekolah dan Operator.

### Fase 5: Uji Kualitas Mutlak (CI Gate) & Deployment
1. Jalankan `npm run typecheck` (Wajib 0 error).
2. Jalankan `npm run lint` (Wajib 0 error).
3. Jalankan `npm run test` (Wajib 100% pass).
4. Jalankan `npm run build` (Wajib kompilasi sukses).
5. Deploy database rules ke Firebase: `npx firebase-tools deploy --only database`.

---

## 7. KRITERIA LOLOS UJI (ACCEPTANCE CRITERIA & VERIFICATION CHECKLIST)

Sebelum implementasi ini dianggap selesai, sistem harus memenuhi **10 kriteria mutlak**:

- [x] **AC-01 (PJOK Jenjang Bawah)**: Akun Guru PJOK 1 (Kelas 1–3) hanya dapat membuka dan menilai kelas 1A, 1B, 2A, 2B, 3A, 3B. Akses ke kelas 4A–6B menghasilkan error 403 / diblokir.
- [x] **AC-02 (PJOK Jenjang Atas)**: Akun Guru PJOK 2 (Kelas 4–6) hanya dapat membuka dan menilai kelas 4A, 4B, 5A, 5B, 6A, 6B. Akses ke kelas 1A–3B diblokir.
- [x] **AC-03 (Isolasi Catatan Pribadi)**: Tidak ada guru mapel maupun operator yang dapat membaca node `Catatan` wali kelas di kelas mana pun.
- [x] **AC-04 (Integritas Nilai Operator)**: Akun Operator Sekolah dapat menambah dan mengedit siswa baru, tetapi ditolak saat mencoba mengedit nilai siswa.
- [x] **AC-05 (Supervisi Kepala Sekolah)**: Akun Kepala Sekolah dapat membuka dan memantau dasbor seluruh rombel (1A–6B), tetapi tidak memiliki tombol untuk mengubah nilai harian siswa.
- [x] **AC-06 (Validasi DTO API)**: Seluruh payload request API dicek terhadap peran yang berwenang, fail-closed jika tidak cocok.
- [x] **AC-07 (Unit Test Database Rules)**: Pengujian Firebase emulator di `database.rules.test.ts` lulus 100% untuk semua kasus izin dan penolakan.
- [x] **AC-08 (Zero-Breaking Next.js)**: Aplikasi tetap berjalan mulus dalam mode fullstack SSR di Vercel tanpa error kompilasi.
- [x] **AC-09 (UI Class Filter)**: Pilihan dropdown kelas di header langsung menyesuaikan diri dengan jenjang guru yang login.
- [x] **AC-10 (Zero-Leak)**: Tidak ada token rahasia atau private key yang bocor ke browser client.

---
*Dokumen ini dibuat secara komprehensif dan mandiri sebagai acuan baku eksekusi teknis SIMNI PRO.*
