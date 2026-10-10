import { NextRequest } from 'next/server';
import { 
  getProposalsDAL, saveProposalDAL, 
  getAlumniDAL, saveAlumniDAL, 
  getMutationsDAL, saveMutationDAL,
  getStudentsDAL, saveStudentDAL, deleteStudentDAL
} from '@/lib/dal/students-dal';
import { saveStudentEnrollmentDAL } from '@/lib/dal/academic-year-dal';
import { StudentPromotionProposalSchema, StudentMutationRecordSchema, AlumniRecordSchema } from '@/lib/validations/student-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') || 'proposals';
    const role = auth.session?.role;
    const assignedClass = auth.session?.assignedClass;

    if (type === 'alumni') {
      if (role !== 'superuser') {
        return apiError('Akses direktori alumni hanya diperuntukkan bagi superuser.', undefined, 403);
      }
      const data = await getAlumniDAL();
      return apiSuccess(data);
    }

    if (type === 'mutations') {
      const data = await getMutationsDAL();
      if (role === 'superuser') {
        return apiSuccess(data);
      }
      if (role === 'guru_kelas') {
        const filtered = data.filter((m) => m.kelasAsal === assignedClass);
        return apiSuccess(filtered);
      }
      return apiError('Peran Anda tidak memiliki izin untuk melihat riwayat mutasi siswa.', undefined, 403);
    }

    // Proposals
    const data = await getProposalsDAL();
    if (role === 'superuser') {
      return apiSuccess(data);
    }
    if (role === 'guru_kelas') {
      const filtered = data.filter(
        (p) => p.fromClass === assignedClass || p.submittedByUid === auth.session?.uid
      );
      return apiSuccess(filtered);
    }

    return apiError('Peran Anda tidak memiliki izin untuk melihat usulan rombel.', undefined, 403);
  } catch (err) {
    return apiError('Gagal memuat data promosi siswa.', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const body = await request.json();
    const action = body.action;

    // Superuser-only critical actions
    if (['approve_proposal', 'reject_proposal', 'graduate_batch'].includes(action)) {
      if (auth.session?.role !== 'superuser') {
        return apiError(`Aksi '${action}' memerlukan wewenang superuser.`, undefined, 403);
      }
    }

    if (action === 'submit_proposal') {
      if (auth.session?.role !== 'superuser' && auth.session?.role !== 'guru_kelas') {
        return apiError('Hanya guru kelas atau superuser yang berwenang mengajukan usulan rombel.', undefined, 403);
      }
      const parsed = StudentPromotionProposalSchema.safeParse(body.proposal);
      if (!parsed.success) {
        return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
      }
      await saveProposalDAL(parsed.data);
      return apiSuccess(parsed.data);
    }

    if (action === 'approve_proposal') {
      const { proposalId, reviewerName } = body;
      const proposals = await getProposalsDAL();
      const proposal = proposals.find(p => p.id === proposalId);
      if (!proposal) {
        return apiError('Proposal tidak ditemukan.', undefined, 404);
      }

      proposal.status = 'approved';
      proposal.reviewedBy = reviewerName;
      proposal.reviewedAt = new Date().toISOString();
      await saveProposalDAL(proposal);

      // Mutate student classes in target academic year and archive permanent enrollment history
      for (const item of proposal.students) {
        const currentStudents = await getStudentsDAL(proposal.fromClass, proposal.sourceAcademicYear);
        const st = currentStudents[item.nisn];
        if (st) {
          // Record historical enrollment for completed academic year
          await saveStudentEnrollmentDAL({
            enrollmentId: `ENR_${st.NISN}_${proposal.sourceAcademicYear.replace(/\//g, '_')}`,
            studentNisn: st.NISN,
            studentName: st['Nama Lengkap'],
            academicYear: proposal.sourceAcademicYear,
            classId: proposal.fromClass,
            status: proposal.proposalType === 'graduation' ? 'lulus' : 'naik_kelas',
            enrolledAt: proposal.submittedAt || new Date().toISOString(),
            completedAt: new Date().toISOString(),
            notes: `Dipromosikan ke kelas ${item.targetClass} untuk TA ${proposal.targetAcademicYear}`,
            version: 1
          }).catch((err) => console.warn('[Promotions] Failed to archive enrollment history:', err));

          if (item.targetClass === 'PJOK') continue;
          const movedStudent = { ...st, Kelas: item.targetClass, version: (st.version || 0) + 1 };
          await saveStudentDAL(movedStudent, proposal.targetAcademicYear);
        }
      }

      return apiSuccess(proposal);
    }

    if (action === 'reject_proposal') {
      const { proposalId, reviewerName, notes } = body;
      const proposals = await getProposalsDAL();
      const proposal = proposals.find(p => p.id === proposalId);
      if (!proposal) {
        return apiError('Proposal tidak ditemukan.', undefined, 404);
      }

      proposal.status = 'rejected';
      proposal.reviewedBy = reviewerName;
      proposal.reviewedAt = new Date().toISOString();
      proposal.notes = notes || '';
      await saveProposalDAL(proposal);
      return apiSuccess(proposal);
    }

    if (action === 'mutate_student') {
      if (auth.session?.role !== 'superuser' && auth.session?.role !== 'guru_kelas') {
        return apiError('Hanya guru kelas atau superuser yang berwenang mencatat mutasi siswa.', undefined, 403);
      }
      const parsed = StudentMutationRecordSchema.safeParse(body.record);
      if (!parsed.success) {
        return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
      }
      await saveMutationDAL(parsed.data);

      // Record permanent historical enrollment for outgoing mutation
      await saveStudentEnrollmentDAL({
        enrollmentId: `ENR_${parsed.data.nisn}_${parsed.data.tahunAjaran.replace(/\//g, '_')}`,
        studentNisn: parsed.data.nisn,
        studentName: parsed.data.namaLengkap,
        academicYear: parsed.data.tahunAjaran,
        classId: parsed.data.kelasAsal,
        status: 'mutasi_keluar',
        enrolledAt: parsed.data.tanggalMutasi,
        completedAt: new Date().toISOString(),
        notes: `Mutasi keluar: ${parsed.data.alasan}${parsed.data.sekolahTujuan ? ` (Tujuan: ${parsed.data.sekolahTujuan})` : ''}`,
        version: 1
      }).catch((err) => console.warn('[Promotions] Failed to record mutation enrollment history:', err));

      await deleteStudentDAL(parsed.data.nisn, parsed.data.kelasAsal, parsed.data.tahunAjaran);
      return apiSuccess(parsed.data);
    }

    if (action === 'graduate_batch') {
      const { classId, academicYear, processorName, notes } = body;
      const students = await getStudentsDAL(classId, academicYear);
      const studentList = Object.values(students);

      for (const st of studentList) {
        const alumniRecord = {
          id: `ALU_${st.NISN}_${Date.now()}`,
          nisn: st.NISN,
          namaLengkap: st['Nama Lengkap'],
          kelasTerakhir: classId,
          tahunLulus: academicYear,
          tanggalLulus: new Date().toISOString().split('T')[0],
          diprosesOleh: processorName,
          keterangan: notes || 'Lulus otomatis via promosi superuser'
        };
        const parsed = AlumniRecordSchema.safeParse(alumniRecord);
        if (parsed.success) {
          await saveAlumniDAL(parsed.data);
        }

        // Record permanent historical enrollment for graduated student
        await saveStudentEnrollmentDAL({
          enrollmentId: `ENR_${st.NISN}_${academicYear.replace(/\//g, '_')}`,
          studentNisn: st.NISN,
          studentName: st['Nama Lengkap'],
          academicYear,
          classId,
          status: 'lulus',
          enrolledAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          notes: notes || 'Lulus otomatis via kelulusan batch superuser',
          version: 1
        }).catch((err) => console.warn('[Promotions] Failed to record graduation enrollment history:', err));

        await deleteStudentDAL(st.NISN, classId, academicYear);
      }

      return apiSuccess({ count: studentList.length });
    }

    return apiError(`Action '${action}' tidak dikenal.`, undefined, 400);
  } catch (err) {
    return apiError('Gagal memproses aksi siswa.', err);
  }
}
