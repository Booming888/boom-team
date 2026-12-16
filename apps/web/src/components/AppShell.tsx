"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Clock,
  CalendarCheck,
  Camera,
  FolderKanban,
  Download,
  Settings,
  LogIn,
  Menu,
  X,
  Shield,
  Rocket,
} from "lucide-react";
import { TopFilterBar } from "./TopFilterBar";
import { useWorkspace } from "@/lib/workspaceContext";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Real-Time Pulse", icon: Activity },
  { href: "/onboarding", label: "Guided Setup", icon: Rocket },
  { href: "/timeline", label: "Activities & Timeline", icon: Clock },
  { href: "/timesheets", label: "Time & Attendance", icon: CalendarCheck },
  { href: "/screenshots", label: "Screenshots", icon: Camera },
  { href: "/projects", label: "Projects & Rules", icon: FolderKanban },
  { href: "/download", label: "Download Agent", icon: Download },
  { href: "/settings", label: "Settings & Backup", icon: Settings },
  { href: "/login", label: "Workspace Auth", icon: LogIn },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { session } = useWorkspace();

  return (
    <div className="min-h-screen flex bg-[#F8FAFC]">
      {/* Mobile Sidebar Drawer Toggle */}
      <button
        type="button"
        onClick={() => setMobileOpen(!mobileOpen)}
        className="lg:hidden fixed bottom-4 right-4 z-40 p-3 rounded-full bg-indigo-600 text-white shadow-lg"
        aria-label="Toggle Navigation"
      >
        {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* Left Navigation Rail (240px) */}
      <aside
        className={`w-[240px] shrink-0 bg-white border-r border-[#E2E8F0] flex flex-col justify-between fixed lg:sticky top-0 h-screen z-30 transition-transform ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div>
          <Link href="/" className="h-16 px-5 flex items-center gap-2.5 border-b border-[#E2E8F0] hover:bg-[#F8FAFC]">
            <div className="w-8 h-8 rounded-lg bg-[#4F46E5] text-white grid place-items-center font-bold text-sm">
              P
            </div>
            <div>
              <div className="font-bold text-sm tracking-tight text-slate-900">PulseLite</div>
              <div className="text-[11px] text-slate-500 font-medium">Zero-Storage Edition</div>
            </div>
          </Link>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || (pathname === "/" && item.href === "/dashboard");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? "bg-indigo-50 text-[#4F46E5] font-semibold"
                      : "text-slate-600 hover:bg-[#F1F5F9] hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#E2E8F0] text-xs text-slate-500">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700 mb-1">
            <Shield className="w-3.5 h-3.5 text-emerald-500" />
            {session ? session.currentUser.displayName : "No Active Session"}
          </div>
          <div className="truncate">
            {session ? `${session.currentUser.role} · ${session.orgName}` : "Run Simulator or Sign In"}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopFilterBar />
        <main className="flex-1 p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
