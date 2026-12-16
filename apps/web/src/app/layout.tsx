import type { Metadata } from "next";
import "./globals.css";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { ToastProvider } from "@/components/ToastProvider";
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
      <body className="antialiased min-h-screen bg-[#F8F9FC] text-[#09090B]">
        <LanguageProvider>
          <ToastProvider>
            <WorkspaceProvider>
              <AppErrorBoundary>{children}</AppErrorBoundary>
            </WorkspaceProvider>
          </ToastProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
