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
  Users,
  Menu,
  X,
  Shield,
  Rocket,
} from "lucide-react";
import { TopFilterBar } from "./TopFilterBar";
import { useWorkspace } from "@/lib/workspaceContext";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Real-Time Team", icon: Activity },
  { href: "/timeline", label: "Daily Timelines", icon: Clock },
  { href: "/timesheets", label: "Timesheets & Attendance", icon: CalendarCheck },
  { href: "/screenshots", label: "Screenshots", icon: Camera },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/team", label: "Team & Account", icon: Users },
  { href: "/onboarding", label: "Setup Guide", icon: Rocket },
  { href: "/download", label: "Download App", icon: Download },
  { href: "/settings", label: "Settings & Rules", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { session } = useWorkspace();

  return (
    <div className="min-h-screen flex bg-[#FAFAFA] text-[#09090B]">
      {/* Mobile Sidebar Drawer Toggle */}
      <button
        type="button"
        onClick={() => setMobileOpen(!mobileOpen)}
        className="lg:hidden fixed bottom-4 right-4 z-40 p-3 rounded-full bg-[#FF6600] text-white shadow-lg"
        aria-label="Toggle Navigation"
      >
        {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* Left Navigation Rail (Obsidian Black + YC Orange) */}
      <aside
        className={`w-[240px] shrink-0 bg-[#09090B] text-white border-r border-zinc-800 flex flex-col justify-between fixed lg:sticky top-0 h-screen z-30 transition-transform ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div>
          <Link
            href="/"
            className="h-16 px-5 flex items-center gap-2.5 border-b border-zinc-800 hover:bg-zinc-900"
          >
            <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-sm">
              P
            </div>
            <div>
              <div className="font-extrabold text-sm tracking-tight text-white">PulseLite</div>
              <div className="text-[11px] text-zinc-400 font-medium">Workforce Console</div>
            </div>
          </Link>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#FF6600] text-white font-semibold"
                      : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <Link
          href="/team"
          className="p-4 border-t border-zinc-800 text-xs text-zinc-400 hover:bg-zinc-900 block"
        >
          <div className="flex items-center gap-1.5 font-semibold text-white mb-1">
            <Shield className="w-3.5 h-3.5 text-[#FF6600]" />
            {session ? session.currentUser.displayName : "Not Signed In"}
          </div>
          <div className="truncate">
            {session ? `${session.orgName} · Manage Account` : "Create Account or Sign In"}
          </div>
        </Link>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopFilterBar />
        <main className="flex-1 p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
