import { z } from 'zod';
import { ClassIdSchema, UserRoleSchema, SpecialistSubjectSchema, SpecialistGradeLevelSchema } from './common-schema';

export const UserSessionSchema = z.object({
  uid: z.string().min(1).max(128),
  name: z.string().min(1).max(200),
  email: z.string().email().max(254),
  role: UserRoleSchema,
  assignedClass: ClassIdSchema,
  subject: SpecialistSubjectSchema.optional(),
  assignedGradeLevel: SpecialistGradeLevelSchema.optional()
});

export const UpdateAssignmentSchema = z.object({
  uid: z.string().min(1).max(128),
  assignedClass: ClassIdSchema,
  subject: SpecialistSubjectSchema.optional(),
  assignedGradeLevel: SpecialistGradeLevelSchema.optional()
});

export type UserSessionInput = z.infer<typeof UserSessionSchema>;
export type UpdateAssignmentInput = z.infer<typeof UpdateAssignmentSchema>;
