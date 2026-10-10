'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { getFirebaseClient } from '@/lib/firebase/client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { ShieldCheck, WifiOff, Lock, ArrowRight, KeyRound, Mail, CheckCircle2 } from 'lucide-react';
import { APP_BUILD_INFO } from '@/lib/constants/version';
import { useAppStore } from '@/stores/app-store';

export default function LoginFeatureView() {
  const router = useRouter();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Reset Password State
  const [showReset, setShowReset] = useState(false);
  const [resetStep, setResetStep] = useState<'email' | 'otp_verify'>('email');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  // Login Handler
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);

    let authInstance;
    try {
      const { auth } = getFirebaseClient();
      authInstance = auth;
      const cred = await signInWithEmailAndPassword(auth, email, password);

      // 1. Obtain Firebase ID token
      const idToken = await cred.user.getIdToken();

      // 2. Establish authoritative server session
      const sessionRes = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });

      const sessionData = await sessionRes.json();
      if (!sessionRes.ok || !sessionData.success || !sessionData.data) {
        await authInstance.signOut();
        const errDetail = sessionData.error || 'Autentikasi sesi server gagal diverifikasi.';
        setErrorMessage(errDetail);
        toast(errDetail, 'error');
        return;
      }

      // 3. Force refresh token to obtain custom claims synced by server
      await cred.user.getIdToken(true);

      // 4. Update client state store
      useAppStore.getState().setCurrentUser(sessionData.data);

      toast('Berhasil masuk ke ruang kerja SIMNI.', 'success');
      router.push('/dashboard');
    } catch (err: unknown) {
      if (authInstance) {
        try {
          await authInstance.signOut();
        } catch {
          // ignore signout errors
        }
      }
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('user-not-found') || msg.includes('wrong-password') || msg.includes('invalid-credential')) {
        setErrorMessage('Alamat email atau kata sandi tidak sesuai.');
      } else if (msg.includes('too-many-requests')) {
        setErrorMessage('Terlalu banyak percobaan masuk yang gagal. Silakan coba sesaat lagi.');
      } else {
        setErrorMessage('Gagal masuk ke sistem: ' + (msg || 'Periksa koneksi Anda.'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Step 1: Send OTP to Email
  const handleSendResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setResetSuccess(null);
    setErrorMessage(null);

    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          purpose: 'reset-password',
          email: resetEmail
        })
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Gagal mengirim kode OTP.');
      }

      setResetStep('otp_verify');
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

      toast('Kode OTP 6-digit telah dikirimkan ke email Anda.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim kode OTP.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2: Verify OTP and Set New Password
  const handleVerifyOtpAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (newPassword.length < 10) {
      setErrorMessage('Kata sandi baru minimal 10 karakter.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: resetEmail,
          otp: resetOtp,
          newPassword
        })
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Kode OTP tidak valid.');
      }

      setResetSuccess('Kata sandi berhasil diperbarui! Silakan masuk menggunakan kata sandi baru Anda.');
      toast('Kata sandi akun Anda berhasil diperbarui.', 'success');

      // Auto switch back to login after short delay
      setTimeout(() => {
        setShowReset(false);
        setResetStep('email');
        setPassword('');
        setEmail(resetEmail);
      }, 2500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memverifikasi OTP.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 selection:bg-indigo-500 selection:text-white">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 rounded-3xl overflow-hidden border border-slate-800 bg-slate-900/60 backdrop-blur-2xl shadow-2xl">
        {/* Brand Showcase Panel */}
        <div className="p-8 md:p-12 flex flex-col justify-between bg-gradient-to-br from-indigo-950/80 via-slate-900/80 to-slate-950/80 border-b md:border-b-0 md:border-r border-slate-800">
          <div>
            <div className="flex items-center gap-3 mb-6">
              <img
                src="/simni-logo.png"
                alt="SIMNI PRO"
                className="w-12 h-12 rounded-2xl object-contain shadow-lg shadow-indigo-600/30 bg-white dark:bg-zinc-900 p-1 border border-slate-200/40 dark:border-zinc-800"
              />
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="text-xl font-black text-white tracking-tight">SIMNI</h1>
                  <span className="text-[10px] bg-indigo-500/20 text-indigo-300 font-extrabold px-1.5 py-0.5 rounded border border-indigo-500/30">
                    PRO
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium">Digital Classroom Hub</p>
              </div>
            </div>

            <h2 className="text-2xl font-bold text-white tracking-tight leading-snug">
              Kelola pembelajaran dengan lebih tenang.
            </h2>
            <p className="text-xs text-slate-400 mt-3 leading-relaxed">
              Ruang kerja aman terpadu untuk data siswa, presensi, nilai kurikulum merdeka, jurnal mengajar, dan rapor offline-first.
            </p>
          </div>

          <div className="space-y-2 mt-8">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Akses Multi-Role Terproteksi</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-300">
              <WifiOff className="w-4 h-4 text-indigo-400" />
              <span>Dukungan Penuh Mode Offline</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-300">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Data Terenkripsi &amp; Integritas SHA-256</span>
            </div>
          </div>
        </div>

        {/* Login / Reset Form Panel */}
        <div className="p-8 md:p-12 flex flex-col justify-center">
          {!showReset ? (
            /* ================= FORM LOGIN ================= */
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h3 className="text-lg font-bold text-white tracking-tight">Selamat Datang Kembali</h3>
                <p className="text-xs text-slate-400 mt-1">Masukkan kredensial akun SIMNI Anda.</p>
              </div>

              {errorMessage && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 font-medium">
                  {errorMessage}
                </div>
              )}

              <Input
                label="Alamat Email"
                type="email"
                placeholder="nama@guru.sch.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />

              <Input
                label="Kata Sandi"
                type="password"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setShowReset(true);
                    setResetStep('email');
                    setErrorMessage(null);
                    setResetSuccess(null);
                  }}
                  className="text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
                >
                  Lupa kata sandi?
                </button>
              </div>

              <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
                Masuk ke Ruang Kerja <ArrowRight className="w-4 h-4 ml-1" />
              </Button>

              <div className="pt-2 text-center">
                <Link href="/register" className="text-xs text-slate-400 hover:text-indigo-400 transition-colors">
                  Punya kode undangan? <span className="font-semibold text-indigo-400">Daftar Guru Baru</span>
                </Link>
              </div>
            </form>
          ) : (
            /* ================= FORM RESET PASSWORD BERBASIS OTP EMAIL ================= */
            <div className="space-y-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-500/10 text-indigo-400 rounded-lg text-xs font-bold mb-2 border border-indigo-500/20">
                  <KeyRound className="w-3.5 h-3.5" /> Verifikasi OTP Email
                </div>
                <h3 className="text-lg font-bold text-white tracking-tight">Pemulihan Kata Sandi</h3>
                <p className="text-xs text-slate-400 mt-1">
                  {resetStep === 'email'
                    ? 'Masukkan alamat email akun Anda untuk menerima kode OTP 6-digit.'
                    : `Kode OTP telah dikirimkan ke ${resetEmail}. Masukkan kode dan kata sandi baru Anda.`}
                </p>
              </div>

              {errorMessage && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 font-medium">
                  {errorMessage}
                </div>
              )}

              {resetSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-400 font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> {resetSuccess}
                </div>
              )}

              {resetStep === 'email' ? (
                /* Step 1: Input Email */
                <form onSubmit={handleSendResetOtp} className="space-y-4">
                  <Input
                    label="Alamat Email Terdaftar"
                    type="email"
                    placeholder="nama@guru.sch.id"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    required
                  />

                  <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
                    <Mail className="w-4 h-4 mr-1.5" /> Kirim Kode OTP Pemulihan
                  </Button>
                </form>
              ) : (
                /* Step 2: Input OTP + Kata Sandi Baru */
                <form onSubmit={handleVerifyOtpAndReset} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Kode OTP (6 Digit)
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="Contoh: 123456"
                      value={resetOtp}
                      onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, ''))}
                      className="w-full px-3.5 py-2 text-center tracking-widest text-lg font-mono font-bold bg-white dark:bg-zinc-900 border border-slate-700 rounded-xl text-indigo-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      required
                    />
                  </div>

                  <Input
                    label="Kata Sandi Baru"
                    type="password"
                    placeholder="Minimal 8 karakter"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />

                  <Input
                    label="Konfirmasi Kata Sandi Baru"
                    type="password"
                    placeholder="Ulangi kata sandi baru"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />

                  <Button type="submit" variant="primary" className="w-full mt-2" isLoading={isLoading}>
                    Simpan Kata Sandi Baru
                  </Button>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || isLoading}
                      onClick={handleSendResetOtp}
                      className="text-indigo-400 hover:text-indigo-300 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {resendCooldown > 0 ? `Kirim ulang kode (${resendCooldown}s)` : 'Kirim Ulang Kode OTP'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetStep('email')}
                      className="text-slate-400 hover:text-slate-300 cursor-pointer"
                    >
                      Ubah Email
                    </button>
                  </div>
                </form>
              )}

              <Button
                type="button"
                variant="ghost"
                className="w-full text-slate-400 text-xs"
                onClick={() => {
                  setShowReset(false);
                  setResetStep('email');
                }}
              >
                Kembali ke Form Masuk
              </Button>
            </div>
          )}

          {/* IDENTITAS VERSI BUILD (Req 2) */}
          <div className="pt-6 mt-6 border-t border-slate-800 text-center">
            <p className="text-xs font-bold text-slate-300">{APP_BUILD_INFO.buildString}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{APP_BUILD_INFO.creator}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
