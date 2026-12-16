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
  Cpu,
  Download,
  Lock,
  ShieldCheck,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspaceContext";

export default function LandingPage() {
  const router = useRouter();
  const { session, toggleSimulator, simulatorActive } = useWorkspace();

  async function handleTryDemo() {
    if (!simulatorActive) {
      await toggleSimulator();
    }
    router.push("/dashboard");
  }

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-slate-900">
      {/* Sticky YC-Style Public Navbar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#4F46E5] text-white grid place-items-center font-bold text-sm">
              P
            </div>
            <span className="font-bold text-base tracking-tight text-slate-900">PulseLite</span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              Free MVP · Zero Cloud Storage
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#story" className="hover:text-slate-900">Why PulseLite</a>
            <a href="#how-it-works" className="hover:text-slate-900">How It Works</a>
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#rollout" className="hover:text-slate-900">9-Person Rollout</a>
          </nav>

          <div className="flex items-center gap-2.5">
            {session ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
              >
                Open {session.orgName} Dashboard <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login?mode=login"
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Sign In
                </Link>
                <Link
                  href="/login?mode=create"
                  data-testid="hero-start-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  Start Free Workspace <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="pt-16 pb-20 px-6 bg-gradient-to-b from-[#F8FAFC] to-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto text-center space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-xs font-semibold text-[#4F46E5]">
            <Zap className="w-3.5 h-3.5" />
            Built for Founders &amp; Operators Deploying Today — $0/Seat During MVP
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.12]">
            Know how your team&apos;s workday actually happens —{" "}
            <span className="text-[#4F46E5]">without handing private screens to a cloud vendor.</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 max-w-3xl mx-auto leading-relaxed">
            PulseLite gives CEOs and managers live presence, 24-hour color-coded app &amp; domain timelines,
            meeting-aware idle detection, and attendance timesheets. Telemetry stays locally encrypted on your
            company computers and syncs peer-to-peer straight into your browser.
          </p>

          <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
            <Link
              href="/login?mode=create"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#4F46E5] text-white text-sm font-semibold shadow-sm hover:bg-indigo-700"
            >
              Create Company Workspace (Free) <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => void handleTryDemo()}
              data-testid="landing-try-demo"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50"
            >
              <Cpu className="w-4 h-4 text-[#4F46E5]" /> Preview Live 5-Employee Demo
            </button>
          </div>

          <div className="pt-4 flex items-center justify-center gap-6 text-xs text-slate-500 flex-wrap">
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> Ready for Windows &amp; macOS</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> 6-Digit Invite Code Pairing</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> Zero Keylogging · Local Blur</span>
          </div>
        </div>
      </section>

      {/* YC Founder Story Section */}
      <section id="story" className="py-16 px-6 border-b border-slate-200">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-10 items-center">
          <div className="space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[#4F46E5]">
              The Problem We Solved
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
              You have 9 employees and zero clarity on bottlenecks, meetings, or true focus hours.
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Legacy workforce trackers punish employees during Zoom/Google Meet calls by marking them
              &ldquo;Idle,&rdquo; upload gigabytes of sensitive customer screenshots to third-party AWS S3 buckets,
              and bill $10–$15 per seat every month before you even see your first timeline.
            </p>
            <p className="text-sm text-slate-600 leading-relaxed">
              PulseLite flips the architecture: each employee&apos;s tiny Rust agent keeps a local SQLite WAL
              vault on their own machine, strips full URLs down to root domains (`github.com`, `figma.com`),
              checks audio sessions so meetings count as productive work, and streams delta updates directly to
              your manager browser via encrypted WebRTC.
            </p>
          </div>

          <div className="bg-[#F8FAFC] border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Architectural Breakthrough
            </div>
            <div className="space-y-3">
              {[
                {
                  title: "Tier 1 · Employee Local Edge Vault",
                  desc: "60s coalesced intervals + 6px blurred WebP captures stored on the employee PC (~200 MB rolling 90-day cap).",
                },
                {
                  title: "Tier 2 · Stateless Signaling Edge",
                  desc: "Cloudflare Worker + Durable Object relays WebRTC offers & <15 KB policy manifests. Zero screenshots touch our servers.",
                },
                {
                  title: "Tier 3 · Manager Browser Vault",
                  desc: "Your browser holds live reports in IndexedDB + OPFS, with 1-click .zip workspace backup and optional Google Drive BYOS.",
                },
              ].map((tier) => (
                <div key={tier.title} className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="font-semibold text-sm text-slate-900">{tier.title}</div>
                  <div className="text-xs text-slate-600 mt-1">{tier.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How It Works Step-by-Step Process Guide */}
      <section id="how-it-works" className="py-16 px-6 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-5xl mx-auto space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#4F46E5]">How It Works</div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-950">
              From Signup to 9 Tracked Computers in 10 Minutes
            </h2>
            <p className="text-sm text-slate-600">
              Designed for non-technical founders. Create your company workspace once, follow the 4-step guided
              wizard, and send each employee a 1-click setup link.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                step: "STEP 01",
                title: "Create Your Company Profile",
                desc: "Enter your company name (e.g. NFYO), founder email, and password. PulseLite instantly generates your unique 6-digit Team Invite Code.",
                icon: Lock,
              },
              {
                step: "STEP 02",
                title: "Guided Roster & Policy Wizard",
                desc: "Pick your work shift, idle alert threshold, screenshot blur setting, and add all 9 employee names & emails in one guided screen.",
                icon: Users,
              },
              {
                step: "STEP 03",
                title: "1-Click Install & Live Tracking",
                desc: "Employees download PulseLite_1.0.0_x64-setup.exe (or .dmg) and click your personalized deep link. Watch them flip from Pending to Live.",
                icon: Download,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold font-mono text-[#4F46E5] bg-indigo-50 px-2.5 py-1 rounded-full">
                      {item.step}
                    </span>
                    <Icon className="w-5 h-5 text-slate-400" />
                  </div>
                  <h3 className="font-bold text-base text-slate-900">{item.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Feature Matrix */}
      <section id="features" className="py-16 px-6 border-b border-slate-200">
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-950">
              Everything Needed to Manage a Growing Team
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: Activity,
                title: "Real-Time Pulse Board",
                desc: "See who is Active, In Meeting, Idle, or Pending Setup right now with live active apps and root domains.",
              },
              {
                icon: Video,
                title: "Meeting-Aware Idle Engine",
                desc: "Checks active audio/mic streams & Zoom/Meet/Teams context so calls are counted as Meeting time instead of Idle.",
              },
              {
                icon: Clock,
                title: "24h Color-Coded Timelines",
                desc: "Apache ECharts timeline blocks inspect every hour across Productive, Neutral, Idle, and Unproductive tools.",
              },
              {
                icon: Camera,
                title: "Privacy-Blurred Screenshots",
                desc: "Randomized local WebP captures blurred in memory before disk write, pulled full-res on demand over WebRTC.",
              },
              {
                icon: ShieldCheck,
                title: "200-App Auto Classification",
                desc: "Pre-classified catalog covering VS Code, Figma, Excel, WeCom, GitHub, YouTube, and custom company rules.",
              },
              {
                icon: CheckCircle2,
                title: "Timesheets & Manual Approvals",
                desc: "Automated Clock-In/Out matrix, offline time claims queue, and 1-click CSV + printable PDF payroll exports.",
              },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-5 space-y-2">
                  <Icon className="w-5 h-5 text-[#4F46E5]" />
                  <div className="font-semibold text-sm text-slate-900">{f.title}</div>
                  <div className="text-xs text-slate-600 leading-relaxed">{f.desc}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bottom CTA (NFYO / 9-Employee Ready) */}
      <section id="rollout" className="py-16 px-6 bg-[#0F172A] text-white">
        <div className="max-w-4xl mx-auto text-center space-y-5">
          <div className="text-xs font-bold uppercase tracking-wider text-indigo-300">
            Free MVP Plan · Unlimited Workspace Setup
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold">
            Ready to roll out PulseLite to your company today?
          </h2>
          <p className="text-sm text-slate-300 max-w-2xl mx-auto">
            Create your CEO workspace in 60 seconds, pre-add your 9 employees in our guided setup wizard, and
            track every computer from one browser dashboard. No credit card required.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
            <Link
              href="/login?mode=create"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-500"
            >
              Create My Company Workspace Now <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/download"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white text-sm font-semibold hover:bg-slate-700"
            >
              <Download className="w-4 h-4" /> View Employee Installers
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
