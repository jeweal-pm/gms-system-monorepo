import { AuthLayout } from "@/features/auth/auth-layout";
import { LoginForm } from "@/features/auth/login-form";

export default async function LoginPage({ searchParams }: Readonly<{ searchParams: Promise<{ reason?: string }> }>) {
  const { reason } = await searchParams;
  const initialMessage = reason === "session"
    ? "Your secure session ended. Please sign in again."
    : reason === "license"
      ? "License is active. Please sign in to start GMS."
      : "";
  return <AuthLayout title="Welcome back" subtitle="Log in to your account" loginStyle><LoginForm initialMessage={initialMessage} /></AuthLayout>;
}
