'use client';

import React from 'react';
import { LPSBLPTemplate, StudentEvaluationData } from '@/types/lps-blp-template';
import { Student } from '@/types/student';
import { SchoolSettings } from '@/types/settings';

export interface LPSBLPExcelTemplatePreviewProps {
  reportType: 'LPS' | 'BLP';
  template: LPSBLPTemplate;
  student: Student | null;
  activeKelas: string;
  academicYear: string;
  semester: string;
  evalData: StudentEvaluationData;
  settings?: SchoolSettings;
  catatan1?: string;
  catatan2?: string;
}

export const LPSBLPExcelTemplatePreview: React.FC<LPSBLPExcelTemplatePreviewProps> = ({
  reportType,
  template,
  student,
  activeKelas,
  academicYear,
  semester,
  evalData,
  settings,
  catatan1,
  catatan2
}) => {
  const studentName = student ? student['Nama Lengkap'] : 'Nama Siswa';
  const studentNisn = student ? student.NISN : '-';

  // Section A & Section B from template
  const sectionA = template.sections.find((s) => s.id === 'A') || template.sections[0];
  const sectionB = template.sections.find((s) => s.id === 'B') || template.sections[1];

  const masehiDateStr = evalData.masehiDate || (reportType === 'LPS' ? '03 Mei 2025' : '22 Desember 2025');
  const hijriDateStr = evalData.hijriDate || (reportType === 'LPS' ? '05 Dzulqaidah 1446 H' : '3 Rajab 1447 H');
  const kotaStr = settings?.kota || 'Cicalengka';
  const waliKelasName = settings?.wali_kelas || evalData.classMaster || 'Wali Kelas, S.Pd.';
  const nuptkWaliStr = settings?.nuptk_wali_kelas || evalData.nuptkMaster || '-';

  return (
    <div className="text-black font-sans text-xs bg-white selection:bg-amber-100">
      {/* 1. KOP SURAT (Identik 100% Baris 1-5 Template Excel) */}
      <div className="text-center space-y-0.5">
        <h3 className="text-[12px] font-bold tracking-wider uppercase text-black">
          {settings?.nama_yayasan || 'YAYASAN SOSIAL DAN PENDIDIKAN BINA MUDA'}
        </h3>
        <h4 className="text-[11px] font-bold uppercase text-black">
          SEKOLAH DASAR ISLAM TERPADU
        </h4>
        <h1 className="text-[14px] font-extrabold tracking-wide uppercase text-black">
          {settings?.nama_sekolah || 'SDIT BINA MUDA CICALENGKA'}
        </h1>
        <p className="text-[10px] text-black">
          Terakreditasi &quot;{settings?.status_akreditasi || 'A'}&quot;
        </p>
        <p className="text-[9.5px] text-black">
          Ijin Operasional/RPS : {settings?.nomor_izin || 'No.421.2/1143-Disdikbud/2011'}
        </p>
      </div>

      {/* Garis Ganda Pembatas Kop Surat Resmi */}
      <div className="border-t-2 border-black mt-2 pt-0.5">
        <div className="border-t border-black mb-3"></div>
      </div>

      {/* 2. JUDUL DOKUMEN & SUBJUDUL (Identik Baris 7-9 Template Excel) */}
      <div className="text-center space-y-0.5 mb-3.5">
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-black">
          LAPORAN PERKEMBANGAN SISWA
        </h2>
        <p className="text-[10.5px] font-medium text-black">
          {reportType === 'LPS'
            ? `Hasil Observasi Pembiasaan, Hafalan dan Prestasi akademik Tengah Semester - ${semester}`
            : "Hasil Observasi Baca Tulis A-Qur'an, Prestasi Hafalan, Pembiasaan dan Praktek Ibadah"}
        </p>
        <p className="text-[10.5px] font-medium text-black">
          Tahun Pelajaran {academicYear}
        </p>
      </div>

      {/* 3. IDENTITAS SISWA (Identik Baris 11-12 Template Excel) */}
      {reportType === 'LPS' ? (
        <div className="text-[11px] mb-3">
          <table className="border-collapse">
            <tbody>
              <tr>
                <td className="w-24 font-normal py-0.5 text-black">Nama Siswa</td>
                <td className="w-4 text-center font-normal">:</td>
                <td className="font-bold text-black">{studentName}</td>
              </tr>
              <tr>
                <td className="w-24 font-normal py-0.5 text-black">No. Induk</td>
                <td className="w-4 text-center font-normal">:</td>
                <td className="font-normal text-black">{studentNisn}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-[11px] mb-3 flex items-start justify-between">
          <table className="border-collapse">
            <tbody>
              <tr>
                <td className="w-24 font-normal py-0.5 text-black">Nama Siswa</td>
                <td className="w-4 text-center font-normal">:</td>
                <td className="font-bold text-black">{studentName}</td>
              </tr>
              <tr>
                <td className="w-24 font-normal py-0.5 text-black">No. Induk</td>
                <td className="w-4 text-center font-normal">:</td>
                <td className="font-normal text-black">{studentNisn}</td>
              </tr>
            </tbody>
          </table>
          <table className="border-collapse mr-6">
            <tbody>
              <tr>
                <td className="w-20 font-normal py-0.5 text-black">Kelas</td>
                <td className="w-4 text-center font-normal">:</td>
                <td className="font-bold text-black">{activeKelas}</td>
              </tr>
              <tr>
                <td className="w-20 font-normal py-0.5 text-black">Semester</td>
                <td className="w-4 text-center font-normal">:</td>
                <td className="font-normal text-black">
                  {semester} ({semester === '1' ? 'Satu' : 'Dua'})
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* 4. BAGIAN A (Identik 100% Baris 14-50 di Excel) */}
      {sectionA && (
        <div className="mb-4">
          <h3 className="text-[11px] font-bold text-black mb-1.5 uppercase">
            {sectionA.title}
          </h3>

          <table className="w-full border-collapse border border-black text-[10px]">
            {/* Header Tabel Section A */}
            <thead>
              <tr className="bg-slate-100 text-black">
                <th className="border border-black px-1 py-1.5 text-center w-7" rowSpan={2}>
                  NO
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold">
                  ASPEK PENILAIAN
                </th>
                <th
                  colSpan={4}
                  className="border border-black px-2 py-1 text-center font-bold w-36"
                >
                  {reportType === 'LPS' ? 'NILAI / HASIL OBSERVASI' : 'HASIL OBSERVASI'}
                </th>
                <th
                  className="border border-black px-2 py-1 text-center font-bold w-[38%]"
                  rowSpan={2}
                >
                  {reportType === 'BLP' ? 'DESKRIPSI' : 'DESKRIPSI DAN REKOMENDASI'}
                </th>
              </tr>
              <tr className="bg-slate-100 text-black text-[9px]">
                <th className="border border-black px-2 py-0.5 text-center font-normal italic">
                  Kompetensi Dasar (KD) - Indikator
                </th>
                <th colSpan={4} className="border border-black px-1 py-0.5 text-center font-normal">
                  Kriteria Penilaian
                </th>
              </tr>
            </thead>

            <tbody>
              {sectionA.aspects.map((aspect, aspIdx) => {
                const aspectOrder = aspect.order || aspIdx + 1;
                const aspectDesc =
                  evalData.descriptions[aspect.id] ||
                  aspect.defaultDescription ||
                  '-';

                // Tipe 1: Single Grade (seperti BTQ dan Murojaah)
                if (aspect.evalType === 'single_grade') {
                  const grade = evalData.aspectGrades[aspect.id] || 'B';
                  const totalRows = 1 + Math.max(1, aspect.indicators.length);

                  return (
                    <React.Fragment key={aspect.id}>
                      {/* Baris Judul Aspek */}
                      <tr className="border-t border-black">
                        <td
                          rowSpan={totalRows}
                          className="border border-black px-1 py-1 text-center font-bold align-middle bg-slate-50"
                        >
                          {aspectOrder}
                        </td>
                        <td className="border border-black px-2 py-1 font-bold text-black bg-slate-50">
                          {aspect.title}
                        </td>
                        <td
                          colSpan={4}
                          className="border border-black px-1 py-1 text-center font-bold text-sm bg-slate-50 text-black"
                        >
                          {grade}
                        </td>
                        <td
                          rowSpan={totalRows}
                          className="border border-black p-2 align-top text-[9.5px] leading-relaxed italic bg-white text-black text-justify"
                        >
                          {aspectDesc}
                        </td>
                      </tr>
                      {/* Baris Indikator / KD */}
                      {aspect.indicators.map((ind) => (
                        <tr key={ind.id}>
                          <td
                            colSpan={5}
                            className="border border-black px-2 py-1 text-[9.5px] text-slate-800"
                          >
                            {ind.text}
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                }

                // Tipe 2: Checklist (Penerapan 7 Kebiasaan)
                if (aspect.evalType === 'checklist') {
                  const totalRows = 1 + aspect.indicators.length;

                  return (
                    <React.Fragment key={aspect.id}>
                      {/* Sub-Header Aspek */}
                      <tr className="border-t border-black bg-slate-50">
                        <td
                          rowSpan={totalRows}
                          className="border border-black px-1 py-1 text-center font-bold align-middle"
                        >
                          {aspectOrder}
                        </td>
                        <td className="border border-black px-2 py-1 font-bold text-black">
                          {aspect.title}
                        </td>
                        <td
                          colSpan={2}
                          className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100"
                        >
                          Sudah Terbiasa
                        </td>
                        <td
                          colSpan={2}
                          className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100"
                        >
                          Belum Terbiasa
                        </td>
                        <td
                          rowSpan={totalRows}
                          className="border border-black p-2 align-top text-[9.5px] leading-relaxed italic bg-white text-black text-justify"
                        >
                          {aspectDesc}
                        </td>
                      </tr>
                      {/* Baris 7 Kebiasaan */}
                      {aspect.indicators.map((ind) => {
                        const val = evalData.indicatorChecks[ind.id] || 'Sudah Terbiasa';
                        const isSudah = val === 'Sudah Terbiasa' || val === 'Sudah';

                        return (
                          <tr key={ind.id}>
                            <td className="border border-black px-2 py-0.5 text-[9.5px]">
                              <span className="font-semibold mr-1">{ind.code}</span>
                              {ind.text}
                            </td>
                            <td
                              colSpan={2}
                              className="border border-black text-center font-bold text-xs"
                            >
                              {isSudah ? '✓' : ''}
                            </td>
                            <td
                              colSpan={2}
                              className="border border-black text-center font-bold text-xs"
                            >
                              {!isSudah ? '✓' : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                }

                // Tipe 3: Grade Per Indicator (Pembiasaan, Akademik, Ibadah - Nilai A, B, C, D)
                const totalRows = 1 + aspect.indicators.length;
                return (
                  <React.Fragment key={aspect.id}>
                    {/* Sub-Header Aspek */}
                    <tr className="border-t border-black bg-slate-50">
                      <td
                        rowSpan={totalRows}
                        className="border border-black px-1 py-1 text-center font-bold align-middle"
                      >
                        {aspectOrder}
                      </td>
                      <td className="border border-black px-2 py-1 font-bold text-black">
                        {aspect.title}
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-9">
                        A
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-9">
                        B
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-9">
                        C
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-9">
                        D
                      </td>
                      <td
                        rowSpan={totalRows}
                        className="border border-black p-2 align-top text-[9.5px] leading-relaxed italic bg-white text-black text-justify"
                      >
                        {aspectDesc}
                      </td>
                    </tr>
                    {/* Baris Indikator */}
                    {aspect.indicators.map((ind) => {
                      const val = evalData.indicatorChecks[ind.id] || 'B';

                      return (
                        <tr key={ind.id}>
                          <td className="border border-black px-2 py-0.5 text-[9.5px]">
                            <span className="font-semibold mr-1">{ind.code}</span>
                            {ind.text}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'A' ? '✓' : ''}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'B' ? '✓' : ''}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'C' ? '✓' : ''}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'D' ? '✓' : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 5. BAGIAN B: TARGET HAFALAN (Identik 100% Baris 52-90 di Excel LPS / 42-66 di BLP) */}
      {sectionB && (
        <div className="mb-4">
          <h3 className="text-[11px] font-bold text-black mb-1.5 uppercase">
            {sectionB.title}
          </h3>

          <table className="w-full border-collapse border border-black text-[10px]">
            {/* Header Tabel Section B */}
            <thead>
              <tr className="bg-slate-100 text-black">
                <th className="border border-black px-1 py-1.5 text-center w-7">NO</th>
                <th className="border border-black px-2 py-1 text-center font-bold">
                  ASPEK PENILAIAN
                </th>
                <th colSpan={3} className="border border-black px-2 py-1 text-center font-bold w-40">
                  KRITERIA
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[38%]">
                  {reportType === 'BLP' ? 'DESKRIPSI' : 'DESKRIPSI DAN REKOMENDASI'}
                </th>
              </tr>
            </thead>

            <tbody>
              {sectionB.aspects.map((aspect, aspIdx) => {
                const aspectOrder = aspect.order || aspIdx + 1;
                const aspectDesc =
                  evalData.descriptions[aspect.id] ||
                  aspect.defaultDescription ||
                  '-';
                const totalRows = 1 + aspect.indicators.length;

                return (
                  <React.Fragment key={aspect.id}>
                    {/* Sub-Header Aspek Hafalan */}
                    <tr className="border-t border-black bg-slate-50">
                      <td
                        rowSpan={totalRows}
                        className="border border-black px-1 py-1 text-center font-bold align-middle"
                      >
                        {aspectOrder}
                      </td>
                      <td className="border border-black px-2 py-1 font-bold text-black">
                        {aspect.title}
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-13">
                        Hafal
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-14">
                        Sebagian
                      </td>
                      <td className="border border-black px-1 py-0.5 text-center text-[9px] font-bold bg-slate-100 w-13">
                        Belum
                      </td>
                      <td
                        rowSpan={totalRows}
                        className="border border-black p-2 align-top text-[9.5px] leading-relaxed italic bg-white text-black text-justify"
                      >
                        {aspectDesc}
                      </td>
                    </tr>
                    {/* Baris Indikator Hafalan */}
                    {aspect.indicators.map((ind) => {
                      const val = evalData.indicatorChecks[ind.id] || 'Hafal';

                      return (
                        <tr key={ind.id}>
                          <td className="border border-black px-2 py-0.5 text-[9.5px]">
                            <span className="font-semibold mr-1">{ind.code}</span>
                            {ind.text}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'Hafal' ? '✓' : ''}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'Sebagian' ? '✓' : ''}
                          </td>
                          <td className="border border-black text-center font-bold text-xs">
                            {val === 'Belum' ? '✓' : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 6. PENUTUP & TANDA TANGAN (Identik 100% Template Excel Asli) */}
      {reportType === 'LPS' ? (
        // Format Tanda Tangan LPS (Identik Baris 96-106 di lps_template.xlsx)
        <div className="mt-5 text-[11px] flex justify-end">
          <div className="w-64 text-center space-y-1">
            <p className="font-normal text-black">
              {kotaStr}, {masehiDateStr}
            </p>
            <p className="text-[10px] text-slate-700 italic">
              {kotaStr}, {hijriDateStr}
            </p>
            <p className="font-bold pt-1.5 text-black">Class Master</p>
            <div className="h-14"></div>
            <p className="font-bold underline text-black">{waliKelasName}</p>
            <p className="text-[10px] text-black">
              {nuptkWaliStr.startsWith('NUPTK') ? nuptkWaliStr : `NUPTK. ${nuptkWaliStr}`}
            </p>
          </div>
        </div>
      ) : (
        // Format Tanda Tangan & Catatan BLP (Identik Baris 72-97 di blp_template.xlsx)
        <div className="mt-4 text-[10.5px] space-y-3.5">
          {/* Titimangsa Masehi & Hijriah */}
          <div className="flex justify-end">
            <div className="text-center w-64 space-y-0.5">
              <p className="font-normal text-black">
                {kotaStr}, {masehiDateStr}
              </p>
              <p className="text-[10px] text-slate-700 italic">
                {kotaStr}, {hijriDateStr}
              </p>
            </div>
          </div>

          {/* Catatan 1 & Blok TTD Wali Kelas */}
          <div className="grid grid-cols-12 gap-3 items-start">
            <div className="col-span-7 border border-black p-2 bg-slate-50/40">
              <p className="font-bold text-[10px] text-black mb-1">Catatan :</p>
              <p className="text-[9.5px] italic leading-relaxed text-black text-justify">
                {catatan1 ||
                  'Jaga tetap murojaah dan tambah lagi hafalannya. Ibadahnya jangan sampai ditinggalkan dan supaya lebih khusu\' dalam solatnya.'}
              </p>
            </div>
            <div className="col-span-5 text-center">
              <p className="font-bold text-black">Wali Kelas</p>
              <div className="h-10"></div>
              <p className="font-bold underline text-black">{waliKelasName}</p>
              <p className="text-[10px] text-black">
                {nuptkWaliStr.startsWith('NUPTK') ? nuptkWaliStr : `NUPTK. ${nuptkWaliStr}`}
              </p>
            </div>
          </div>

          {/* Catatan 2 */}
          <div className="grid grid-cols-12 gap-3 items-start">
            <div className="col-span-7 border border-black p-2 bg-slate-50/40">
              <p className="font-bold text-[10px] text-black mb-1">Catatan :</p>
              <p className="text-[9.5px] italic leading-relaxed text-black text-justify">
                {catatan2 ||
                  'Semester 1 sudah terlewati. Terimakasih. Mari persiapan lebih baik di semester 2. Barakallah anak-anak hebat.'}
              </p>
            </div>
          </div>

          {/* Catatan Orang Tua & TTD Orang Tua */}
          <div className="grid grid-cols-12 gap-3 items-end pt-1">
            <div className="col-span-7 border border-black p-2 min-h-[55px]">
              <p className="font-bold text-[10px] text-black">Catatan Orang tua :</p>
            </div>
            <div className="col-span-5 text-center">
              <p className="font-bold text-black">( _______________________ )</p>
              <p className="text-[9.5px] text-slate-600 mt-0.5">Orang Tua / Wali Siswa</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
