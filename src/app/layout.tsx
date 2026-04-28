import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GHOST WORKERS // DIGITAL EMPLOYEES — Vishwakarma AI",
  description: "1,000-agent autonomous synthetic workforce. 9 departments. 24/7 execution. Powered by Vishwakarma AI.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full bg-black">
      <body className="h-full bg-black text-white antialiased">
        {children}
      </body>
    </html>
  );
}
