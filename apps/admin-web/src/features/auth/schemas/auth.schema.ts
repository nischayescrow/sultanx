import * as z from "zod";

// ADM-01: username + password (decision 2026-10-22, no two-step code)
export const LoginSchema = z.object({
  username: z.string().trim().min(1, "Username is required."),
  password: z.string().min(1, "Password is required!"),
});

export type LoginSchemaType = z.infer<typeof LoginSchema>;

export const AuthType = {
  GOOGLE: 0,
  // 1 was Facebook: removed (no Facebook login).
  EMAIL: 2,
} as const;

/** Matches backend EmailSignupDto (still snake_case). */
export const SignUpSchema = z.object({
  first_name: z
    .string()
    .trim()
    .min(1, "First name is required!")
    .min(3, "First name must have minimum 3 characters"),
  last_name: z.string().trim().min(1, "Last name is required!").optional(),
  email: z.string().min(1, "Email is required.").email("Invalid email format"),
  password: z.string().trim().min(1, "Password required!"),
});

export type SignUpSchemaType = z.infer<typeof SignUpSchema>;
