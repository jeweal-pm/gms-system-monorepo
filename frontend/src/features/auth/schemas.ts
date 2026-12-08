import { z } from "zod";

/** ADR-0020: the sign-in name is a username (e.g. `user1`), not validated as an email. */
export const credentialsSchema = z.object({
  // Owner design 2026-12-04: the field reads "Email"; the value is still the username (not validated as an email).
  username: z.string().trim().min(1, "Please provide your email."),
  password: z.string().min(1, "Please provide your password."),
});

export type CredentialsValues = z.infer<typeof credentialsSchema>;
