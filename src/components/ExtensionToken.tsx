"use client";
import { useState } from "react";
import { createExtensionToken } from "@/app/settings/actions";

export function ExtensionToken() {
  const [token, setToken] = useState<string | null>(null);
  return (
    <div className="space-y-2 text-sm">
      <button className="rounded border px-3 py-1" onClick={async () => setToken(await createExtensionToken())}>
        Create extension sign-in code
      </button>
      {token && (
        <p>Paste this into the extension&apos;s settings. It&apos;s shown once; creating a new one signs out the old one.<br />
          <code className="break-all rounded bg-gray-100 p-1">{token}</code></p>
      )}
    </div>
  );
}
