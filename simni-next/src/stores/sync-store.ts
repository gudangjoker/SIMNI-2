import { create } from 'zustand';

export type SyncHealth = 'loading' | 'ready' | 'partial' | 'degraded' | 'failed';

export interface SyncQueueCounts {
  pending: number;
  failed: number;
  conflict: number;
  authRequired: number;
}

export interface SyncState {
  health: SyncHealth;
  isConnected: boolean;
  lastSyncedAt: string | null;
  activeListenersCount: number;
  errorMessage: string | null;

  // Offline mutation queue metrics
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  authRequiredCount: number;
  isSyncing: boolean;

  setHealth: (health: SyncHealth) => void;
  setIsConnected: (connected: boolean) => void;
  setLastSyncedAt: (timestamp: string) => void;
  incrementListeners: () => void;
  decrementListeners: () => void;
  setErrorMessage: (msg: string | null) => void;
  setQueueCounts: (counts: SyncQueueCounts) => void;
  setIsSyncing: (isSyncing: boolean) => void;
}

export const useSyncStore = create<SyncState>((set) => ({
  health: 'loading',
  isConnected: true,
  lastSyncedAt: null,
  activeListenersCount: 0,
  errorMessage: null,

  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  authRequiredCount: 0,
  isSyncing: false,

  setHealth: (health) => set({ health }),
  setIsConnected: (isConnected) => set({ isConnected }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
  incrementListeners: () => set((state) => ({ activeListenersCount: state.activeListenersCount + 1 })),
  decrementListeners: () => set((state) => ({ activeListenersCount: Math.max(0, state.activeListenersCount - 1) })),
  setErrorMessage: (errorMessage) => set({ errorMessage }),
  setQueueCounts: (counts) => set({
    pendingCount: counts.pending,
    failedCount: counts.failed,
    conflictCount: counts.conflict,
    authRequiredCount: counts.authRequired
  }),
  setIsSyncing: (isSyncing) => set({ isSyncing })
}));

