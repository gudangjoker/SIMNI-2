import 'server-only';
import { dalGet, dalSet } from './core';
import { ClassId } from '@/types/auth';
import { LPSTemplate, LPSReport } from '@/types/lps';

export async function getLPSTemplatesDAL(classId: ClassId, academicYear: string): Promise<Record<string, LPSTemplate>> {
  const data = await dalGet<Record<string, LPSTemplate>>('LPS/Templates', classId, academicYear);
  return data || {};
}

export async function saveLPSTemplateDAL(template: LPSTemplate, classId: ClassId, academicYear: string): Promise<boolean> {
  const templates = await getLPSTemplatesDAL(classId, academicYear);
  const key = `${template.reportType}_v${template.templateVersion}`;
  templates[key] = template;
  return await dalSet('LPS/Templates', templates, classId, academicYear);
}

export async function getLPSReportsDAL(classId: ClassId, academicYear: string): Promise<Record<string, LPSReport>> {
  const data = await dalGet<Record<string, LPSReport>>('LPS/Reports', classId, academicYear);
  return data || {};
}

export async function saveLPSReportDAL(report: LPSReport, classId: ClassId, academicYear: string): Promise<boolean> {
  const reports = await getLPSReportsDAL(classId, academicYear);
  reports[report.id] = report;
  return await dalSet('LPS/Reports', reports, classId, academicYear);
}
