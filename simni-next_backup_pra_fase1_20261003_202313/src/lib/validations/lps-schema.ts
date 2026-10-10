import { z } from 'zod';
import { StudentSchema } from './student-schema';

export const LPSTemplateAspectSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  criteria: z.array(z.string()).optional()
});

export const LPSTemplateSectionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  aspects: z.array(LPSTemplateAspectSchema)
});

export const LPSTemplateSchema = z.object({
  templateVersion: z.number().int().positive(),
  reportType: z.enum(['LPS', 'BLP']),
  sections: z.array(LPSTemplateSectionSchema).max(26, 'Maksimal 26 bagian')
});

export const LPSReportSchema = z.object({
  id: z.string().min(1),
  period: z.enum(['lps_mid_s1', 'blp_final_s1', 'lps_mid_s2', 'blp_final_s2']),
  status: z.enum(['draft', 'final']),
  hash: z.string().optional(),
  gregorianDate: z.string(),
  hijriDate: z.string(),
  templateSnapshot: LPSTemplateSchema,
  studentSnapshot: StudentSchema,
  evaluations: z.record(z.string(), z.union([z.string(), z.number()])),
  notes: z.object({
    waliKelas: z.string().optional(),
    guruPendamping: z.string().optional(),
    orangTua: z.string().optional()
  }).optional()
});

export type LPSTemplateInput = z.infer<typeof LPSTemplateSchema>;
export type LPSReportInput = z.infer<typeof LPSReportSchema>;
