import 'server-only';
import { dalGet, dalSet } from './core';
import { ClassId } from '@/types/auth';
import { Note } from '@/types/note';

export async function getNotesDAL(classId: ClassId, academicYear: string): Promise<Record<string, Note>> {
  const data = await dalGet<Record<string, Note>>('Catatan', classId, academicYear);
  return data || {};
}

export async function saveNoteDAL(note: Note, academicYear: string): Promise<boolean> {
  const notes = await getNotesDAL(note.Kelas, academicYear);
  const key = `${note.Tanggal}_${note.NISN}`;
  notes[key] = note;
  return await dalSet('Catatan', notes, note.Kelas, academicYear);
}

export async function deleteNoteDAL(noteKey: string, classId: ClassId, academicYear: string): Promise<boolean> {
  const notes = await getNotesDAL(classId, academicYear);
  delete notes[noteKey];
  return await dalSet('Catatan', notes, classId, academicYear);
}
