'use client';

import { useEffect } from 'react';
import { ref, onValue, Unsubscribe, get } from 'firebase/database';
import { getFirebaseClient } from '@/lib/firebase/client';
import { resolveDatabasePath } from '@/lib/firebase/paths';
import { useAppStore, AppState } from '@/stores/app-store';
import { useSyncStore } from '@/stores/sync-store';
import { loadOfflineSnapshot, saveOfflineSnapshot } from '@/lib/cache/offline-cache';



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
  const currentUser = useAppStore((state) => state.currentUser);
  const setCollection = useAppStore((state) => state.setCollection);

  const setHealth = useSyncStore((state) => state.setHealth);
  const setIsConnected = useSyncStore((state) => state.setIsConnected);
  const setLastSyncedAt = useSyncStore((state) => state.setLastSyncedAt);
  const setErrorMessage = useSyncStore((state) => state.setErrorMessage);

  const userRole = currentUser?.role;

  useEffect(() => {
    let cancelled = false;
    const loadedNodes = new Set<string>();
    const liveLoadedNodes = new Set<string>();

    // Filter nodes based on role permissions to prevent PERMISSION_DENIED on restricted nodes (e.g., Catatan, LPS)
    const allowedNodes = NODES.filter(({ key }) => {
      if (userRole === 'guru_mapel') {
        return key !== 'catatan' && key !== 'lpsTemplates' && key !== 'lpsReports';
      }
      if (userRole === 'operator') {
        return (
          key !== 'catatan' &&
          key !== 'lpsTemplates' &&
          key !== 'lpsReports' &&
          key !== 'mapelTP' &&
          key !== 'nilaiTP' &&
          key !== 'jurnal'
        );
      }
      return true;
    });

    // 1. FAST LOCAL HYDRATION VIA INDEXEDDB (0 network egress, instant render)
    allowedNodes.forEach(async ({ key, logical }) => {
      const cacheKey = `${academicYear}_${activeKelas}_${logical}`;
      try {
        const cachedData = await loadOfflineSnapshot<Record<string, unknown>>(cacheKey);
        if (cachedData && !cancelled && !liveLoadedNodes.has(key)) {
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
      if (cancelled) return;
      const connected = !!snap.val();
      setIsConnected(connected);
      if (!connected) setHealth('degraded');
    });
    unsubs.push(unsubConn);

    setHealth('loading');

    // 3. TARGETED / STALE-WHILE-REVALIDATE LISTENING (Preserves Free Tier Quota)
    allowedNodes.forEach(({ key, logical, isHeavyOrInfrequent }) => {
      try {
        const physical = resolveDatabasePath(logical, activeKelas, academicYear);
        const nodeRef = ref(database, physical);

        if (isHeavyOrInfrequent) {
          // Heavy nodes (Nilai_TP, LPS/Reports, Dokumen): One-shot GET on class change
          // to eliminate multi-megabyte listener push loops on every keystroke
          get(nodeRef)
            .then((snapshot) => {
              if (cancelled) return;
              liveLoadedNodes.add(key);
              const data = snapshot.val() || {};
              applyCollectionData(setCollection, key, data);
              const cacheKey = `${academicYear}_${activeKelas}_${logical}`;
              void saveOfflineSnapshot(cacheKey, data);

              loadedNodes.add(key);
              setLastSyncedAt(new Date().toISOString());
              if (loadedNodes.size >= allowedNodes.length) setHealth('ready');
            })
            .catch((err: unknown) => {
              if (cancelled) return;
              console.warn(`[Sync] One-time fetch fallback on [${key}]:`, err);
              const errMsg = err instanceof Error ? err.message : String(err);
              if (
                errMsg.includes('PERMISSION_DENIED') ||
                (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'PERMISSION_DENIED')
              ) {
                setHealth('failed');
                setErrorMessage(`Akses ditolak: Anda tidak memiliki izin untuk membaca data kelas ${activeKelas}.`);
              }
            });
        } else {
          // Lightweight operational nodes (Students, Presensi, Pengaturan): Listen to updates
          const unsub = onValue(
            nodeRef,
            (snapshot) => {
              if (cancelled) return;
              liveLoadedNodes.add(key);
              const data = snapshot.val() || {};
              applyCollectionData(setCollection, key, data);

              // Persist fresh copy to IndexedDB
              const cacheKey = `${academicYear}_${activeKelas}_${logical}`;
              void saveOfflineSnapshot(cacheKey, data);

              loadedNodes.add(key);
              setLastSyncedAt(new Date().toISOString());
              if (loadedNodes.size >= allowedNodes.length) setHealth('ready');
            },
            (error) => {
              if (cancelled) return;
              console.warn(`[Sync] Listener error on [${key}]:`, error);
              const errMsg = error?.message || '';
              if (
                errMsg.includes('PERMISSION_DENIED') ||
                (error as unknown as { code?: string })?.code === 'PERMISSION_DENIED'
              ) {
                setHealth('failed');
                setErrorMessage(`Akses ditolak: Anda tidak memiliki izin untuk memantau data kelas ${activeKelas}.`);
              } else {
                setHealth('partial');
              }
            }
          );
          unsubs.push(unsub);
        }
      } catch (err) {
        console.error(`[Sync] Path error on [${key}]:`, err);
      }
    });

    // 4. Sync Administrative Collections (Accounts, Proposals, Alumni, Mutations) via authenticated Zero-Trust APIs
    // (administrativeOperations/* is locked to .read: false in RTDB rules; browser must read via server APIs)
    if (process.env.NODE_ENV !== 'test' && userRole) {
      const controller = new AbortController();
      const fetchAdminCollection = async <T,>(url: string): Promise<T | null> => {
        try {
          const res = await fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal });
          if (!res.ok) return null;
          const json = (await res.json()) as { success?: boolean; data?: T };
          return json.success && json.data !== undefined ? json.data : null;
        } catch {
          return null;
        }
      };

      void (async () => {
        const accountsData = await fetchAdminCollection<AppState['accounts']>('/api/accounts');
        if (!cancelled && Array.isArray(accountsData) && accountsData.length > 0) {
          useAppStore.getState().setAccounts(accountsData);
        }

        if (userRole === 'superuser' || userRole === 'kepala_sekolah' || userRole === 'operator' || userRole === 'guru_kelas') {
          const [proposalsData, mutationsData] = await Promise.all([
            fetchAdminCollection<AppState['proposals']>('/api/students/promotions?type=proposals'),
            fetchAdminCollection<AppState['mutations']>('/api/students/promotions?type=mutations')
          ]);
          if (!cancelled && Array.isArray(proposalsData)) {
            useAppStore.setState({ proposals: proposalsData });
          }
          if (!cancelled && Array.isArray(mutationsData)) {
            useAppStore.setState({ mutations: mutationsData });
          }
        }

        if (userRole === 'superuser' || userRole === 'kepala_sekolah' || userRole === 'operator') {
          const alumniData = await fetchAdminCollection<AppState['alumni']>('/api/students/promotions?type=alumni');
          if (!cancelled && Array.isArray(alumniData)) {
            useAppStore.setState({ alumni: alumniData });
          }
        }
      })();

      unsubs.push(() => controller.abort());
    }

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeKelas, academicYear, userRole, setCollection, setHealth, setIsConnected, setLastSyncedAt, setErrorMessage]);
}
