import { describe, it, expect } from 'vitest';
import {
  escapeCsvCell,
  sanitizeHTML,
  sanitizeFilename,
  sanitizeSpreadsheetCell
} from '@/lib/utils/sanitize';
import {
  generatePrintableHtmlReport,
  generateUniversalCsv,
  ReportExportData
} from '@/lib/export/annual-report-exporter';

describe('Safe Export, CSV Injection Defense & HTML Sanitization (tests/export/export-sanitize.test.ts)', () => {
  describe('escapeCsvCell', () => {
    it('1. Triggers formula (=, +, -, @, \\t, \\r) wajib diprefiks petik tunggal dan petik ganda digandakan', () => {
      expect(escapeCsvCell('=HYPERLINK("http://evil.com","Klik")')).toBe(
        `"'=HYPERLINK(""http://evil.com"",""Klik"")"`
      );
      expect(escapeCsvCell('+cmd|\' /C calc\'!A0')).toBe(`"'+cmd|' /C calc'!A0"`);
      expect(escapeCsvCell('@SUM(1+1)')).toBe(`"'@SUM(1+1)"`);
      expect(escapeCsvCell('-2+3*4')).toBe(`"'-2+3*4"`);
      expect(escapeCsvCell('\tMALICIOUS_TAB')).toBe(`"'\tMALICIOUS_TAB"`);
    });

    it('2. Angka murni (nilai rapor, baris, bilangan negatif murni) TIDAK diprefiks petik tunggal', () => {
      expect(escapeCsvCell(95)).toBe('"95"');
      expect(escapeCsvCell('100')).toBe('"100"');
      expect(escapeCsvCell(0)).toBe('"0"');
      expect(escapeCsvCell('-5')).toBe('"-5"');
      expect(escapeCsvCell('87.5')).toBe('"87.5"');
    });

    it('3. Null, undefined, atau string kosong dibungkus dalam tanda petik kosong', () => {
      expect(escapeCsvCell(null)).toBe('""');
      expect(escapeCsvCell(undefined)).toBe('""');
      expect(escapeCsvCell('')).toBe('""');
    });

    it('3b. Payload formula dengan leading whitespace atau newline tetap diprefiks petik tunggal', () => {
      expect(escapeCsvCell(' =SUM(1,2)')).toBe('"\' =SUM(1,2)"');
      expect(escapeCsvCell('\n=CMD()')).toBe('"\'\n=CMD()"');
      expect(escapeCsvCell('  +cmd|\' /C calc\'!A0')).toBe('"\'  +cmd|\' /C calc\'!A0"');
    });
  });

  describe('sanitizeSpreadsheetCell', () => {
    it('menetralkan formula injection (termasuk leading whitespace) untuk sel ExcelJS tanpa merusak angka atau teks aman', () => {
      expect(sanitizeSpreadsheetCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
      expect(sanitizeSpreadsheetCell(' =SUM(1,2)')).toBe("' =SUM(1,2)");
      expect(sanitizeSpreadsheetCell('\n=CMD()')).toBe("'\n=CMD()");
      expect(sanitizeSpreadsheetCell('+62812345678')).toBe("'+62812345678");
      expect(sanitizeSpreadsheetCell('@BTQ_GROUP')).toBe("'@BTQ_GROUP");
      expect(sanitizeSpreadsheetCell(95)).toBe(95);
      expect(sanitizeSpreadsheetCell('-5')).toBe('-5');
      expect(sanitizeSpreadsheetCell('-')).toBe('-');
      expect(sanitizeSpreadsheetCell('Ahmad Fatih')).toBe('Ahmad Fatih');
    });
  });

  describe('sanitizeHTML', () => {
    it('4. Karakter kontrol XSS (&, <, >, ", \') harus di-escape tetapi garis miring (/) tetap dipertahankan', () => {
      const payload = `<script>alert("XSS")</script> & 'single' /slash/`;
      const sanitized = sanitizeHTML(payload);
      expect(sanitized).toBe(
        `&lt;script&gt;alert(&quot;XSS&quot;)&lt;/script&gt; &amp; &#x27;single&#x27; /slash/`
      );
      expect(sanitized.includes('<script>')).toBe(false);
      expect(sanitized.includes('/slash/')).toBe(true);
    });
  });

  describe('sanitizeFilename', () => {
    it('5. Karakter berbahaya path traversal dan separator header harus dibersihkan', () => {
      const raw = 'Laporan/Nilai\\Kelas:3A*?|"<> .xlsx';
      const clean = sanitizeFilename(raw);
      expect(clean).toBe('Laporan_Nilai_Kelas_3A_.xlsx');
    });

    it('6. Panjang nama berkas dibatasi maksimal 100 karakter', () => {
      const longName = 'A'.repeat(150) + '.xlsx';
      expect(sanitizeFilename(longName).length).toBe(100);
    });
  });

  describe('generatePrintableHtmlReport & generateUniversalCsv Integrasi', () => {
    const mockReportData: ReportExportData = {
      settings: {
        nama_aplikasi: 'SIMNI PRO',
        tahun_pelajaran: '2026-2027',
        nama_yayasan: 'Yayasan Bina Muda',
        nama_sekolah: 'SDIT Bina Muda',
        status_akreditasi: 'A',
        kota: 'Bandung',
        nomor_izin: '123'
      },
      classId: '3A',
      academicYear: '2026-2027',
      teacherName: '<script>alert("teacher")</script>',
      students: [
        {
          ID_Siswa: 'S1',
          NISN: '0123456789',
          'Nama Lengkap': '<img src=x onerror=alert("student")> Ahmad',
          Panggilan: '+62812345678',
          Kelas: '3A',
          Kelompok: '@BTQ_GROUP'
        }
      ],
      presensi: [
        {
          Tanggal: '2026-10-04',
          NISN: '0123456789',
          'Nama Lengkap': 'Ahmad',
          Status: 'Hadir',
          Kelas: '3A'
        }
      ],
      grades: [
        {
          NISN: '0123456789',
          'Nama Lengkap': 'Ahmad',
          Kelas: '3A',
          mapel: 'Matematika',
          learningObjectiveId: 'MAT-1.1',
          nilai: 92
        }
      ],
      learningObjectives: [],
      journals: [
        {
          Tanggal: '2026-10-04',
          Jam_Ke: '1-2',
          Mapel: 'Matematika',
          Materi: 'Mengenal bilangan "cacah"',
          Keterangan: '=2+5*10',
          Kelas: '3A'
        }
      ],
      notes: []
    };

    it('7. generatePrintableHtmlReport mengenkapsulasi seluruh interpolasi dengan CSP dan hash script', () => {
      const html = generatePrintableHtmlReport(mockReportData);

      // Pastikan meta CSP terpasang dengan sha256 yang tepat
      expect(html).toContain('http-equiv="Content-Security-Policy"');
      expect(html).toContain('sha256-9mKoxL5I8VwxSgKXO7qQRS7VC7WheHdLXI9eWAspGjM=');

      // Pastikan payload XSS ternetralisir
      expect(html).not.toContain('<script>alert("teacher")</script>');
      expect(html).not.toContain('<img src=x onerror=alert("student")>');
      expect(html).toContain('&lt;script&gt;alert(&quot;teacher&quot;)&lt;/script&gt;');

      // Pastikan inline onclick hilang dan id="btnPrint" hadir
      expect(html).not.toContain('onclick="window.print()"');
      expect(html).toContain('id="btnPrint"');
    });

    it('8. generateUniversalCsv menetralkan formula injection di seluruh baris data', () => {
      const csv = generateUniversalCsv('students', mockReportData);
      expect(csv).toContain('"\'@BTQ_GROUP"');
      expect(csv).toContain('"<img src=x onerror=alert(""student"")> Ahmad"');
      expect(csv).toContain('"\' +62812345678"'.replace(' ', ''));

      const journalCsv = generateUniversalCsv('journals', mockReportData);
      expect(journalCsv).toContain('"\'=2+5*10"');
      expect(journalCsv).toContain('"Mengenal bilangan ""cacah"""');
    });
  });
});
