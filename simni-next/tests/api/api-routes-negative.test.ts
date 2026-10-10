import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';

// Import route handlers
import { GET as getAccounts, POST as postAccounts } from '@/app/api/accounts/route';
import { GET as getAcademicYears, POST as postAcademicYears } from '@/app/api/academic-years/route';
import { POST as postAdminOperations } from '@/app/api/admin/operations/route';
import { GET as getAuditLogs } from '@/app/api/admin/audit-logs/route';
import { GET as getStudents, POST as postStudents } from '@/app/api/students/route';
import { GET as getPromotions, POST as postPromotions } from '@/app/api/students/promotions/route';
import { GET as getGrades, POST as postGrades } from '@/app/api/grades/route';
import { GET as getJournal, POST as postJournal } from '@/app/api/journal/route';
import { GET as getNotes, POST as postNotes } from '@/app/api/notes/route';
import { GET as getLps, POST as postLps } from '@/app/api/lps/route';
import { GET as getSettings, POST as postSettings } from '@/app/api/settings/route';
import { POST as postCloudinarySign } from '@/app/api/cloudinary/sign/route';
import { POST as postExportExcel } from '@/app/api/export/excel/route';

vi.mock('next/headers', () => ({
  cookies: vi.fn(),
}));

describe('API Routes Negative Authorization Defense (tests/api/api-routes-negative.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: Tanpa cookie sesi (unauthenticated)
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as Awaited<ReturnType<typeof cookies>>);
  });

  it('1. GET /api/accounts: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/accounts');
    const res = await getAccounts(req);
    expect(res.status).toBe(401);
  });

  it('2. POST /api/accounts: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/accounts', {
      method: 'POST',
      body: JSON.stringify({ name: 'Test' }),
    });
    const res = await postAccounts(req);
    expect(res.status).toBe(401);
  });

  it('3. GET /api/academic-years: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/academic-years');
    const res = await getAcademicYears(req);
    expect(res.status).toBe(401);
  });

  it('4. POST /api/academic-years: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/academic-years', {
      method: 'POST',
      body: JSON.stringify({ id: '2027-2028' }),
    });
    const res = await postAcademicYears(req);
    expect(res.status).toBe(401);
  });

  it('5. POST /api/admin/operations: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/operations', {
      method: 'POST',
      body: JSON.stringify({ action: 'sync_identity' }),
    });
    const res = await postAdminOperations(req);
    expect(res.status).toBe(401);
  });

  it('6. GET /api/admin/audit-logs: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/admin/audit-logs');
    const res = await getAuditLogs(req);
    expect(res.status).toBe(401);
  });

  it('7. GET /api/students: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/students?classId=1A&academicYear=2026-2027');
    const res = await getStudents(req);
    expect(res.status).toBe(401);
  });

  it('8. POST /api/students: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/students', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const res = await postStudents(req);
    expect(res.status).toBe(401);
  });

  it('9. GET & POST /api/students/promotions: Unauthenticated harus mengembalikan 401', async () => {
    const getReq = new NextRequest('http://localhost:3000/api/students/promotions');
    const resGet = await getPromotions(getReq);
    expect(resGet.status).toBe(401);

    const postReq = new NextRequest('http://localhost:3000/api/students/promotions', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const resPost = await postPromotions(postReq);
    expect(resPost.status).toBe(401);
  });

  it('10. GET & POST /api/grades: Unauthenticated harus mengembalikan 401', async () => {
    const reqGet = new NextRequest('http://localhost:3000/api/grades?classId=1A&academicYear=2026-2027');
    expect((await getGrades(reqGet)).status).toBe(401);

    const reqPost = new NextRequest('http://localhost:3000/api/grades', { method: 'POST', body: JSON.stringify({}) });
    expect((await postGrades(reqPost)).status).toBe(401);
  });

  it('11. GET & POST /api/journal: Unauthenticated harus mengembalikan 401', async () => {
    const reqGet = new NextRequest('http://localhost:3000/api/journal?classId=1A&academicYear=2026-2027');
    expect((await getJournal(reqGet)).status).toBe(401);

    const reqPost = new NextRequest('http://localhost:3000/api/journal', { method: 'POST', body: JSON.stringify({}) });
    expect((await postJournal(reqPost)).status).toBe(401);
  });

  it('12. GET & POST /api/notes: Unauthenticated harus mengembalikan 401', async () => {
    const reqGet = new NextRequest('http://localhost:3000/api/notes?classId=1A&academicYear=2026-2027');
    expect((await getNotes(reqGet)).status).toBe(401);

    const reqPost = new NextRequest('http://localhost:3000/api/notes', { method: 'POST', body: JSON.stringify({}) });
    expect((await postNotes(reqPost)).status).toBe(401);
  });

  it('13. GET & POST /api/lps: Unauthenticated harus mengembalikan 401', async () => {
    const reqGet = new NextRequest('http://localhost:3000/api/lps?classId=1A&academicYear=2026-2027');
    expect((await getLps(reqGet)).status).toBe(401);

    const reqPost = new NextRequest('http://localhost:3000/api/lps', { method: 'POST', body: JSON.stringify({}) });
    expect((await postLps(reqPost)).status).toBe(401);
  });

  it('14. GET & POST /api/settings: Unauthenticated harus mengembalikan 401', async () => {
    const reqGet = new NextRequest('http://localhost:3000/api/settings');
    expect((await getSettings(reqGet)).status).toBe(401);

    const reqPost = new NextRequest('http://localhost:3000/api/settings', { method: 'POST', body: JSON.stringify({}) });
    expect((await postSettings(reqPost)).status).toBe(401);
  });

  it('15. POST /api/cloudinary/sign: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/cloudinary/sign', { method: 'POST', body: JSON.stringify({}) });
    expect((await postCloudinarySign(req)).status).toBe(401);
  });

  it('16. POST /api/export/excel: Unauthenticated harus mengembalikan 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/export/excel', { method: 'POST', body: JSON.stringify({}) });
    expect((await postExportExcel(req)).status).toBe(401);
  });
});
