import { z } from 'zod';
import { ClassIdSchema, UserRoleSchema, SpecialistSubjectSchema } from './common-schema';

export const UserSessionSchema = z.object({
  uid: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  role: UserRoleSchema,
  assignedClass: ClassIdSchema,
  subject: SpecialistSubjectSchema.optional()
});

export const UpdateAssignmentSchema = z.object({
  uid: z.string().min(1),
  assignedClass: ClassIdSchema,
  subject: SpecialistSubjectSchema.optional()
});

export type UserSessionInput = z.infer<typeof UserSessionSchema>;
export type UpdateAssignmentInput = z.infer<typeof UpdateAssignmentSchema>;
