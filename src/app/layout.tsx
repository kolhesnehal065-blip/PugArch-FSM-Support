import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PugArch FSM Support",
  description: "PugArch Field Service Management AI Support Portal & Admin Dashboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
