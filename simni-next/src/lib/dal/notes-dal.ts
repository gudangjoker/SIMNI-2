import 'server-only';
import { dalGet, dalSet, dalRemove } from './core';
import { ClassId } from '@/types/auth';
import { Note } from '@/types/note';

export async function getNotesDAL(classId: ClassId, academicYear: string): Promise<Record<string, Note>> {
  const data = await dalGet<Record<string, Note>>('Catatan', classId, academicYear);
  return data || {};
}

export async function saveNoteDAL(note: Note, academicYear: string): Promise<boolean> {
  const key = `${note.Tanggal}_${note.NISN}`;
  return await dalSet(`Catatan/${key}`, note, note.Kelas, academicYear);
}

export async function deleteNoteDAL(noteKey: string, classId: ClassId, academicYear: string): Promise<boolean> {
  return await dalRemove(`Catatan/${noteKey}`, classId, academicYear);
}
