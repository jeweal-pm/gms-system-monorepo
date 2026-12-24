export function AuthLayout({ children, title, subtitle, loginStyle = false }: Readonly<{ children: React.ReactNode; title: string; subtitle?: string; loginStyle?: boolean }>) {
  return (
    <main className={`flex min-h-[var(--app-vh)] flex-col items-center px-5 ${loginStyle ? "w-[var(--app-vw)]" : ""}`}>
      <section
        className={`w-full ${loginStyle ? "my-auto min-w-0 max-w-[480px]" : "mt-[calc(var(--app-vh)*0.11)] max-w-[360px]"}`}
        style={loginStyle ? { width: "min(480px, calc(var(--app-vw) - 2.5rem))" } : undefined}
      >
        {loginStyle ? (
          // Owner design 2026-12-04: "Welcome back" 28 / 700, "Log in to your account" 14 / 400, 40 px to the form.
          <header className="mb-10">
            <h1 className="text-[length:calc(28px+var(--gms-text-step))] leading-9 font-bold text-[#1C252E]">{title}</h1>
            {subtitle && <p className="mt-1 text-sm leading-5 font-normal text-gms-text-secondary">{subtitle}</p>}
          </header>
        ) : (
          <h1 className="mb-5 font-semibold tracking-tight text-[#18232b] text-gms-title">{title}</h1>
        )}
        {children}
      </section>
      {!loginStyle && <footer className="mt-auto mb-7 w-full max-w-[1280px] border-t border-[#e3e8eb] pt-4 text-center text-gms-label text-[#93a0a8]">Gemstone Management System</footer>}
    </main>
  );
}
