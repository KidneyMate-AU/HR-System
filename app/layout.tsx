import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import { Toaster } from "@/components/ui/sonner";
import { brandForeground, getBranding } from "@/lib/branding";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "KidneyMate", template: "%s · KidneyMate" },
  description: "KidneyMate HR & Workforce",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The accent is admin-configurable, so read it per request rather than at build time.
  await connection();
  const { brandAccent } = await getBranding();

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      style={
        { "--brand": brandAccent, "--brand-foreground": brandForeground(brandAccent) } as React.CSSProperties
      }
    >
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
