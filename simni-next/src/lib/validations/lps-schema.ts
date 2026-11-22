import { z } from 'zod';
import { StudentSchema } from './student-schema';

export const LPSTemplateAspectSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(200),
  criteria: z.array(z.string().max(500)).max(20).optional()
});

export const LPSTemplateSectionSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(200),
  aspects: z.array(LPSTemplateAspectSchema).max(50)
});

export const LPSTemplateSchema = z.object({
  templateVersion: z.number().int().positive(),
  reportType: z.enum(['LPS', 'BLP']),
  sections: z.array(LPSTemplateSectionSchema).max(26, 'Maksimal 26 bagian')
});

export const LPSReportSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, 'ID laporan LPS tidak valid'),
  period: z.enum(['lps_mid_s1', 'blp_final_s1', 'lps_mid_s2', 'blp_final_s2']),
  status: z.enum(['draft', 'final']),
  hash: z.string().max(128).optional(),
  gregorianDate: z.string().max(50),
  hijriDate: z.string().max(50),
  templateSnapshot: LPSTemplateSchema,
  studentSnapshot: StudentSchema,
  evaluations: z
    .record(z.string().max(64), z.union([z.string().max(500), z.number()]))
    .refine((obj) => Object.keys(obj).length <= 300, 'Evaluasi maksimal 300 entri'),
  notes: z.object({
    waliKelas: z.string().max(2000).optional(),
    guruPendamping: z.string().max(2000).optional(),
    orangTua: z.string().max(2000).optional()
  }).optional()
});

export type LPSTemplateInput = z.infer<typeof LPSTemplateSchema>;
export type LPSReportInput = z.infer<typeof LPSReportSchema>;
