'use client';

import React, { useState, useEffect } from 'react';
import { 
  Printer, 
  RotateCw, 
  ZoomIn, 
  ZoomOut, 
  Maximize2, 
  X, 
  FileSpreadsheet, 
  Download, 
  Check, 
  Sparkles,
  School
} from 'lucide-react';
import { Button } from './Button';

export interface A4KopData {
  namaYayasan?: string;
  namaSekolah?: string;
  npsn?: string;
  alamat?: string;
  akreditasi?: string;
  nomorIzin?: string;
  judulDokumen?: string;
  subjudulDokumen?: string;
  badge?: string;
}

export interface A4SignatureData {
  kota?: string;
  tanggal?: string;
  jabatanKiri?: string;
  namaKiri?: string;
  nipKiri?: string;
  jabatanKanan?: string;
  namaKanan?: string;
  nipKanan?: string;
  jabatanTengah?: string;
  namaTengah?: string;
  nipTengah?: string;
}

export interface A4PreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  defaultOrientation?: 'portrait' | 'landscape';
  showOrientationToggle?: boolean;
  kopData?: A4KopData;
  signatureData?: A4SignatureData;
  hideDefaultKop?: boolean;
  hideDefaultSignature?: boolean;
  primaryAction?: {
    label: string;
    icon?: React.ReactNode;
    onClick: () => void;
    isLoading?: boolean;
    variant?: 'primary' | 'outline' | 'danger';
  };
  secondaryAction?: {
    label: string;
    icon?: React.ReactNode;
    onClick: () => void;
  };
  children: React.ReactNode;
}

export const A4PreviewModal: React.FC<A4PreviewModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  defaultOrientation = 'landscape',
  showOrientationToggle = true,
  kopData,
  signatureData,
  hideDefaultKop = false,
  hideDefaultSignature = false,
  primaryAction,
  secondaryAction,
  children
}) => {
  const [userOrientation, setUserOrientation] = useState<'portrait' | 'landscape' | null>(null);
  const orientation = userOrientation ?? defaultOrientation;
  const [userZoomLevel, setUserZoomLevel] = useState<number | null>(null);
  const zoomLevel = userZoomLevel ?? 100;

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePrint = () => {
    window.print();
  };

  const isLandscape = orientation === 'landscape';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/80 backdrop-blur-md overflow-hidden animate-in fade-in duration-200">
      {/* Dynamic Print Stylesheet for exact A4 output */}
      <style jsx global>{`
        @media print {
          @page {
            size: A4 ${orientation};
            margin: 8mm;
          }
          body {
            background: #fff !important;
            color: #000 !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          /* Hide everything in DOM except print container */
          body > *:not(.fixed) {
            display: none !important;
          }
          .fixed {
            position: static !important;
            background: transparent !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
          }
          .a4-modal-header,
          .a4-modal-controls {
            display: none !important;
          }
          .a4-preview-canvas-wrapper {
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
            background: transparent !important;
          }
          .a4-paper-sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 auto !important;
            padding: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: auto !important;
            transform: none !important;
          }
          /* Ensure table borders print sharply */
          table, th, td {
            border-color: #334155 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* Top Floating Control Bar */}
      <div className="a4-modal-header shrink-0 px-3 sm:px-4 py-2.5 sm:py-3 bg-slate-900 border-b border-slate-800 text-white flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3 shadow-lg z-20">
        <div className="flex items-center justify-between w-full md:w-auto">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-xl bg-indigo-600/30 border border-indigo-500/40 text-indigo-400">
              <School className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight">{title}</h2>
                <span className="px-1.5 sm:px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  A4 {isLandscape ? 'Landscape' : 'Portrait'}
                </span>
              </div>
              {subtitle && (
                <p className="text-[10px] sm:text-xs text-slate-400 line-clamp-1">{subtitle}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition"
            title="Tutup (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between md:justify-end w-full md:w-auto gap-2">
          {/* Center: Controls for Orientation & Zoom */}
          <div className="a4-modal-controls flex items-center gap-1 bg-slate-800/90 border border-slate-700/80 p-0.5 sm:p-1 rounded-xl">
          {showOrientationToggle && (
            <div className="flex items-center bg-slate-900/80 rounded-lg p-0.5 border border-slate-700/60 mr-1">
              <button
                type="button"
                onClick={() => setUserOrientation('portrait')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  !isLandscape
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Beralih ke A4 Portrait (Tegak)"
              >
                <div className="w-2.5 h-3.5 border-2 border-current rounded-[2px]" />
                <span className="hidden sm:inline">Portrait</span>
              </button>
              <button
                type="button"
                onClick={() => setUserOrientation('landscape')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  isLandscape
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Beralih ke A4 Landscape (Mendatar)"
              >
                <div className="w-3.5 h-2.5 border-2 border-current rounded-[2px]" />
                <span className="hidden sm:inline">Landscape</span>
              </button>
            </div>
          )}

          {/* Zoom In / Out */}
          <button
            type="button"
            onClick={() => setUserZoomLevel((z) => Math.max(40, (z ?? 100) - 10))}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700 transition"
            title="Perkecil Tampilan"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[11px] font-mono font-bold text-slate-300 px-1 min-w-[38px] text-center">
            {zoomLevel}%
          </span>
          <button
            type="button"
            onClick={() => setUserZoomLevel((z) => Math.min(150, (z ?? 100) + 10))}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700 transition"
            title="Perbesar Tampilan"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setUserZoomLevel(100)}
            className="px-2 py-1 text-[10px] font-bold text-slate-300 hover:text-white rounded-lg hover:bg-slate-700 transition border-l border-slate-700"
            title="Reset Zoom ke 100%"
          >
            Reset
          </button>
        </div>

        {/* Right Action Buttons */}
        <div className="flex items-center gap-2">
          {secondaryAction && (
            <Button
              variant="outline"
              size="sm"
              onClick={secondaryAction.onClick}
              className="text-xs border-slate-700 text-slate-200 hover:bg-slate-800"
            >
              {secondaryAction.icon}
              <span className="ml-1.5">{secondaryAction.label}</span>
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="text-xs bg-emerald-600/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-600/30"
            title="Cetak Fisik atau Simpan sebagai PDF"
          >
            <Printer className="w-4 h-4 mr-1.5 text-emerald-400" />
            <span>Cetak / PDF</span>
          </Button>

          {primaryAction && (
            <Button
              variant={primaryAction.variant || 'primary'}
              size="sm"
              onClick={primaryAction.onClick}
              isLoading={primaryAction.isLoading}
              className="text-xs shadow-md"
            >
              {primaryAction.icon}
              <span className="ml-1.5">{primaryAction.label}</span>
            </Button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="hidden md:flex p-1.5 ml-1 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition"
            title="Tutup Pratinjau (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        </div>
      </div>

      {/* Main Canvas Scroll Area */}
      <div className="a4-preview-canvas-wrapper flex-1 overflow-auto p-2 sm:p-4 md:p-8 flex justify-center bg-slate-900/60 dark:bg-black/80 touch-pan-x touch-pan-y overscroll-contain">
        <div
          style={{
            transform: `scale(${zoomLevel / 100})`,
            transformOrigin: 'top center',
            transition: 'transform 0.15s ease-out'
          }}
          className="pb-16"
        >
          {/* Simulated Physical A4 Sheet Paper */}
          <div
            id="simni-a4-printable"
            className={`a4-paper-sheet bg-white text-slate-900 rounded-sm shadow-2xl border border-slate-300 transition-all font-sans text-xs ${
              isLandscape
                ? 'w-[297mm] min-h-[210mm] p-[16mm]'
                : 'w-[210mm] min-h-[297mm] p-[18mm]'
            }`}
          >
            {/* Header Kop Surat Resmi */}
            {!hideDefaultKop && (
              <div className="border-b-[3px] border-slate-900 pb-3 mb-5 text-center relative">
                <div className="border-b border-slate-900 absolute bottom-[-5px] left-0 right-0" />
                <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-700">
                  {kopData?.namaYayasan || 'YAYASAN BINA MUDA CILEUNYI BANDUNG'}
                </h3>
                <h1 className="text-base font-extrabold uppercase tracking-tight text-slate-950 mt-0.5">
                  {kopData?.namaSekolah || 'SDIT BINA MUDA CILEUNYI'}
                </h1>
                <p className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                  {kopData?.alamat || 'Jl. Raya Cileunyi No. 123, Kabupaten Bandung, Jawa Barat 40622'}
                  {' • '}
                  <span>NPSN: {kopData?.npsn || '20255432'}</span>
                  {' • '}
                  <span>Akreditasi: {kopData?.akreditasi || 'A (Unggul)'}</span>
                </p>

                {kopData?.judulDokumen && (
                  <div className="mt-3 inline-block px-3 py-1 bg-slate-100 border border-slate-300 rounded-md">
                    <p className="text-[11px] font-black uppercase text-slate-900 tracking-wide">
                      {kopData.judulDokumen}
                    </p>
                    {kopData.subjudulDokumen && (
                      <p className="text-[9px] font-medium text-slate-600 mt-0.2">
                        {kopData.subjudulDokumen}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Document Dynamic Body Content */}
            <div className="min-h-[140mm] text-slate-800">
              {children}
            </div>

            {/* Default Footer & Signatures Block */}
            {!hideDefaultSignature && (
              <div className="mt-8 pt-4 border-t border-slate-200 text-xs text-slate-800 break-inside-avoid">
                <div className="flex justify-between items-start gap-8 px-4">
                  {/* Left Signature */}
                  <div className="text-center w-56">
                    <p className="text-[11px] text-slate-600">Mengetahui,</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">
                      {signatureData?.jabatanKiri || 'Kepala Sekolah SDIT Bina Muda'}
                    </p>
                    <div className="h-16" />
                    <p className="font-bold underline text-slate-950">
                      {signatureData?.namaKiri || 'H. Ahmad Syafiq, M.Pd.'}
                    </p>
                    <p className="text-[10px] text-slate-500 font-mono">
                      NIP. {signatureData?.nipKiri || '19750812 200212 1 003'}
                    </p>
                  </div>

                  {/* Optional Middle Signature */}
                  {signatureData?.namaTengah && (
                    <div className="text-center w-56">
                      <p className="text-[11px] text-slate-600">&nbsp;</p>
                      <p className="text-[11px] font-bold text-slate-900 mt-0.5">
                        {signatureData?.jabatanTengah || 'Guru Pendamping'}
                      </p>
                      <div className="h-16" />
                      <p className="font-bold underline text-slate-950">
                        {signatureData.namaTengah}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono">
                        NUPTK. {signatureData.nipTengah || '-'}
                      </p>
                    </div>
                  )}

                  {/* Right Signature */}
                  <div className="text-center w-56">
                    <p className="text-[11px] text-slate-600">
                      {signatureData?.kota || 'Bandung'},{' '}
                      {signatureData?.tanggal ||
                        new Date().toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric'
                        })}
                    </p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">
                      {signatureData?.jabatanKanan || 'Wali Kelas'}
                    </p>
                    <div className="h-16" />
                    <p className="font-bold underline text-slate-950">
                      {signatureData?.namaKanan || 'Siti Aminah, S.Pd.'}
                    </p>
                    <p className="text-[10px] text-slate-500 font-mono">
                      NIP/NUPTK. {signatureData?.nipKanan || '19820415 201001 2 018'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
