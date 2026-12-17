import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { ToastProvider } from "@/components/ToastProvider";
import { LanguageProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { WorkspaceProvider } from "@/lib/workspaceContext";

const brandFont = Space_Grotesk({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-brand",
  display: "swap",
});

const sansFont = Inter({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800", "900"],
  variable: "--font-sans",
  display: "swap",
});

const monoFont = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-mono",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F9FC" },
    { media: "(prefers-color-scheme: dark)", color: "#09090B" },
  ],
};

export const metadata: Metadata = {
  title: "BOOM TEAM — Global Team Productivity & Activity Intelligence",
  description:
    "Privacy-first, zero-cloud-storage workforce intelligence with live pulse cards, 24-hour timelines, attendance reports, and smart meeting detection.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "BOOM TEAM",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${brandFont.variable} ${sansFont.variable} ${monoFont.variable}`}
    >
      <body className="antialiased min-h-dvh-safe bg-[var(--canvas)] text-[var(--ink)] font-sans overflow-x-clip transition-colors duration-150">
        <ThemeProvider>
          <LanguageProvider>
            <ToastProvider>
              <WorkspaceProvider>
                <AppErrorBoundary>{children}</AppErrorBoundary>
              </WorkspaceProvider>
            </ToastProvider>
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
