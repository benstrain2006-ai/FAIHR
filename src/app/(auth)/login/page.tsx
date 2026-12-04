"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const supabase = browserClient();
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;

  return (
    <main className="mx-auto max-w-sm p-8 space-y-6">
      <h1 className="text-2xl font-semibold">FAIHR</h1>
      <p className="text-gray-600">Get in front of hiring managers, not just their screening software.</p>
      <button
        className="w-full rounded bg-black px-4 py-2 text-white"
        onClick={() => supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } })}
      >
        Continue with Google
      </button>
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
          setSent(true);
        }}
      >
        <input className="w-full rounded border p-2" type="email" required placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="w-full rounded border px-4 py-2">Email me a sign-in link</button>
        {sent && <p className="text-sm text-green-700">Check your inbox for the link.</p>}
      </form>
    </main>
  );
}
