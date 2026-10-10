'use client';

import { useEffect, useRef } from 'react';
import { ref, onValue, Unsubscribe, get } from 'firebase/database';
import { getFirebaseClient } from '@/lib/firebase/client';
import { resolveDatabasePath } from '@/lib/firebase/paths';
import { useAppStore, AppState } from '@/stores/app-store';
import { useSyncStore } from '@/stores/sync-store';
import { Student } from '@/types/student';
import { LearningObjective } from '@/types/grade';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '@/lib/cache/offline-cache';

const IS_MOCK = process.env.NEXT_PUBLIC_MOCK_DATABASE === 'true';

const MOCK_STUDENTS: Record<string, Student> = {
  '0123456781': { ID_Siswa: 'SISWA_01', NISN: '0123456781', 'Nama Lengkap': 'Ahmad Fauzan Pratama', Panggilan: 'Fauzan', Kelas: '1A', Kelompok: 'Kelompok Abu Bakar' },
  '0123456782': { ID_Siswa: 'SISWA_02', NISN: '0123456782', 'Nama Lengkap': 'Aisyah Putri Azzahra', Panggilan: 'Aisyah', Kelas: '1A', Kelompok: 'Kelompok Khadijah' },
  '0123456783': { ID_Siswa: 'SISWA_03', NISN: '0123456783', 'Nama Lengkap': 'Bilal Al-Ghifari', Panggilan: 'Bilal', Kelas: '1A', Kelompok: 'Kelompok Abu Bakar' },
  '0123456784': { ID_Siswa: 'SISWA_04', NISN: '0123456784', 'Nama Lengkap': 'Fathimah Nurul Izzah', Panggilan: 'Izzah', Kelas: '1A', Kelompok: 'Kelompok Khadijah' },
  '0123456785': { ID_Siswa: 'SISWA_05', NISN: '0123456785', 'Nama Lengkap': 'Muhammad Rayhan Pratama', Panggilan: 'Rayhan', Kelas: '1A', Kelompok: 'Kelompok Umar' },
  '0133456701': { ID_Siswa: 'SISWA_3A_01', NISN: '0133456701', 'Nama Lengkap': 'Athallah Hafiz Ramdani', Panggilan: 'Athallah', Kelas: '3A', Kelompok: 'Kelompok Shiddiq' },
  '0133456702': { ID_Siswa: 'SISWA_3A_02', NISN: '0133456702', 'Nama Lengkap': 'Ayken Rayhan Razzad', Panggilan: 'Ayken', Kelas: '3A', Kelompok: 'Kelompok Amanah' },
  '0133456703': { ID_Siswa: 'SISWA_3A_03', NISN: '0133456703', 'Nama Lengkap': 'Danu Sena Adji', Panggilan: 'Danu', Kelas: '3A', Kelompok: 'Kelompok Fathonah' },
  '0133456704': { ID_Siswa: 'SISWA_3A_04', NISN: '0133456704', 'Nama Lengkap': 'Hakam Irhab Munib', Panggilan: 'Hakam', Kelas: '3A', Kelompok: 'Kelompok Tabligh' },
  '0133456705': { ID_Siswa: 'SISWA_3A_05', NISN: '0133456705', 'Nama Lengkap': 'Mouri Glazy Atreya', Panggilan: 'Mouri', Kelas: '3A', Kelompok: 'Kelompok Shiddiq' },
  '0133456706': { ID_Siswa: 'SISWA_3A_06', NISN: '0133456706', 'Nama Lengkap': 'Raden Anaking Muhammad Jaluna Firmansyah', Panggilan: 'Jaluna', Kelas: '3A', Kelompok: 'Kelompok Amanah' },
  '0133456707': { ID_Siswa: 'SISWA_3A_07', NISN: '0133456707', 'Nama Lengkap': 'Shakila Karaputri Prabowo', Panggilan: 'Shakila', Kelas: '3A', Kelompok: 'Kelompok Khadijah' },
};

const MOCK_TP: Record<string, LearningObjective> = {
  'TP_01': { ID_mapel: 'TP_01', kode_tp: 'MAT-1.1', mapel: 'Matematika', bab: 'Bab 1', semester: '1', deskripsi: 'Mengenal bilangan cacah 1 sampai 20 dan nilai tempatnya.' },
  'TP_02': { ID_mapel: 'TP_02', kode_tp: 'BIN-1.1', mapel: 'Bahasa Indonesia', bab: 'Bab 1', semester: '1', deskripsi: 'Menirukan bunyi huruf dan membaca kata sederhana dengan lancar.' },
  'TP_03': { ID_mapel: 'TP_03', kode_tp: 'PAI-1.1', mapel: 'Pendidikan Agama Islam', bab: 'Bab 1', semester: '1', deskripsi: 'Mengenal rukun Islam dan menghafal Surah Al-Fatihah dengan benar.' },
};

type CollectionKey = keyof Pick<
  AppState,
  | 'students'
  | 'presensi'
  | 'mapelTP'
  | 'nilaiTP'
  | 'catatan'
  | 'jurnal'
  | 'jadwal'
  | 'dokumen'
  | 'lpsTemplates'
  | 'lpsReports'
  | 'pengaturan'
>;

interface NodeDefinition {
  key: CollectionKey;
  logical: string;
  isHeavyOrInfrequent?: boolean;
}

const NODES: NodeDefinition[] = [
  { key: 'students', logical: 'Siswa' },
  { key: 'presensi', logical: 'Presensi' },
  { key: 'mapelTP', logical: 'Mapel_TP' },
  { key: 'nilaiTP', logical: 'Nilai_TP', isHeavyOrInfrequent: true },
  { key: 'catatan', logical: 'Catatan' },
  { key: 'jurnal', logical: 'Jurnal' },
  { key: 'jadwal', logical: 'Jadwal' },
  { key: 'dokumen', logical: 'Dokumen', isHeavyOrInfrequent: true },
  { key: 'lpsTemplates', logical: 'LPS/Templates', isHeavyOrInfrequent: true },
  { key: 'lpsReports', logical: 'LPS/Reports', isHeavyOrInfrequent: true },
  { key: 'pengaturan', logical: 'Pengaturan/Identitas' }
];

function applyCollectionData(
  setCollection: <K extends CollectionKey>(key: K, data: AppState[K]) => void,
  key: CollectionKey,
  data: unknown
) {
  switch (key) {
    case 'students':
      setCollection('students', (data || {}) as AppState['students']);
      break;
    case 'presensi':
      setCollection('presensi', (data || {}) as AppState['presensi']);
      break;
    case 'mapelTP':
      setCollection('mapelTP', (data || {}) as AppState['mapelTP']);
      break;
    case 'nilaiTP':
      setCollection('nilaiTP', (data || {}) as AppState['nilaiTP']);
      break;
    case 'catatan':
      setCollection('catatan', (data || {}) as AppState['catatan']);
      break;
    case 'jurnal':
      setCollection('jurnal', (data || {}) as AppState['jurnal']);
      break;
    case 'jadwal':
      setCollection('jadwal', (data || {}) as AppState['jadwal']);
      break;
    case 'dokumen':
      setCollection('dokumen', (data || {}) as AppState['dokumen']);
      break;
    case 'lpsTemplates':
      setCollection('lpsTemplates', (data || {}) as AppState['lpsTemplates']);
      break;
    case 'lpsReports':
      setCollection('lpsReports', (data || {}) as AppState['lpsReports']);
      break;
    case 'pengaturan':
      setCollection('pengaturan', (data || {}) as AppState['pengaturan']);
      break;
  }
}

export function useFirebaseSync() {
  const activeKelas = useAppStore((state) => state.activeKelas);
  const academicYear = useAppStore((state) => state.academicYear);
  const setCollection = useAppStore((state) => state.setCollection);

  const setHealth = useSyncStore((state) => state.setHealth);
  const setIsConnected = useSyncStore((state) => state.setIsConnected);
  const setLastSyncedAt = useSyncStore((state) => state.setLastSyncedAt);

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;

    // Sandbox / Mock mode
    if (IS_MOCK) {
      setHealth('ready');
      setIsConnected(true);
      setLastSyncedAt(new Date().toISOString());
      setCollection('students', MOCK_STUDENTS);
      setCollection('mapelTP', MOCK_TP);
      return;
    }

    // 1. FAST LOCAL HYDRATION VIA INDEXEDDB (0 network egress, instant render)
    NODES.forEach(async ({ key, logical }) => {
      const cacheKey = `${academicYear}_${activeKelas}_${logical}`;
      try {
        const cachedData = await loadOfflineSnapshot<Record<string, unknown>>(cacheKey);
        if (cachedData && isMountedRef.current) {
          applyCollectionData(setCollection, key, cachedData);
        }
      } catch (cacheErr) {
        console.warn(`[Sync] Gagal membaca snapshot lokal [${key}]:`, cacheErr);
      }
    });

    const { database } = getFirebaseClient();
    const unsubs: Unsubscribe[] = [];

    // 2. Connection Monitor
    const connectedRef = ref(database, '.info/connected');
    const unsubConn = onValue(connectedRef, (snap) => {
      const connected = !!snap.val();
      setIsConnected(connected);
      if (!connected) setHealth('degraded');
    });
    unsubs.push(unsubConn);

    setHealth('loading');
    let loadedCount = 0;

    // 3. TARGETED / STALE-WHILE-REVALIDATE LISTENING (Preserves Free Tier Quota)
    NODES.forEach(({ key, logical, isHeavyOrInfrequent }) => {
      try {
        const physical = resolveDatabasePath(logical, activeKelas, academicYear);
        const nodeRef = ref(database, physical);

        if (isHeavyOrInfrequent) {
          // Heavy nodes (Nilai_TP, LPS/Reports, Dokumen): One-shot GET on class change
          // to eliminate multi-megabyte listener push loops on every keystroke
          get(nodeRef)
            .then((snapshot) => {
              if (!isMountedRef.current) return;
              const data = snapshot.val() || {};
              applyCollectionData(setCollection, key, data);
              const cacheKey = `${academicYear}_${activeKelas}_${logical}`;
              void saveOfflineSnapshot(cacheKey, data);

              loadedCount++;
              setLastSyncedAt(new Date().toISOString());
              if (loadedCount >= NODES.length) setHealth('ready');
            })
            .catch((err) => {
              console.warn(`[Sync] One-time fetch fallback on [${key}]:`, err);
            });
        } else {
          // Lightweight operational nodes (Students, Presensi, Pengaturan): Listen to updates
          const unsub = onValue(
            nodeRef,
            (snapshot) => {
              if (!isMountedRef.current) return;
              const data = snapshot.val() || {};
              applyCollectionData(setCollection, key, data);

              // Persist fresh copy to IndexedDB
              const cacheKey = `${academicYear}_${activeKelas}_${logical}`;
              void saveOfflineSnapshot(cacheKey, data);

              loadedCount++;
              setLastSyncedAt(new Date().toISOString());
              if (loadedCount >= NODES.length) setHealth('ready');
            },
            (error) => {
              console.warn(`[Sync] Listener error on [${key}]:`, error);
              setHealth('partial');
            }
          );
          unsubs.push(unsub);
        }
      } catch (err) {
        console.error(`[Sync] Path error on [${key}]:`, err);
      }
    });

    return () => {
      isMountedRef.current = false;
      unsubs.forEach((u) => u());
    };
  }, [activeKelas, academicYear, setCollection, setHealth, setIsConnected, setLastSyncedAt]);
}
