import 'server-only';
import { dalGet, dalSet } from './core';
import { ClassId } from '@/types/auth';
import { JournalEntry, ScheduleSlot } from '@/types/journal';

export async function getJournalEntriesDAL(classId: ClassId, academicYear: string): Promise<Record<string, JournalEntry>> {
  const data = await dalGet<Record<string, JournalEntry>>('Jurnal', classId, academicYear);
  return data || {};
}

export async function saveJournalEntryDAL(entry: JournalEntry, academicYear: string): Promise<boolean> {
  const entries = await getJournalEntriesDAL(entry.Kelas, academicYear);
  const key = `${entry.Tanggal}_${entry.Jam_Ke}_${entry.Mapel}`;
  entries[key] = entry;
  return await dalSet('Jurnal', entries, entry.Kelas, academicYear);
}

export async function getScheduleDAL(classId: ClassId, academicYear: string): Promise<Record<string, ScheduleSlot>> {
  const data = await dalGet<Record<string, ScheduleSlot>>('Jadwal', classId, academicYear);
  return data || {};
}

export async function saveScheduleDAL(schedule: Record<string, ScheduleSlot>, classId: ClassId, academicYear: string): Promise<boolean> {
  return await dalSet('Jadwal', schedule, classId, academicYear);
}
