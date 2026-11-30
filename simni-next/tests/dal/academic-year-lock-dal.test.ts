import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const metadataRefGet = vi.fn();

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: () => ({
    adminDatabase: {
      ref: (path: string) => ({ path, get: metadataRefGet }),
    },
    adminAuth: {},
    adminApp: {},
  }),
}));

const METADATA_PATH = 'workspaces/ws_admin/academicYearsMetadata';

function snapshot(value: unknown) {
  return {
    exists: () => value !== null && value !== undefined,
    val: () => value,
  };
}

async function loadDal() {
  vi.resetModules();
  return await import('@/lib/dal/academic-year-dal');
}

describe('isAcademicYearLocked — sumber kebenaran RTDB (tests/dal/academic-year-lock-dal.test.ts)', () => {
  const originalKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    metadataRefGet.mockReset();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = 'test-service-account';
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    } else {
      process.env.FIREBASE_SERVICE_ACCOUNT_KEY = originalKey;
    }
  });

  it('1. pembacaan RTDB gagal -> melempar DalError READ_FAILED (tidak dianggap terbuka)', async () => {
    metadataRefGet.mockRejectedValueOnce(new Error('Koneksi RTDB terputus'));
    const dal = await loadDal();

    await expect(dal.isAcademicYearLocked('2023-2024')).rejects.toMatchObject({
      name: 'DalError',
      code: 'READ_FAILED',
      path: METADATA_PATH,
    });
  });

  it('2. assertWritableAcademicYear meneruskan DalError untuk guru (bukan 403)', async () => {
    metadataRefGet.mockRejectedValueOnce(new Error('Timeout RTDB'));
    const dal = await loadDal();

    await expect(dal.assertWritableAcademicYear('2023-2024', 'guru_kelas')).rejects.toMatchObject({
      name: 'DalError',
      code: 'READ_FAILED',
    });
  });

  it('3. superuser tetap lolos walau pembacaan RTDB gagal', async () => {
    metadataRefGet.mockRejectedValueOnce(new Error('Koneksi RTDB terputus'));
    const dal = await loadDal();

    await expect(dal.assertWritableAcademicYear('2023-2024', 'superuser')).resolves.toBeUndefined();
    expect(metadataRefGet).not.toHaveBeenCalled();
  });

  it('4. cache "terkunci" tidak mengalahkan database yang menyatakan terbuka', async () => {
    metadataRefGet.mockResolvedValueOnce(
      snapshot({ AY_2026: { id: 'AY_2026', name: '2026-2027', isLocked: false, status: 'active' } })
    );
    const dal = await loadDal();
    dal.markAcademicYearLockedInMemory('2026-2027', true);

    await expect(dal.isAcademicYearLocked('2026-2027')).resolves.toBe(false);
    expect(metadataRefGet).toHaveBeenCalledTimes(1);
  });

  it('5. cache "terbuka" tidak mengalahkan database yang menyatakan terkunci', async () => {
    metadataRefGet.mockResolvedValueOnce(
      snapshot({ AY_2023: { id: 'AY_2023', name: '2023-2024', isLocked: true, status: 'closed' } })
    );
    const dal = await loadDal();
    dal.markAcademicYearLockedInMemory('2023-2024', false);

    await expect(dal.isAcademicYearLocked('2023-2024')).resolves.toBe(true);
  });

  it('6. tahun tidak ada di database -> memakai cache memori seperti sebelumnya', async () => {
    metadataRefGet.mockResolvedValueOnce(snapshot({}));
    const dal = await loadDal();
    dal.markAcademicYearLockedInMemory('2024-2025', true);

    await expect(dal.isAcademicYearLocked('2024-2025')).resolves.toBe(true);
  });

  it('7. tahun tidak ada di database dan cache -> memakai default academic years', async () => {
    metadataRefGet.mockResolvedValueOnce(snapshot(null));
    const dal = await loadDal();

    await expect(dal.isAcademicYearLocked('2023-2024')).resolves.toBe(true);
    await expect(dal.isAcademicYearLocked('2026-2027')).resolves.toBe(false);
  });
});
