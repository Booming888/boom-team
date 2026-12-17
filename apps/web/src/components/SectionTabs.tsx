"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, Camera, Clock, FolderKanban, Rocket, Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface Props {
  group: "activity" | "workspace";
}

export function SectionTabs({ group }: Props) {
  const pathname = usePathname();
  const { tx } = useI18n();

  const items =
    group === "activity"
      ? [
          {
            href: "/timeline",
            label: tx("24h Timeline", "24小时时间轴", "24小時時間軸"),
            icon: Clock,
            matches: ["/timeline"],
          },
          {
            href: "/timesheets",
            label: tx("Attendance & Timesheets", "考勤与工时报表", "考勤與工時報表"),
            icon: CalendarCheck,
            matches: ["/timesheets"],
          },
          {
            href: "/screenshots",
            label: tx("Screenshots", "屏幕截图", "螢幕截圖"),
            icon: Camera,
            matches: ["/screenshots"],
          },
        ]
      : [
          {
            href: "/team",
            label: tx("Employees & Devices", "员工与设备列表", "員工與裝置列表"),
            icon: Users,
            matches: ["/team"],
          },
          {
            href: "/projects",
            label: tx("Projects & Auto-Tag", "项目与任务归类", "專案與任務歸類"),
            icon: FolderKanban,
            matches: ["/projects"],
          },
          {
            href: "/onboarding",
            label: tx("Install & Pair PCs", "安装客户端与配对", "安裝客戶端與配對"),
            icon: Rocket,
            matches: ["/onboarding", "/download"],
          },
        ];

  return (
    <nav
      aria-label={group === "activity" ? "Activity & Report Tabs" : "Workspace & Team Tabs"}
      className="flex w-full sm:w-auto sm:inline-flex items-center gap-2 p-1.5 rounded-xl bg-zinc-100/90 border border-[#E4E4E7] overflow-x-auto no-scrollbar no-print"
    >
      {items.map((it) => {
        const Icon = it.icon;
        const active = it.matches.includes(pathname);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
              active
                ? "bg-white text-[#09090B] shadow-sm border border-[#E4E4E7]/80"
                : "text-zinc-600 hover:text-[#09090B]"
            }`}
          >
            <Icon className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${active ? "text-[#FF6600]" : "text-zinc-500"}`} />
            <span>{it.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
