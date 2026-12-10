"use client";

import { useEffect, useState } from "react";
import { AlertCircle, FolderGit2, Github, LoaderCircle } from "lucide-react";

const AUTH_ERRORS: Record<string, string> = {
  oauth_not_configured: "GitHub sign-in is not fully configured on the server. Please contact the app administrator.",
  oauth_state_invalid: "The sign-in request expired or could not be verified. Please try again.",
  oauth_exchange_failed: "GitHub could not complete the sign-in exchange. Please try again.",
  github_profile_failed: "RepoPilot could not retrieve your GitHub profile. Please try again.",
};

export default function LoginPage({ initialAuthError = "" }: { initialAuthError?: string }) {
  const [isRedirecting, setIsRedirecting] = useState(false);
  const authError = initialAuthError
    ? AUTH_ERRORS[initialAuthError] || "GitHub sign-in did not complete. Please try again."
    : "";

  useEffect(() => {
    const reset = () => setIsRedirecting(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center bg-[#0d1117] px-4 py-8 text-[#e6edf3] sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{backgroundImage:"radial-gradient(ellipse at 50% 0%, rgba(137,87,229,.10), transparent 65%)"}} />
      <section aria-labelledby="login-title" className="relative w-full max-w-[400px] rounded-2xl border border-[#30363d] bg-[#10151d] p-6 text-center shadow-[0_20px_70px_rgba(0,0,0,.28)] sm:p-9">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#8957e5]/40 bg-[#8957e5]/15 text-[#d2a8ff]">
          <FolderGit2 size={29} aria-hidden="true" />
        </div>
        <p className="mt-4 text-2xl font-bold tracking-tight text-[#f0f6fc]">RepoPilot<span className="text-[#a371f7]">.</span></p>
        <p className="mt-1 text-sm text-[#8b949e]">Your GitHub workspace</p>
        <div className="my-6 border-t border-[#30363d]" />
        <h1 id="login-title" className="mb-5 text-lg font-semibold tracking-tight text-[#f0f6fc]">Sign in to RepoPilot</h1>
        {authError && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-[#da3633]/45 bg-[#da3633]/10 p-3 text-left text-sm leading-5 text-[#ff7b72]">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{authError}</span>
          </div>
        )}
        <a href="/api/auth/github" aria-busy={isRedirecting} onClick={() => setIsRedirecting(true)}
          className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-[#238636] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#2ea043] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3fb950] focus-visible:ring-offset-2 focus-visible:ring-offset-[#10151d]">
          {isRedirecting ? <LoaderCircle size={19} className="motion-safe:animate-spin" aria-hidden="true" /> : <Github size={19} aria-hidden="true" />}
          {isRedirecting ? "Redirecting to GitHub…" : "Continue with GitHub"}
        </a>
        <p aria-live="polite" className="mt-4 text-xs leading-5 text-[#8b949e]">{isRedirecting ? "Opening GitHub authorization…" : "Authorize access on GitHub. Your password is never shared with RepoPilot."}</p>
      </section>
    </main>
  );
}
