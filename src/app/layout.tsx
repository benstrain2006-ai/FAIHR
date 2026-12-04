import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "FAIHR",
  description: "Get your application in front of a real hiring manager.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased bg-gray-50 text-gray-900">
        <nav className="flex gap-6 border-b bg-white px-6 py-3 text-sm">
          <span className="font-semibold">FAIHR</span>
          <Link href="/today">Today</Link>
          <Link href="/pipeline">Pipeline</Link>
          <Link href="/settings">Settings</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
