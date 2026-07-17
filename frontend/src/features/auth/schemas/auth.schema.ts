import * as z from "zod";

// Login by email schema
export const LoginSchema = z.object({
  email: z.string().min(1, "Email is required.").email("Invalid email format"),
  password: z.string().min(1, "Password is required!"),
});

export type LoginSchemaType = z.infer<typeof LoginSchema>;

export const AuthType = {
  GOOGLE: 0,
  FACEBOOK: 1,
  EMAIL: 2,
} as const;

/** Matches backend EmailSignupDto (still snake_case). */
export const SignUpSchema = z.object({
  first_name: z
    .string()
    .trim()
    .min(1, "First name is required!")
    .min(3, "First name must have minimum 3 characters"),
  last_name: z
    .string()
    .trim()
    .min(1, "Last name is required!")
    .min(3, "Last name must have minimum 3 characters"),
  email: z.string().min(1, "Email is required.").email("Invalid email format"),
  password: z
    .string("Password is required.")
    .trim()
    .min(1, "Password required!"),
});

export type SignUpSchemaType = z.infer<typeof SignUpSchema>;
