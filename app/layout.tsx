import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Papercraft Story Library",
  description: "Create, review and read family stories in English and Vietnamese.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
