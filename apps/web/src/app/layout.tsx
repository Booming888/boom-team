import type { Metadata } from "next";
import "./globals.css";
import { WorkspaceProvider } from "@/lib/workspaceContext";

export const metadata: Metadata = {
  title: "PulseLite — Zero-Cloud-Storage Workforce Intelligence",
  description:
    "Local-first workforce time-tracking and productivity intelligence platform replicating Insightful.io Basic Plan with WebRTC P2P delta sync.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen bg-[#F8FAFC] text-slate-900">
        <WorkspaceProvider>{children}</WorkspaceProvider>
      </body>
    </html>
  );
}
