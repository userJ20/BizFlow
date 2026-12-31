import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "BizFlow",
  title: "BizFlow | Business Management",
  description: "Private Diamond Business Management Platform",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "BizFlow",
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
