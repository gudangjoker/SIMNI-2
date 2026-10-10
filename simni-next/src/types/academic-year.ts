export type AcademicYearStatus = 'draft' | 'active' | 'closed' | 'archived';
export type AcademicYearSemester = 1 | 2;

export interface AcademicYear {
  id: string; // e.g. "AY_2024_2025" or "2024_2025"
  name: string; // e.g. "2024/2025"
  semester: AcademicYearSemester;
  status: AcademicYearStatus;
  isLocked: boolean;
  startDate: string; // ISO 8601 Date "YYYY-MM-DD"
  endDate: string; // ISO 8601 Date "YYYY-MM-DD"
  version: number;
  createdAt: string; // ISO 8601 Timestamp
  updatedAt: string; // ISO 8601 Timestamp
  closedAt?: string;
  archivedAt?: string;
  notes?: string;
}

export interface AcademicYearSummary {
  id: string;
  name: string;
  semester: AcademicYearSemester;
  status: AcademicYearStatus;
  isLocked: boolean;
  totalStudents: number;
  totalClasses: number;
}
