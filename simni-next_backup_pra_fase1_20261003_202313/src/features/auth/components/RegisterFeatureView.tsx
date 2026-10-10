'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { QRScanner } from '@/components/ui/QRScanner';
import { useToast } from '@/components/ui/Toast';
import { playSuccessBeep } from '@/lib/utils/audio';
import { ArrowLeft, CheckCircle2, QrCode, AlertTriangle, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { APP_BUILD_INFO } from '@/lib/constants/version';

const AVAILABLE_SLOTS = [
  { id: '1A', label: 'Guru Kelas 1A' },
  { id: '1B', label: 'Guru Kelas 1B' },
  { id: '2A', label: 'Guru Kelas 2A' },
  { id: '2B', label: 'Guru Kelas 2B' },
  { id: '3A', label: 'Guru Kelas 3A' },
  { id: '3B', label: 'Guru Kelas 3B' },
  { id: '4A', label: 'Guru Kelas 4A' },
  { id: '4B', label: 'Guru Kelas 4B' },
  { id: '5A', label: 'Guru Kelas 5A' },
  { id: '5B', label: 'Guru Kelas 5B' },
  { id: '6A', label: 'Guru Kelas 6A' },
  { id: '6B', label: 'Guru Kelas 6B' },
  { id: 'PJOK', label: 'Guru Bidang Studi - PJOK' },
  { id: 'PAI', label: 'Guru Bidang Studi - PAI (Pendidikan Agama Islam)' },
  { id: 'Bahasa Inggris', label: 'Guru Bidang Studi - Bahasa Inggris' },
  { id: 'Bahasa Arab', label: 'Guru Bidang Studi - Bahasa Arab' },
  { id: 'Komputer', label: 'Guru Bidang Studi - Komputer / Informatika' }
];

export default function RegisterFeatureView() {
  const { toast } = useToast();

  const [slot, setSlot] = useState('1A');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');

  // Step state: 'form' | 'otp_verify' | 'completed'
  const [step, setStep] = useState<'form' | 'otp_verify' | 'completed'>('form');
  const [otp, setOtp] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Status Switch Buka / Tutup Pendaftaran dari Superuser
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('simni_registration_open');
      if (saved !== null) return saved === 'true';
    }
    return true;
  });

  // QR Scanner Modal State
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  const handleScanSuccess = (decodedText: string) => {
    const trimmed = decodedText.trim();
    if (!trimmed) return;

    playSuccessBeep();
    setCode(trimmed);

    // Auto-detect slot from token format: INV-XXXXXX-SLOT
    const parts = trimmed.split('-');
    if (parts.length >= 3) {
      const detected = parts.slice(2).join('-').trim();
      const match = AVAILABLE_SLOTS.find(
        (s) => s.id.toUpperCase() === detected.toUpperCase() || detected.toUpperCase().includes(s.id.toUpperCase())
      );
      if (match) {
        setSlot(match.id);
      }
    }

    setScanNotice(`QR Token terdeteksi: ${trimmed}`);
    setIsScannerOpen(false);
  };

  // Step 1: Submit Form & Send OTP
  const handleInitiateRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRegistrationOpen) return;
    setErrorMessage(null);

    if (password.length < 8) {
      setErrorMessage('Kata sandi minimal 8 karakter.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          purpose: 'register',
          email
        })
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Gagal mengirim kode OTP.');
      }

      setStep('otp_verify');
      setResendCooldown(60);
      const timer = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      if (data.debugOtp) {
        toast(`Kode OTP verifikasi: ${data.debugOtp} (Mode Uji)`, 'info');
      } else {
        toast('Kode OTP 6-digit telah dikirimkan ke email Anda.', 'success');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim kode OTP.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2: Verify OTP and Finalize Registration
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!otp || otp.length < 6) {
      setErrorMessage('Masukkan 6-digit kode OTP secara lengkap.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          purpose: 'register',
          email,
          otp
        })
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Kode OTP tidak valid.');
      }

      // Record registration in local storage simulation for accounts queue
      try {
        const queueKey = 'simni_pending_registrations';
        const existing = JSON.parse(localStorage.getItem(queueKey) || '[]');
        existing.push({
          uid: 'REG_' + Date.now(),
          name,
          email,
          slot,
          code,
          registeredAt: new Date().toISOString(),
          status: 'Email Terverifikasi (Pending Approval)'
        });
        localStorage.setItem(queueKey, JSON.stringify(existing));
      } catch {
        // ignore
      }

      playSuccessBeep();
      setStep('completed');
      toast('Email berhasil diverifikasi! Permohonan akun telah masuk ke antrean Superuser.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memverifikasi OTP.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 selection:bg-indigo-500 selection:text-white">
      <div className="w-full max-w-md bg-slate-900/80 border border-slate-800 rounded-3xl p-8 backdrop-blur-2xl shadow-2xl">
        {/* Brand Header */}
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/simni-logo.png"
            alt="SIMNI PRO"
            className="w-10 h-10 rounded-xl object-contain shadow-md bg-white dark:bg-zinc-900 p-0.5 border border-slate-200/40 dark:border-zinc-800"
          />
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-black text-white tracking-tight">SIMNI</h1>
              <span className="text-[10px] bg-indigo-500/20 text-indigo-300 font-extrabold px-1.5 py-0.5 rounded border border-indigo-500/30">
                PRO
              </span>
            </div>
            <p className="text-[10px] text-slate-400 font-medium">Digital Classroom Hub</p>
          </div>
        </div>

        <div className="mb-6">
          <Link href="/login" className="inline-flex items-center text-xs text-slate-400 hover:text-white gap-1 mb-4">
            <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Login
          </Link>
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-white tracking-tight">Pendaftaran Akun Guru</h2>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                isRegistrationOpen
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              }`}
            >
              {isRegistrationOpen ? 'PORTAL TERBUKA' : 'PORTAL DITUTUP'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">Aktivasi akun menggunakan kode undangan dari Superuser.</p>
        </div>

        {/* Banner Jika Pendaftaran Ditutup */}
        {!isRegistrationOpen && (
          <div className="mb-5 p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex items-start gap-2.5 text-xs text-rose-300">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-200">Pendaftaran Guru Sedang Ditutup</p>
              <p className="text-[11px] text-rose-300/80 mt-0.5 leading-relaxed">
                Superuser telah menonaktifkan sementara pembukaan akun baru. Silakan hubungi operator sekolah untuk informasi aktivasi.
              </p>
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 font-medium">
            {errorMessage}
          </div>
        )}

        {/* ================= STEP 1: FORM PENDAFTARAN ================= */}
        {step === 'form' && (
          <form onSubmit={handleInitiateRegister} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Penugasan Jabatan / Rombel</label>
              <select
                value={slot}
                disabled={!isRegistrationOpen}
                onChange={(e) => setSlot(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-xl text-slate-100 disabled:opacity-50"
              >
                <optgroup label="Guru Kelas (Wali Kelas)">
                  {AVAILABLE_SLOTS.slice(0, 12).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Guru Bidang Studi (Spesialis)">
                  {AVAILABLE_SLOTS.slice(12).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <Input
              label="Nama Lengkap & Gelar"
              placeholder="Contoh: Budi Santoso, S.Pd."
              value={name}
              disabled={!isRegistrationOpen}
              onChange={(e) => setName(e.target.value)}
              required
            />

            <Input
              label="Alamat Email Guru"
              type="email"
              placeholder="guru@sditbm.sch.id"
              value={email}
              disabled={!isRegistrationOpen}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Kode Undangan (One-Time Token)
                </label>
                {isRegistrationOpen && (
                  <button
                    type="button"
                    onClick={() => setIsScannerOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/25 hover:bg-indigo-500/20 transition-all cursor-pointer"
                  >
                    <QrCode className="w-3 h-3" /> Scan QR Undangan
                  </button>
                )}
              </div>
              <Input
                placeholder="Masukkan atau scan kode token"
                value={code}
                disabled={!isRegistrationOpen}
                onChange={(e) => setCode(e.target.value)}
                required
              />
              {scanNotice && (
                <p className="text-[11px] text-emerald-400 mt-1 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3 h-3" /> {scanNotice}
                </p>
              )}
            </div>

            <Input
              label="Kata Sandi Akun"
              type="password"
              placeholder="Minimal 8 karakter"
              value={password}
              disabled={!isRegistrationOpen}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              isLoading={isLoading}
              disabled={!isRegistrationOpen}
            >
              <Mail className="w-4 h-4 mr-1.5" />
              {isRegistrationOpen ? 'Lanjut ke Verifikasi Email (OTP)' : 'Pendaftaran Dinonaktifkan'}
            </Button>
          </form>
        )}

        {/* ================= STEP 2: VERIFIKASI OTP EMAIL ================= */}
        {step === 'otp_verify' && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="p-3.5 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl text-xs text-indigo-300 space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-white">
                <KeyRound className="w-4 h-4 text-indigo-400" /> Masukkan Kode OTP
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Kami telah mengirimkan 6-digit kode OTP verifikasi ke email: <strong className="text-white">{email}</strong>.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Kode Verifikasi OTP (6 Digit)
              </label>
              <input
                type="text"
                maxLength={6}
                placeholder="Contoh: 748291"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                className="w-full px-3.5 py-2.5 text-center tracking-widest text-xl font-mono font-bold bg-white dark:bg-zinc-900 border border-slate-700 rounded-xl text-indigo-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                required
              />
            </div>

            <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
              <ShieldCheck className="w-4 h-4 mr-1.5" /> Verifikasi &amp; Aktivasi Akun
            </Button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                disabled={resendCooldown > 0 || isLoading}
                onClick={handleInitiateRegister}
                className="text-indigo-400 hover:text-indigo-300 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {resendCooldown > 0 ? `Kirim ulang kode (${resendCooldown}s)` : 'Kirim Ulang Kode OTP'}
              </button>
              <button
                type="button"
                onClick={() => setStep('form')}
                className="text-slate-400 hover:text-slate-300 cursor-pointer"
              >
                Ubah Data / Kembali
              </button>
            </div>
          </form>
        )}

        {/* ================= STEP 3: SUKSES PENDAFTARAN ================= */}
        {step === 'completed' && (
          <div className="text-center py-6 space-y-4">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <h3 className="text-base font-bold text-white">Email Terverifikasi &amp; Permohonan Terkirim</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Pendaftaran Anda untuk penugasan <strong>{AVAILABLE_SLOTS.find((s) => s.id === slot)?.label || slot}</strong> telah terverifikasi secara aman dan masuk ke antrean persetujuan Superuser sekolah.
            </p>
            <Link href="/login" className="inline-block w-full pt-2">
              <Button variant="outline" className="w-full">
                Ke Halaman Masuk
              </Button>
            </Link>
          </div>
        )}

        {/* IDENTITAS VERSI BUILD (Req 2) */}
        <div className="pt-6 mt-6 border-t border-slate-800 text-center">
          <p className="text-xs font-bold text-slate-300">{APP_BUILD_INFO.buildString}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{APP_BUILD_INFO.creator}</p>
        </div>
      </div>

      {/* Modal Scanner QR Undangan Guru */}
      <Modal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        title="Pindai QR Token Undangan"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-400 dark:text-zinc-400">
            Arahkan kamera ke QR Code undangan yang diberikan oleh Superuser sekolah. Kode token akan terisi secara otomatis disertai nada beep verifikasi.
          </p>

          <QRScanner onScanSuccess={handleScanSuccess} />

          <div className="flex justify-end pt-2">
            <Button variant="outline" size="sm" onClick={() => setIsScannerOpen(false)}>
              Batal
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
