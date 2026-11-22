import ExcelJS from 'exceljs';
import { SchoolSettings } from '@/types/settings';
import { Student } from '@/types/student';
import { AttendanceRecord } from '@/types/attendance';
import { Grade, LearningObjective } from '@/types/grade';
import { JournalEntry } from '@/types/journal';
import { Note } from '@/types/note';
import { ClassId } from '@/types/auth';
import { escapeCsvCell, sanitizeHTML, sanitizeSpreadsheetCell } from '@/lib/utils/sanitize';

export interface ReportExportData {
  settings: SchoolSettings;
  classId: ClassId;
  academicYear: string;
  teacherName: string;
  students: Student[];
  presensi: AttendanceRecord[];
  grades: Grade[];
  learningObjectives: LearningObjective[];
  journals: JournalEntry[];
  notes: Note[];
}

const PRIMARY_COLOR = '1E1B4B'; // Indigo 950
const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: `FF${PRIMARY_COLOR}` }
};
const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Calibri',
  size: 11,
  bold: true,
  color: { argb: 'FFFFFFFF' }
};
const BORDER_STYLE: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
};

/**
 * 1. Menghasilkan Buku Administrasi Lengkap Excel (.xlsx) Multi-Sheet
 */
export async function generateMasterExcelWorkbook(data: ReportExportData): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SIMNI PRO Administrasi Sekolah';
  wb.created = new Date();

  // ----------------------------------------------------
  // Sheet 1: PROFIL & IDENTITAS
  // ----------------------------------------------------
  const s1 = wb.addWorksheet('Identitas & Profil');
  s1.columns = [{ width: 28 }, { width: 60 }];
  s1.addRow(['INFORMASI SATUAN PENDIDIKAN', '']);
  s1.mergeCells('A1:B1');
  s1.getCell('A1').font = { size: 14, bold: true, color: { argb: `FF${PRIMARY_COLOR}` } };

  const identityRows = [
    ['Nama Sekolah', sanitizeSpreadsheetCell(data.settings.nama_sekolah)],
    ['Yayasan', sanitizeSpreadsheetCell(data.settings.nama_yayasan)],
    ['Kelas / Rombel', `Kelas ${sanitizeSpreadsheetCell(data.classId)}`],
    ['Tahun Ajaran', sanitizeSpreadsheetCell(data.academicYear)],
    ['Wali Kelas / Guru Pengampu', sanitizeSpreadsheetCell(data.teacherName || data.settings.wali_kelas || '-')],
    ['NUPTK Guru', sanitizeSpreadsheetCell(data.settings.nuptk_wali_kelas || '-')],
    ['Kepala Sekolah', sanitizeSpreadsheetCell(data.settings.kepala_sekolah || '-')],
    ['NUKS Kepala Sekolah', sanitizeSpreadsheetCell(data.settings.nuks_kepala_sekolah || '-')],
    ['Tanggal Ekspor Dokumen', new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })],
    ['Total Siswa Terdaftar', `${data.students.length} Siswa`]
  ];
  identityRows.forEach(([k, v]) => {
    const row = s1.addRow([k, v]);
    row.getCell(1).font = { bold: true };
  });

  // ----------------------------------------------------
  // Sheet 2: DATA SISWA
  // ----------------------------------------------------
  const s2 = wb.addWorksheet('Data Siswa');
  s2.columns = [
    { key: 'no', width: 6 },
    { key: 'nisn', width: 20 },
    { key: 'nama', width: 36 },
    { key: 'panggilan', width: 18 },
    { key: 'kelas', width: 14 },
    { key: 'kelompok', width: 18 }
  ];

  s2.addRow(['BUKU INDUK SISWA - KELAS ' + data.classId, '', '', '', '', '']);
  s2.mergeCells('A1:F1');
  s2.getCell('A1').font = { size: 13, bold: true, color: { argb: `FF${PRIMARY_COLOR}` } };
  s2.addRow([`SDIT BINA MUDA CICALENGKA | T.A. ${data.academicYear}`, '', '', '', '', '']);
  s2.mergeCells('A2:F2');
  s2.addRow([]);

  const s2Header = s2.addRow(['No', 'NISN', 'Nama Lengkap Siswa', 'Panggilan', 'Kelas', 'Kelompok BTQ']);
  s2Header.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  data.students.forEach((st, idx) => {
    const row = s2.addRow([
      idx + 1,
      sanitizeSpreadsheetCell(st.NISN),
      sanitizeSpreadsheetCell(st['Nama Lengkap']),
      sanitizeSpreadsheetCell(st.Panggilan || '-'),
      sanitizeSpreadsheetCell(st.Kelas),
      sanitizeSpreadsheetCell(st.Kelompok || '-')
    ]);
    row.eachCell((c) => { c.border = BORDER_STYLE; });
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(2).alignment = { horizontal: 'center' };
    row.getCell(5).alignment = { horizontal: 'center' };
  });

  // ----------------------------------------------------
  // Sheet 3: REKAP PRESENSI
  // ----------------------------------------------------
  const s3 = wb.addWorksheet('Rekap Presensi');
  s3.columns = [
    { width: 6 },
    { width: 18 },
    { width: 36 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 16 }
  ];

  s3.addRow(['REKAPITULASI PRESENSI SISWA - KELAS ' + data.classId]);
  s3.mergeCells('A1:H1');
  s3.getCell('A1').font = { size: 13, bold: true, color: { argb: `FF${PRIMARY_COLOR}` } };
  s3.addRow([`SDIT BINA MUDA CICALENGKA | T.A. ${data.academicYear}`]);
  s3.mergeCells('A2:H2');
  s3.addRow([]);

  const s3Header = s3.addRow(['No', 'NISN', 'Nama Lengkap', 'Hadir (H)', 'Sakit (S)', 'Izin (I)', 'Alpa (A)', 'Persentase']);
  s3Header.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  data.students.forEach((st, idx) => {
    const stAtt = data.presensi.filter((p) => p.NISN === st.NISN);
    const h = stAtt.filter((p) => p.Status === 'Hadir').length;
    const s = stAtt.filter((p) => p.Status === 'Sakit').length;
    const i = stAtt.filter((p) => p.Status === 'Izin').length;
    const a = stAtt.filter((p) => p.Status === 'Alpa').length;
    const total = h + s + i + a;
    const pct = total > 0 ? `${Math.round((h / total) * 100)}%` : '100%';

    const row = s3.addRow([
      idx + 1,
      sanitizeSpreadsheetCell(st.NISN),
      sanitizeSpreadsheetCell(st['Nama Lengkap']),
      h,
      s,
      i,
      a,
      pct
    ]);
    row.eachCell((c) => { c.border = BORDER_STYLE; });
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(2).alignment = { horizontal: 'center' };
    row.getCell(4).alignment = { horizontal: 'center' };
    row.getCell(5).alignment = { horizontal: 'center' };
    row.getCell(6).alignment = { horizontal: 'center' };
    row.getCell(7).alignment = { horizontal: 'center' };
    row.getCell(8).alignment = { horizontal: 'center' };
  });

  // ----------------------------------------------------
  // Sheet 4: DAFTAR NILAI TP
  // ----------------------------------------------------
  const s4 = wb.addWorksheet('Daftar Nilai TP');
  s4.columns = [
    { width: 6 },
    { width: 18 },
    { width: 36 },
    { width: 22 },
    { width: 16 },
    { width: 14 }
  ];

  s4.addRow(['REKAPITULASI NILAI CAPAIAN TP - KELAS ' + data.classId]);
  s4.mergeCells('A1:F1');
  s4.getCell('A1').font = { size: 13, bold: true, color: { argb: `FF${PRIMARY_COLOR}` } };
  s4.addRow([`SDIT BINA MUDA CICALENGKA | T.A. ${data.academicYear}`]);
  s4.mergeCells('A2:F2');
  s4.addRow([]);

  const s4Header = s4.addRow(['No', 'NISN', 'Nama Siswa', 'Mata Pelajaran', 'Kode TP', 'Nilai (0-100)']);
  s4Header.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  if (data.grades.length > 0) {
    data.grades.forEach((g, idx) => {
      const row = s4.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(g.NISN),
        sanitizeSpreadsheetCell(g['Nama Lengkap']),
        sanitizeSpreadsheetCell(g.mapel),
        sanitizeSpreadsheetCell(g.learningObjectiveId),
        g.nilai
      ]);
      row.eachCell((c) => { c.border = BORDER_STYLE; });
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).alignment = { horizontal: 'center' };
      row.getCell(5).alignment = { horizontal: 'center' };
      row.getCell(6).alignment = { horizontal: 'center' };
    });
  } else {
    const row = s4.addRow(['-', '-', 'Belum ada data nilai tercatat', '-', '-', '-']);
    row.eachCell((c) => { c.border = BORDER_STYLE; });
  }

  // ----------------------------------------------------
  // Sheet 5: JURNAL PEMBELAJARAN
  // ----------------------------------------------------
  const s5 = wb.addWorksheet('Jurnal Pembelajaran');
  s5.columns = [
    { width: 6 },
    { width: 16 },
    { width: 10 },
    { width: 22 },
    { width: 45 },
    { width: 35 }
  ];

  s5.addRow(['AGENDA & JURNAL HARIAN GURU - KELAS ' + data.classId]);
  s5.mergeCells('A1:F1');
  s5.getCell('A1').font = { size: 13, bold: true, color: { argb: `FF${PRIMARY_COLOR}` } };
  s5.addRow([`SDIT BINA MUDA CICALENGKA | T.A. ${data.academicYear}`]);
  s5.mergeCells('A2:F2');
  s5.addRow([]);

  const s5Header = s5.addRow(['No', 'Tanggal', 'Jam Ke', 'Mata Pelajaran', 'Materi / Kegiatan Pembelajaran', 'Refleksi / Catatan']);
  s5Header.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  if (data.journals.length > 0) {
    data.journals.forEach((j, idx) => {
      const row = s5.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(j.Tanggal),
        sanitizeSpreadsheetCell(`Jam ke-${j.Jam_Ke}`),
        sanitizeSpreadsheetCell(j.Mapel),
        sanitizeSpreadsheetCell(j.Materi),
        sanitizeSpreadsheetCell(j.Keterangan || '-')
      ]);
      row.eachCell((c) => { c.border = BORDER_STYLE; });
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).alignment = { horizontal: 'center' };
      row.getCell(3).alignment = { horizontal: 'center' };
    });
  } else {
    const row = s5.addRow(['-', '-', '-', '-', 'Belum ada rekaman jurnal', '-']);
    row.eachCell((c) => { c.border = BORDER_STYLE; });
  }

  // ----------------------------------------------------
  // Sheet 6: CATATAN GURU
  // ----------------------------------------------------
  const s6 = wb.addWorksheet('Catatan Pendidik');
  s6.columns = [
    { width: 6 },
    { width: 16 },
    { width: 18 },
    { width: 32 },
    { width: 55 }
  ];

  s6.addRow(['CATATAN PEMBINAAN & PERILAKU SISWA - KELAS ' + data.classId]);
  s6.mergeCells('A1:E1');
  s6.getCell('A1').font = { size: 13, bold: true, color: { argb: `FF${PRIMARY_COLOR}` } };
  s6.addRow([`SDIT BINA MUDA CICALENGKA | T.A. ${data.academicYear}`]);
  s6.mergeCells('A2:E2');
  s6.addRow([]);

  const s6Header = s6.addRow(['No', 'Tanggal', 'NISN', 'Nama Siswa', 'Uraian Catatan & Pembinaan']);
  s6Header.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.font = HEADER_FONT;
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  if (data.notes.length > 0) {
    data.notes.forEach((n, idx) => {
      const row = s6.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(n.Tanggal),
        sanitizeSpreadsheetCell(n.NISN),
        sanitizeSpreadsheetCell(n['Nama Lengkap']),
        sanitizeSpreadsheetCell(n.Catatan)
      ]);
      row.eachCell((c) => { c.border = BORDER_STYLE; });
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).alignment = { horizontal: 'center' };
      row.getCell(3).alignment = { horizontal: 'center' };
    });
  } else {
    const row = s6.addRow(['-', '-', '-', '-', 'Belum ada catatan khusus']);
    row.eachCell((c) => { c.border = BORDER_STYLE; });
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/**
 * 2. Ekspor Berkas CSV Universal (Ringan & Kompatibel di Semua HP/Laptop)
 * Dilindungi dari CSV / Spreadsheet Formula Injection via escapeCsvCell
 */
export function generateUniversalCsv(
  type: 'students' | 'attendance' | 'grades' | 'journals',
  data: ReportExportData
): string {
  const rows: unknown[][] = [];

  if (type === 'students') {
    rows.push(['No', 'NISN', 'Nama Lengkap', 'Panggilan', 'Kelas', 'Kelompok BTQ']);
    data.students.forEach((s, idx) => {
      rows.push([
        idx + 1,
        s.NISN,
        s['Nama Lengkap'],
        s.Panggilan || '',
        s.Kelas,
        s.Kelompok || ''
      ]);
    });
  } else if (type === 'attendance') {
    rows.push(['No', 'Tanggal', 'NISN', 'Nama Lengkap', 'Status Kehadiran', 'Kelas']);
    data.presensi.forEach((p, idx) => {
      rows.push([
        idx + 1,
        p.Tanggal,
        p.NISN,
        p['Nama Lengkap'],
        p.Status,
        p.Kelas
      ]);
    });
  } else if (type === 'grades') {
    rows.push(['No', 'NISN', 'Nama Siswa', 'Mata Pelajaran', 'Kode TP', 'Nilai']);
    data.grades.forEach((g, idx) => {
      rows.push([
        idx + 1,
        g.NISN,
        g['Nama Lengkap'],
        g.mapel,
        g.learningObjectiveId,
        g.nilai
      ]);
    });
  } else if (type === 'journals') {
    rows.push(['No', 'Tanggal', 'Jam Ke', 'Mapel', 'Materi', 'Keterangan']);
    data.journals.forEach((j, idx) => {
      rows.push([
        idx + 1,
        j.Tanggal,
        j.Jam_Ke,
        j.Mapel,
        j.Materi,
        j.Keterangan || ''
      ]);
    });
  }

  // Tambahkan UTF-8 BOM agar aksen dan karakter Indonesia tidak rusak saat dibuka di Excel.
  // Setiap sel diproteksi dengan escapeCsvCell untuk mencegah formula injection dan escaping rusak.
  const csvContent = '\uFEFF' + rows.map((r) => r.map((c) => escapeCsvCell(c)).join(',')).join('\n');
  return csvContent;
}

/**
 * 3. Menghasilkan Laporan Web Cetak / Simpan PDF (.html)
 * Dilindungi dengan HTML escaping ketat dan Content Security Policy (CSP)
 */
export function generatePrintableHtmlReport(data: ReportExportData): string {
  const dateStr = sanitizeHTML(new Date().toLocaleDateString('id-ID', { dateStyle: 'full' }));

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https://res.cloudinary.com; script-src 'sha256-9mKoxL5I8VwxSgKXO7qQRS7VC7WheHdLXI9eWAspGjM=';">
  <title>Laporan Administrasi Kelas ${sanitizeHTML(data.classId)} - T.A. ${sanitizeHTML(data.academicYear)}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 24px;
      color: #1e293b;
      background: #f8fafc;
    }
    .container {
      max-width: 900px;
      margin: 0 auto;
      background: #fff;
      padding: 36px;
      border-radius: 16px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.06);
    }
    .header-kop {
      border-bottom: 3px double #0f172a;
      padding-bottom: 16px;
      margin-bottom: 24px;
      text-align: center;
    }
    .header-kop h2 {
      margin: 0;
      font-size: 14px;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .header-kop h1 {
      margin: 4px 0;
      font-size: 20px;
      color: #1e1b4b;
      font-weight: 800;
    }
    .header-kop p {
      margin: 2px 0;
      font-size: 11px;
      color: #64748b;
    }
    .badge {
      display: inline-block;
      padding: 4px 12px;
      background: #e0e7ff;
      color: #3730a3;
      border-radius: 999px;
      font-weight: 700;
      font-size: 12px;
      margin-top: 8px;
    }
    .section-title {
      font-size: 14px;
      font-weight: 700;
      color: #1e1b4b;
      border-left: 4px solid #4f46e5;
      padding-left: 10px;
      margin: 24px 0 12px 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
      margin-bottom: 20px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 8px 10px;
    }
    th {
      background: #1e1b4b;
      color: #fff;
      font-weight: 600;
      text-align: left;
    }
    tr:nth-child(even) {
      background: #f8fafc;
    }
    .sign-table {
      width: 100%;
      border: none;
      margin-top: 40px;
    }
    .sign-table td {
      border: none;
      width: 50%;
      text-align: center;
      padding: 10px;
    }
    .btn-print {
      position: fixed;
      bottom: 24px;
      right: 24px;
      padding: 12px 24px;
      background: #4f46e5;
      color: #fff;
      border: none;
      border-radius: 999px;
      font-weight: 700;
      font-size: 13px;
      box-shadow: 0 10px 25px rgba(79, 70, 229, 0.4);
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    @media print {
      body {
        background: #fff;
        padding: 0;
      }
      .container {
        box-shadow: none;
        padding: 0;
        max-width: 100%;
      }
      .btn-print {
        display: none;
      }
    }
  </style>
</head>
<body>
  <button id="btnPrint" class="btn-print">
    🖨️ Cetak / Simpan ke PDF
  </button>

  <div class="container">
    <div class="header-kop">
      <h2>${sanitizeHTML(data.settings.nama_yayasan)}</h2>
      <h1>${sanitizeHTML(data.settings.nama_sekolah)}</h1>
      <p>Kecamatan ${sanitizeHTML(data.settings.kota)} &bull; Terakreditasi ${sanitizeHTML(data.settings.status_akreditasi)} &bull; Izin: ${sanitizeHTML(data.settings.nomor_izin)}</p>
      <div class="badge">BUKU ADMINISTRASI KELAS ${sanitizeHTML(data.classId)} &bull; T.A. ${sanitizeHTML(data.academicYear)}</div>
    </div>

    <div class="section-title">1. DAFTAR SISWA ROMBEL (${data.students.length} Siswa)</div>
    <table>
      <thead>
        <tr>
          <th style="width: 30px; text-align: center;">No</th>
          <th style="width: 110px;">NISN</th>
          <th>Nama Lengkap Siswa</th>
          <th style="width: 90px; text-align: center;">Panggilan</th>
          <th style="width: 70px; text-align: center;">Kelas</th>
          <th style="width: 100px;">Kelompok BTQ</th>
        </tr>
      </thead>
      <tbody>
        ${data.students.map((s, idx) => `
          <tr>
            <td style="text-align: center;">${idx + 1}</td>
            <td style="font-family: monospace;">${sanitizeHTML(s.NISN)}</td>
            <td><strong>${sanitizeHTML(s['Nama Lengkap'])}</strong></td>
            <td style="text-align: center;">${sanitizeHTML(s.Panggilan || '-')}</td>
            <td style="text-align: center;">${sanitizeHTML(s.Kelas)}</td>
            <td>${sanitizeHTML(s.Kelompok || '-')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="section-title">2. REKAPITULASI PRESENSI KEHADIRAN</div>
    <table>
      <thead>
        <tr>
          <th style="width: 30px; text-align: center;">No</th>
          <th>Nama Siswa</th>
          <th style="width: 60px; text-align: center;">Hadir</th>
          <th style="width: 60px; text-align: center;">Sakit</th>
          <th style="width: 60px; text-align: center;">Izin</th>
          <th style="width: 60px; text-align: center;">Alpa</th>
          <th style="width: 70px; text-align: center;">% Hadir</th>
        </tr>
      </thead>
      <tbody>
        ${data.students.map((s, idx) => {
          const stAtt = data.presensi.filter((p) => p.NISN === s.NISN);
          const h = stAtt.filter((p) => p.Status === 'Hadir').length;
          const sc = stAtt.filter((p) => p.Status === 'Sakit').length;
          const i = stAtt.filter((p) => p.Status === 'Izin').length;
          const a = stAtt.filter((p) => p.Status === 'Alpa').length;
          const tot = h + sc + i + a;
          const pct = tot > 0 ? Math.round((h / tot) * 100) : 100;
          return `
            <tr>
              <td style="text-align: center;">${idx + 1}</td>
              <td>${sanitizeHTML(s['Nama Lengkap'])}</td>
              <td style="text-align: center;">${h}</td>
              <td style="text-align: center;">${sc}</td>
              <td style="text-align: center;">${i}</td>
              <td style="text-align: center;">${a}</td>
              <td style="text-align: center; font-weight: bold;">${pct}%</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    <table class="sign-table">
      <tr>
        <td>
          <p>Mengetahui,</p>
          <p>Kepala Sekolah</p>
          <div style="height: 60px;"></div>
          <p><strong><u>${sanitizeHTML(data.settings.kepala_sekolah || '(....................................)')}</u></strong></p>
          <p style="font-size: 10px; color: #64748b;">NUKS: ${sanitizeHTML(data.settings.nuks_kepala_sekolah || '-')}</p>
        </td>
        <td>
          <p>${sanitizeHTML(data.settings.kota)}, ${dateStr}</p>
          <p>Wali Kelas / Guru Pengampu</p>
          <div style="height: 60px;"></div>
          <p><strong><u>${sanitizeHTML(data.teacherName || data.settings.wali_kelas || '(....................................)')}</u></strong></p>
          <p style="font-size: 10px; color: #64748b;">NUPTK: ${sanitizeHTML(data.settings.nuptk_wali_kelas || '-')}</p>
        </td>
      </tr>
    </table>
  </div>
  <script>window.addEventListener('DOMContentLoaded', function() { var btn = document.getElementById('btnPrint'); if (btn) { btn.addEventListener('click', function() { window.print(); }); } });</script>
</body>
</html>`;
}
