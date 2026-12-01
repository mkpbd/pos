import { z } from 'zod'

// BN1: messages are admin dictionary keys; FormField shows them in the user's language.

// Mirrors Password::defaults() outside production (min 8, letters + numbers); the server has the final say.
export const passwordRule = z
  .string()
  .min(8, 'auth.validation.minLength')
  .regex(/[A-Za-z]/, 'auth.validation.letter')
  .regex(/\d/, 'auth.validation.number')

export const loginSchema = z.object({
  email: z.email('auth.validation.email'),
  password: z.string().min(1, 'auth.validation.password'),
  remember: z.boolean(),
})
export type LoginValues = z.infer<typeof loginSchema>

export const registerSchema = z
  .object({
    organization_name: z.string().trim().min(2, 'auth.validation.businessName').max(255),
    branch_name: z.string().trim().max(255).optional(),
    name: z.string().trim().min(2, 'auth.validation.name').max(255),
    email: z.email('auth.validation.email'),
    password: passwordRule,
    password_confirmation: z.string(),
  })
  .refine((v) => v.password === v.password_confirmation, { path: ['password_confirmation'], message: 'auth.validation.mismatch' })
export type RegisterValues = z.infer<typeof registerSchema>

export const forgotPasswordSchema = z.object({ email: z.email('auth.validation.email') })
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>

export const resetPasswordSchema = z
  .object({ password: passwordRule, password_confirmation: z.string() })
  .refine((v) => v.password === v.password_confirmation, { path: ['password_confirmation'], message: 'auth.validation.mismatch' })
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>

export const changePasswordSchema = z
  .object({ current_password: z.string().min(1, 'auth.validation.currentPassword'), password: passwordRule, password_confirmation: z.string() })
  .refine((v) => v.password === v.password_confirmation, { path: ['password_confirmation'], message: 'auth.validation.mismatch' })
  .refine((v) => v.password !== v.current_password, { path: ['password'], message: 'auth.validation.different' })
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>
