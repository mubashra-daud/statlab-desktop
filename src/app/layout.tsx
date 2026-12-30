import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "StatLab R - Desktop Statistical Analysis & Visual Modeling",
  description:
    "Comprehensive desktop statistical analysis and high-density visualization suite powered by 100% R backend processing precision.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-obsidian-950 text-slate-100 antialiased selection:bg-sky-500/30 selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
