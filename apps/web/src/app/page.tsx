"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Laptop,
  Lock,
  Monitor,
  Play,
  ShieldCheck,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspaceContext";

export default function LandingPage() {
  const router = useRouter();
  const { session, enterDemoMode } = useWorkspace();

  async function handlePreviewDemo() {
    await enterDemoMode();
    router.push("/dashboard");
  }

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#09090B]">
      {/* Sticky YC Header */}
      <header className="sticky top-0 z-30 bg-[#09090B] text-white border-b-2 border-[#FF6600]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-sm">
              P
            </div>
            <span className="font-extrabold text-base tracking-tight">PulseLite</span>
            <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-zinc-800 text-[#FF6600] border border-zinc-700">
              Free MVP · Zero Cloud Storage
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-300">
            <a href="#story" className="hover:text-white">Why PulseLite</a>
            <a href="#architecture" className="hover:text-white">How Sync Works</a>
            <a href="#roles" className="hover:text-white">Owner vs. Employee</a>
            <a href="#features" className="hover:text-white">Features</a>
          </nav>

          <div className="flex items-center gap-2.5">
            {session ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
              >
                Open {session.orgName} Dashboard <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login?mode=login"
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
                >
                  Sign In
                </Link>
                <Link
                  href="/login?mode=create"
                  data-testid="hero-start-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  Start Free Company Account <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section with Animated Shapes & Live Data Flow Diagram */}
      <section className="relative overflow-hidden bg-[#09090B] text-white pt-16 pb-20 px-6 border-b border-zinc-800">
        {/* Subtle Animated Background Geometric Glow */}
        <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#FF6600]/15 blur-3xl animate-pulse" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-[#FF6600]/10 blur-3xl animate-pulse" />

        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center relative z-10">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-xs font-bold text-[#FF6600]">
              <Zap className="w-3.5 h-3.5" />
              Deploy to Your Whole Team Today — $0/Month MVP
            </div>

            <h1 className="text-4xl sm:text-5xl font-black tracking-tight leading-[1.08]">
              Track every workday across your team{" "}
              <span className="text-[#FF6600]">in real time.</span>
            </h1>

            <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
              Built for business owners managing growing teams (5 to 50+ computers). Create your company
              workspace in 60 seconds, send employees a 1-click installer, and see live apps, 24-hour
              timelines, attendance, and blurred screenshots—without paying cloud storage bills.
            </p>

            <div className="flex items-center gap-3 flex-wrap pt-1">
              <Link
                href="/login?mode=create"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold shadow-lg hover:bg-[#E55A00] transition-colors"
              >
                Create Free Company Account <ArrowRight className="w-4 h-4" />
              </Link>
              <button
                type="button"
                onClick={() => void handlePreviewDemo()}
                data-testid="landing-try-demo"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm font-semibold hover:border-[#FF6600] transition-colors"
              >
                <Play className="w-4 h-4 text-[#FF6600]" /> View Sample Demo
              </button>
            </div>

            <div className="pt-2 flex items-center gap-5 text-xs text-zinc-400 flex-wrap">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6600]" /> No Credit Card Needed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6600]" /> Company ID + Employee ID Pairing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6600]" /> Windows &amp; macOS Apps
              </span>
            </div>
          </div>

          {/* Animated Visual Sync Architecture Diagram */}
          <div className="lg:col-span-6">
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                <span>LIVE ARCHITECTURE FLOW</span>
                <span className="text-[#FF6600] font-bold">● DIRECT P2P SYNC</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                {/* Employee PCs */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2.5 animate-float">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Laptop className="w-4 h-4 text-[#FF6600]" />
                    Employee PCs
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between bg-zinc-900 px-2 py-1 rounded">
                      <span className="text-zinc-300">PC #1 · Sales</span>
                      <span className="text-emerald-400 font-bold">Working</span>
                    </div>
                    <div className="flex items-center justify-between bg-zinc-900 px-2 py-1 rounded">
                      <span className="text-zinc-300">PC #2 · Ops</span>
                      <span className="text-sky-400 font-bold">Meeting</span>
                    </div>
                    <div className="flex items-center justify-between bg-zinc-900 px-2 py-1 rounded">
                      <span className="text-zinc-300">PC #3..9</span>
                      <span className="text-amber-400 font-bold">Local Vault</span>
                    </div>
                  </div>
                </div>

                {/* Animated Connector */}
                <div className="flex flex-col items-center justify-center py-2">
                  <div className="relative flex items-center justify-center">
                    <span className="absolute w-10 h-10 rounded-full bg-[#FF6600]/30 animate-ping-soft" />
                    <div className="w-9 h-9 rounded-full bg-[#FF6600] text-white grid place-items-center font-black text-xs z-10">
                      P2P
                    </div>
                  </div>
                  <svg viewBox="0 0 120 24" className="w-full h-6 mt-2">
                    <line
                      x1="4"
                      y1="12"
                      x2="116"
                      y2="12"
                      stroke="#FF6600"
                      strokeWidth="2.5"
                      className="animate-dash"
                    />
                  </svg>
                  <span className="text-[10px] font-mono text-zinc-400 text-center">
                    Encrypted Direct Sync
                    <br />
                    $0 Cloud Media Cost
                  </span>
                </div>

                {/* Manager Browser */}
                <div className="bg-white text-[#09090B] rounded-xl p-4 space-y-2.5 animate-float">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Monitor className="w-4 h-4 text-[#FF6600]" />
                    Owner Dashboard
                  </div>
                  <div className="text-[11px] text-zinc-600 space-y-1.5">
                    <div className="flex justify-between font-semibold">
                      <span>Team Focus</span>
                      <span className="text-emerald-600">86%</span>
                    </div>
                    <div className="h-2 bg-zinc-100 rounded-full overflow-hidden flex">
                      <div className="w-3/5 bg-emerald-500" />
                      <div className="w-1/5 bg-sky-500" />
                      <div className="w-1/5 bg-amber-400" />
                    </div>
                    <div className="text-[10px] text-zinc-500 pt-1">
                      Live apps, 24h strip &amp; blurred proof saved in your browser.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* YC Startup Storytelling: Why We Built PulseLite */}
      <section id="story" className="py-16 px-6 bg-white border-b border-[#E4E4E7]">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-10 items-center">
          <div className="space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[#FF6600]">
              Why Business Owners Switch
            </div>
            <h2 className="text-3xl font-black tracking-tight text-[#09090B]">
              Stop paying SaaS bloat just to see what your team worked on today.
            </h2>
            <p className="text-sm text-zinc-600 leading-relaxed">
              Most tracking platforms charge per seat every month, store sensitive employee screenshots on
              third-party servers, and falsely flag Zoom or phone meetings as &ldquo;Idle time.&rdquo;
            </p>
            <p className="text-sm text-zinc-600 leading-relaxed">
              PulseLite flips that completely: each employee computer keeps its own encrypted activity log
              locally, automatically recognizes calls as Meetings, strips sensitive URL parameters down to clean
              website names (like <code>github.com</code> or <code>docs.google.com</code>), and syncs straight to
              your manager dashboard when you open your browser.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {[
              {
                num: "01",
                title: "Zero Server Storage Fees",
                desc: "Every screenshot stays on the employee computer until you click to inspect it. You only back up a compact .zip snapshot whenever you want.",
              },
              {
                num: "02",
                title: "No Complex IT Setup",
                desc: "Your whole company connects through a single Company Account ID you choose. No database passwords, API keys, or cloud buckets to configure.",
              },
              {
                num: "03",
                title: "Built for Real Operations",
                desc: "Includes 200 pre-classified work/distraction apps, daily payroll CSV exports, and offline time approval requests out of the box.",
              },
            ].map((item) => (
              <div key={item.num} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex gap-3.5">
                <div className="w-8 h-8 rounded-lg bg-[#09090B] text-[#FF6600] font-mono font-bold text-xs grid place-items-center shrink-0">
                  {item.num}
                </div>
                <div>
                  <div className="font-bold text-sm text-[#09090B]">{item.title}</div>
                  <div className="text-xs text-zinc-600 mt-1">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Owner vs Employee Role Breakdown + How Sync Works */}
      <section id="roles" className="py-16 px-6 bg-[#FAFAFA] border-b border-[#E4E4E7]">
        <div className="max-w-5xl mx-auto space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#FF6600]">
              Crystal-Clear Workflow
            </div>
            <h2 className="text-3xl font-black text-[#09090B]">
              How Setup &amp; Sync Work for Every New Company
            </h2>
            <p className="text-sm text-zinc-600">
              Four simple steps from creating your account to monitoring all your employees online.
            </p>
          </div>

          <div id="architecture" className="grid grid-cols-1 md:grid-cols-4 gap-5">
            {[
              {
                step: "STEP 1",
                role: "Business Owner",
                title: "Create Company & ID",
                desc: "Sign up with your company name, email, and your own Company Account ID for computer pairing.",
                icon: Lock,
              },
              {
                step: "STEP 2",
                role: "Business Owner",
                title: "Assign Employee IDs",
                desc: "Open Team & Employees, add each employee with a unique Employee ID (email optional), and copy their setup link.",
                icon: Users,
              },
              {
                step: "STEP 3",
                role: "Each Employee",
                title: "Install & Enter Both IDs",
                desc: "Employees install the Windows or Mac desktop app, enter the Company ID + Employee ID, and click Connect.",
                icon: Download,
              },
              {
                step: "STEP 4",
                role: "Live Sync",
                title: "Track Live & Export Reports",
                desc: "Their computer records active apps, meetings & blurred screenshots locally and syncs straight to your browser dashboard.",
                icon: Activity,
              },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.step} className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-3 hover:border-[#FF6600] transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-mono text-[11px] font-bold">
                      {s.step}
                    </span>
                    <Icon className="w-4 h-4 text-zinc-400" />
                  </div>
                  <div className="text-[11px] font-bold uppercase text-zinc-400">{s.role}</div>
                  <h3 className="font-bold text-sm text-[#09090B]">{s.title}</h3>
                  <p className="text-xs text-zinc-600 leading-relaxed">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section id="features" className="py-16 px-6 bg-white border-b border-[#E4E4E7]">
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="text-center max-w-xl mx-auto">
            <h2 className="text-3xl font-black text-[#09090B]">Complete Workforce Intelligence</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              { icon: Activity, title: "Real-Time Team Pulse", desc: "See who is Working, In Meeting, Idle, or Pending Install at a glance." },
              { icon: Video, title: "Smart Meeting Detection", desc: "Zoom, Meet, Teams, and active audio calls never count as idle." },
              { icon: Clock, title: "24-Hour Visual Timelines", desc: "Inspect every minute across Productive, Neutral, Idle, and Distraction categories." },
              { icon: Camera, title: "Blurred Visual Proof", desc: "Randomized captures blurred locally on device before saving." },
              { icon: ShieldCheck, title: "Company & Employee IDs", desc: "Dedicated page to manage your Company ID, Employee IDs, roles, and setup links — works without employee emails." },
              { icon: CheckCircle2, title: "1-Click CSV & PDF Payroll", desc: "Export clean Clock-In, Clock-Out, and Productive hours anytime." },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="p-5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <Icon className="w-5 h-5 text-[#FF6600]" />
                  <div className="font-bold text-sm text-[#09090B]">{f.title}</div>
                  <div className="text-xs text-zinc-600 leading-relaxed">{f.desc}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-16 px-6 bg-[#09090B] text-white text-center">
        <div className="max-w-3xl mx-auto space-y-5">
          <h2 className="text-3xl font-black">Ready to set up your company today?</h2>
          <p className="text-sm text-zinc-300">
            Free MVP access — create your manager account, add your employees, and start tracking in minutes.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
            <Link
              href="/login?mode=create"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#E55A00]"
            >
              Start Free Company Account <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => void handlePreviewDemo()}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm font-semibold hover:border-[#FF6600]"
            >
              View Sample Demo
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
