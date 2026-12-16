import type { Metadata } from "next";
import "./globals.css";
import { LanguageProvider } from "@/lib/i18n";
import { WorkspaceProvider } from "@/lib/workspaceContext";

export const metadata: Metadata = {
  title: "BOOM TEAM — Clear Team Productivity & Activity Tracking",
  description:
    "See what your team actually worked on each day with live status, 24-hour timelines, attendance reports, and smart meeting detection.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen bg-[#FAFAFA] text-[#09090B]">
        <LanguageProvider>
          <WorkspaceProvider>{children}</WorkspaceProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
