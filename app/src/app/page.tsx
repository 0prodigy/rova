'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Upload,
  Briefcase,
  FileText,
  Send,
  Brain,
  Target,
  Menu,
  X,
  ChevronDown,
  CheckCircle2,
  Clock,
  Sparkles,
} from 'lucide-react';
import WaitlistForm from './components/waitlist-form';

/* ------------------------------------------------------------------ */
/*  Animation helpers                                                  */
/* ------------------------------------------------------------------ */

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0 },
};

const stagger = {
  visible: { transition: { staggerChildren: 0.1 } },
};

/* ------------------------------------------------------------------ */
/*  Nav links                                                          */
/* ------------------------------------------------------------------ */

const navLinks = [
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Features', href: '#features' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

/* ------------------------------------------------------------------ */
/*  Value props                                                        */
/* ------------------------------------------------------------------ */

const valueProps = [
  {
    icon: Target,
    title: 'Tailored job matches',
    desc: 'Rova reads your resume, ranks every role on Greenhouse, Lever, Workday and LinkedIn against your profile, and surfaces the ones worth your time.',
  },
  {
    icon: FileText,
    title: 'AI cover letters per JD',
    desc: 'Every application gets a cover letter written from scratch against the actual job description — no copy-paste templates.',
  },
  {
    icon: CheckCircle2,
    title: 'Auto-apply with human approval',
    desc: 'Rova fills the ATS form, queues the application, and waits for your one-click approval. You stay in control; Rova does the typing.',
  },
];

/* ------------------------------------------------------------------ */
/*  Features                                                           */
/* ------------------------------------------------------------------ */

const features = [
  {
    icon: FileText,
    title: 'Resume parser',
    desc: 'Upload a PDF or DOCX. Rova extracts roles, skills, education, and impact metrics into a structured profile you can edit.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Brain,
    title: 'JD parser',
    desc: 'Every job description is broken down into requirements, nice-to-haves, comp band signals, and seniority — so matching is exact, not fuzzy.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Target,
    title: 'Profile-match score',
    desc: 'Each role gets a transparent score with a per-requirement breakdown. See exactly why a role is a 92 — and why another is a 41.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Send,
    title: 'ATS form auto-fill',
    desc: 'Rova fills Greenhouse, Lever, and Workday application forms end-to-end, including the long-tail "tell us about yourself" prompts.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Briefcase,
    title: 'Application tracker',
    desc: 'Kanban board for every application: applied, screen, onsite, offer, rejected. Auto-updated from email replies.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Sparkles,
    title: 'Interview prep + salary intel',
    desc: 'Per-company interview question banks, recent comp data, and recruiter-side context — generated the moment a screen is scheduled.',
    badge: 'Live',
    live: true,
  },
];

/* ------------------------------------------------------------------ */
/*  How it works steps                                                 */
/* ------------------------------------------------------------------ */

const steps = [
  {
    icon: Upload,
    title: 'Upload resume',
    desc: 'Drop in your PDF. Rova parses it into a structured profile in seconds and asks a few quick questions about what you want next.',
    badge: 'Step 1',
  },
  {
    icon: Target,
    title: 'Get matches',
    desc: 'Rova continuously scans Greenhouse, Lever, Workday and LinkedIn ATS, scoring every role against your profile and ranking them in one feed.',
    badge: 'Step 2',
  },
  {
    icon: CheckCircle2,
    title: 'Approve & apply',
    desc: 'Review each match: see the JD, the cover letter Rova drafted, and the filled ATS form. Approve and Rova submits. Track every application from the dashboard.',
    badge: 'Step 3',
  },
];

/* ------------------------------------------------------------------ */
/*  Pricing teaser tiers                                               */
/* ------------------------------------------------------------------ */

const pricingTeasers = [
  {
    id: 'launch',
    name: 'Launch',
    priceLine: '7-day free trial',
    subLine: 'Then from ₹499 / $9 per month',
    blurb: '5 applications per month. Full match feed, cover letters, and ATS auto-fill.',
    cta: 'Start 7-day trial',
    href: '/login?intent=signup&plan=launch',
    highlight: false,
  },
  {
    id: 'growth',
    name: 'Growth',
    priceLine: '₹999 / $19 per month',
    subLine: 'Billed monthly or yearly',
    blurb: '25 applications per month, interview prep, salary intel, and the application tracker.',
    cta: 'Start with Growth',
    href: '/login?intent=signup&plan=growth',
    highlight: true,
  },
  {
    id: 'scale',
    name: 'Scale',
    priceLine: '₹1,999 / $39 per month',
    subLine: 'Billed monthly or yearly',
    blurb: '100 applications per month, networking outreach, priority queue, and recruiter analytics.',
    cta: 'Start with Scale',
    href: '/login?intent=signup&plan=scale',
    highlight: false,
  },
];

/* ------------------------------------------------------------------ */
/*  FAQ                                                                */
/* ------------------------------------------------------------------ */

const faqItems = [
  {
    q: 'How is Rova different from Jobright or LinkedIn Easy Apply?',
    a: "Jobright surfaces matches but leaves you to write cover letters and fill forms. Easy Apply only works on LinkedIn-hosted jobs and submits a generic profile. Rova does the full loop end-to-end — match, JD-specific cover letter, ATS form auto-fill, and a tracker — across Greenhouse, Lever, Workday, and LinkedIn.",
  },
  {
    q: 'How private is my resume and application data?',
    a: "Your resume, parsed profile, drafts, and application history are scoped to your account and never used to train shared models. Cover letters are generated per job and not retained on third-party servers beyond the LLM call.",
  },
  {
    q: 'Is there a free tier?',
    a: "No free tier — but Launch comes with a 7-day free trial. We ask for a card on file so the moment the trial ends you don't lose continuity; cancel anytime before day 8 and you pay nothing.",
  },
  {
    q: 'Can I cancel anytime?',
    a: "Yes. Cancel from Settings → Billing. No cancellation fee, no phone call, no retention dark-patterns.",
  },
  {
    q: 'Which job boards does Rova support today?',
    a: 'Greenhouse, Lever, Workday, and LinkedIn ATS — covering the majority of US and global tech postings. More boards (Ashby, SmartRecruiters, iCIMS) are on the roadmap.',
  },
  {
    q: 'What data do you store?',
    a: "Your parsed resume, application history, generated cover letters, JD snapshots, and approval log — all scoped to your user. We do not store account passwords for any job board. See our privacy policy for the full breakdown.",
  },
];

/* ------------------------------------------------------------------ */
/*  Job-board strip                                                    */
/* ------------------------------------------------------------------ */

const platformIcons = [
  { label: 'Greenhouse', live: true },
  { label: 'Lever', live: true },
  { label: 'Workday', live: true },
  { label: 'LinkedIn', live: true },
];

/* ------------------------------------------------------------------ */
/*  Animated demo strip (match → cover letter → applied)               */
/* ------------------------------------------------------------------ */

const demoFrames = [
  {
    label: 'Match',
    text: "Senior Backend Engineer · Stripe (Greenhouse) · 92 / 100. Hits 7 of 8 required, comp band aligned.",
    tone: 'var(--teal)',
  },
  {
    label: 'Draft',
    text: "Cover letter written against this JD → queued for approval (Stripe / api-platform team).",
    tone: '#F4A23A',
  },
  {
    label: 'Applied',
    text: "Approved at 09:12 · ATS form auto-filled · Submitted · Recruiter reply received 2h later.",
    tone: '#47EAC5',
  },
];

function DemoStrip() {
  return (
    <div
      className="w-full max-w-3xl mx-auto rounded-[var(--radius-l)] overflow-hidden"
      style={{
        background: 'var(--bg-2)',
        border: '1px solid var(--border-1)',
        boxShadow: '0 20px 60px -20px rgba(52,224,187,0.15)',
      }}
    >
      {/* Fake window chrome */}
      <div
        className="flex items-center gap-2 px-4 py-3"
        style={{ borderBottom: '1px solid var(--border-1)', background: 'var(--bg-1)' }}
      >
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#ff5f56' }} />
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#ffbd2e' }} />
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#27c93f' }} />
        <span
          className="ml-4 text-[11px] font-mono"
          style={{ color: 'var(--text-3)' }}
        >
          rova · application_id=app_7f2a · Greenhouse · live
        </span>
      </div>

      <div className="p-6 space-y-3">
        {demoFrames.map((frame, i) => (
          <motion.div
            key={frame.label}
            initial={{ opacity: 0, x: -10 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: i * 0.25 }}
            className="flex items-start gap-3 p-3 rounded-lg"
            style={{ background: 'var(--bg-3)', border: '1px solid var(--border-1)' }}
          >
            <span
              className="text-[10px] font-mono font-semibold uppercase tracking-widest px-[8px] py-[3px] rounded-full mt-0.5 whitespace-nowrap"
              style={{
                background: 'rgba(255,255,255,0.04)',
                color: frame.tone,
                border: `1px solid ${frame.tone}33`,
              }}
            >
              {frame.label}
            </span>
            <p
              className="text-[13px] leading-relaxed"
              style={{ color: 'var(--text-1)' }}
            >
              {frame.text}
            </p>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  FAQ item                                                           */
/* ------------------------------------------------------------------ */

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
      className="w-full text-left p-5 rounded-[var(--radius-l)] transition-all duration-200"
      style={{
        background: 'var(--bg-2)',
        border: '1px solid var(--border-1)',
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <span
          className="text-[14px] font-semibold"
          style={{ color: 'var(--text-0)' }}
        >
          {q}
        </span>
        <ChevronDown
          className={`w-4 h-4 mt-1 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
          style={{ color: 'var(--text-3)' }}
        />
      </div>
      {open && (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 text-[13px] leading-relaxed"
          style={{ color: 'var(--text-2)' }}
        >
          {a}
        </motion.p>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Main page                                                          */
/* ------------------------------------------------------------------ */

export default function Home() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div
      className="flex flex-col min-h-screen overflow-x-hidden"
      style={{ background: 'var(--bg-0)', color: 'var(--text-1)' }}
    >
      {/* Ambient background gradients */}
      <div className="fixed inset-0 -z-10 pointer-events-none">
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 900,
            height: 600,
            background:
              'radial-gradient(ellipse at center, rgba(52,224,187,0.07), transparent 70%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '20%',
            right: 0,
            width: 600,
            height: 500,
            background:
              'radial-gradient(ellipse at center, rgba(244,162,58,0.04), transparent 70%)',
          }}
        />
      </div>

      {/* ============================================================ */}
      {/*  NAV                                                         */}
      {/* ============================================================ */}
      <nav
        className="w-full sticky top-0 z-50"
        style={{
          borderBottom: '1px solid var(--border-1)',
          background: 'rgba(8,9,11,0.85)',
          backdropFilter: 'blur(10px)',
        }}
      >
        <div className="max-w-6xl mx-auto flex items-center justify-between px-6 h-[60px]">
          {/* Brand */}
          <a href="/" className="flex items-center gap-[10px]">
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: 7,
                flexShrink: 0,
                position: 'relative',
                background:
                  'linear-gradient(135deg, var(--teal) 0%, var(--teal-dim) 100%)',
                boxShadow:
                  '0 0 20px var(--teal-glow), inset 0 1px 0 rgba(255,255,255,0.3)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 4,
                  borderRadius: 4,
                  background: 'var(--bg-0)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: 'var(--teal)',
                  zIndex: 2,
                  boxShadow: '0 0 10px var(--teal)',
                }}
              />
            </div>
            <span
              className="font-display font-semibold text-[18px] tracking-tight"
              style={{ color: 'var(--text-0)' }}
            >
              Rova
            </span>
          </a>

          {/* Desktop links */}
          <div className="hidden md:flex items-center gap-8">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-[13px] transition-colors"
                style={{ color: 'var(--text-3)' }}
                onMouseOver={(e) =>
                  (e.currentTarget.style.color = 'var(--text-0)')
                }
                onMouseOut={(e) =>
                  (e.currentTarget.style.color = 'var(--text-3)')
                }
              >
                {link.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {/* Sign in — secondary */}
            <a
              href="/login"
              data-testid="nav-signin"
              className="hidden md:inline-flex items-center px-3 py-2 rounded-lg text-[13px] font-medium transition-colors"
              style={{ color: 'var(--text-1)' }}
              onMouseOver={(e) => (e.currentTarget.style.color = 'var(--text-0)')}
              onMouseOut={(e) => (e.currentTarget.style.color = 'var(--text-1)')}
            >
              Sign in
            </a>
            {/* Sign up — primary */}
            <a
              href="/login?intent=signup"
              data-testid="nav-signup"
              className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all duration-150"
              style={{
                background: 'var(--teal)',
                color: '#062018',
                boxShadow:
                  '0 0 0 1px rgba(0,0,0,0.3), 0 8px 20px -8px rgba(52,224,187,0.5), inset 0 1px 0 rgba(255,255,255,0.3)',
              }}
              onMouseOver={(e) =>
                (e.currentTarget.style.background = '#47EAC5')
              }
              onMouseOut={(e) =>
                (e.currentTarget.style.background = 'var(--teal)')
              }
            >
              Sign up free
            </a>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-lg"
              style={{
                color: 'var(--text-2)',
                background: 'var(--bg-2)',
                border: '1px solid var(--border-1)',
              }}
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="md:hidden px-6 py-4 space-y-3"
            style={{
              borderTop: '1px solid var(--border-1)',
              background: 'var(--bg-1)',
            }}
          >
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="block text-[13px] py-2"
                style={{ color: 'var(--text-3)' }}
              >
                {link.label}
              </a>
            ))}
            <a
              href="/login"
              className="block text-center px-4 py-2.5 rounded-lg text-[13px] font-medium"
              style={{
                background: 'var(--bg-3)',
                color: 'var(--text-1)',
                border: '1px solid var(--border-1)',
              }}
            >
              Sign in
            </a>
            <a
              href="/login?intent=signup"
              className="block text-center px-4 py-2.5 rounded-lg text-[13px] font-medium"
              style={{ background: 'var(--teal)', color: '#062018' }}
            >
              Sign up free
            </a>
          </motion.div>
        )}
      </nav>

      {/* ============================================================ */}
      {/*  HERO                                                        */}
      {/* ============================================================ */}
      <section className="flex flex-col items-center justify-center text-center px-6 pt-20 pb-14 sm:pt-28 sm:pb-20">
        <motion.div
          initial="hidden"
          animate="visible"
          variants={stagger}
          className="max-w-4xl mx-auto"
        >
          {/* Badge */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.6 }}
            className="inline-flex items-center gap-2 px-4 py-[6px] rounded-full text-[12px] font-semibold uppercase tracking-widest mb-8"
            style={{
              background: 'var(--teal-glow)',
              border: '1px solid rgba(52,224,187,0.25)',
              color: 'var(--teal)',
            }}
          >
            <span className="pulse-dot" />
            Agent-first job search
          </motion.div>

          {/* Headline */}
          <motion.h1
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="text-4xl sm:text-6xl lg:text-7xl font-bold tracking-tight leading-[1.1]"
            style={{
              color: 'var(--text-0)',
              fontFamily: 'var(--font-display)',
              letterSpacing: '-0.02em',
            }}
          >
            Your AI agent that
            <br />
            <span className="gradient-text">lands interviews.</span>
          </motion.h1>

          {/* Sub */}
          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="mt-6 text-lg sm:text-xl max-w-2xl mx-auto leading-relaxed"
            style={{ color: 'var(--text-2)' }}
          >
            Upload your resume — Rova matches you to live jobs on Greenhouse,
            Lever, Workday and LinkedIn, drafts your cover letter, and applies.
          </motion.p>

          {/* CTAs */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.3 }}
            className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4"
          >
            <a
              href="/login?intent=signup"
              data-testid="hero-cta-primary"
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl text-[14px] font-semibold transition-all duration-150"
              style={{
                background: 'var(--teal)',
                color: '#062018',
                boxShadow:
                  '0 0 0 1px rgba(0,0,0,0.3), 0 12px 28px -8px rgba(52,224,187,0.6), inset 0 1px 0 rgba(255,255,255,0.3)',
              }}
            >
              Upload resume — get matches
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="/jobright"
              className="inline-flex items-center gap-2 px-4 py-3.5 text-[14px] font-medium transition-colors"
              style={{ color: 'var(--text-1)' }}
            >
              or open dashboard →
            </a>
          </motion.div>

          {/* Trust line */}
          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.35 }}
            className="mt-5 text-[12px] flex items-center justify-center gap-2"
            style={{ color: 'var(--text-4)' }}
          >
            <Clock className="w-3 h-3" />
            7-day free trial on Launch · card on file · cancel anytime before day 8
          </motion.p>

          {/* Job-board strip */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="mt-12 flex items-center justify-center gap-5 sm:gap-7"
          >
            {platformIcons.map(({ label, live }) => (
              <div key={label} className="flex flex-col items-center gap-2 relative">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center transition-all duration-200 relative"
                  style={{
                    background: 'var(--bg-2)',
                    border: '1px solid var(--border-1)',
                    opacity: live ? 1 : 0.55,
                  }}
                >
                  <Briefcase
                    className="w-6 h-6"
                    style={{ color: 'var(--text-3)' }}
                  />
                </div>
                <span
                  className="text-[11px]"
                  style={{ color: 'var(--text-4)' }}
                >
                  {label}
                </span>
              </div>
            ))}
          </motion.div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  ANIMATED DEMO STRIP                                         */}
      {/* ============================================================ */}
      <section className="px-6 pb-20">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          <DemoStrip />
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  VALUE PROPS                                                 */}
      {/* ============================================================ */}
      <section
        className="py-20 sm:py-24 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-80px' }}
          variants={stagger}
          className="max-w-5xl mx-auto"
        >
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="text-center mb-14"
          >
            <h2
              className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-4"
              style={{
                color: 'var(--text-0)',
                fontFamily: 'var(--font-display)',
                letterSpacing: '-0.02em',
              }}
            >
              Why Rova
            </h2>
            <p className="text-[15px]" style={{ color: 'var(--text-3)' }}>
              Not another job board. An agent that finds, writes, and applies for you.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {valueProps.map((vp, i) => (
              <motion.div
                key={vp.title}
                variants={fadeUp}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="p-6 rounded-[var(--radius-l)]"
                style={{
                  background: 'var(--bg-2)',
                  border: '1px solid var(--border-1)',
                }}
              >
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center mb-4"
                  style={{ background: 'var(--bg-3)', color: 'var(--teal)' }}
                >
                  <vp.icon size={20} />
                </div>
                <h3
                  className="text-[15px] font-semibold mb-2"
                  style={{ color: 'var(--text-0)' }}
                >
                  {vp.title}
                </h3>
                <p
                  className="text-[13px] leading-relaxed"
                  style={{ color: 'var(--text-2)' }}
                >
                  {vp.desc}
                </p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  HOW IT WORKS                                                */}
      {/* ============================================================ */}
      <section
        id="how-it-works"
        className="py-20 sm:py-28 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-80px' }}
          variants={stagger}
          className="max-w-5xl mx-auto"
        >
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="text-center mb-14"
          >
            <h2
              className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-4"
              style={{
                color: 'var(--text-0)',
                fontFamily: 'var(--font-display)',
                letterSpacing: '-0.02em',
              }}
            >
              How it works
            </h2>
            <p className="text-[15px]" style={{ color: 'var(--text-3)' }}>
              Three steps. No spreadsheets, no copy-paste.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {steps.map((step, i) => (
              <motion.div
                key={step.title}
                variants={fadeUp}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="relative p-6 rounded-[var(--radius-l)]"
                style={{
                  background: 'var(--bg-2)',
                  border: '1px solid var(--border-1)',
                }}
              >
                <span
                  className="absolute top-4 right-4 text-[10px] font-mono font-semibold uppercase tracking-widest px-[6px] py-[2px] rounded-full"
                  style={{
                    background: 'var(--teal-glow)',
                    color: 'var(--teal)',
                    border: '1px solid rgba(52,224,187,0.25)',
                  }}
                >
                  {step.badge}
                </span>
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center mb-4"
                  style={{ background: 'var(--bg-3)', color: 'var(--teal)' }}
                >
                  <step.icon size={20} />
                </div>
                <h3
                  className="text-[15px] font-semibold mb-2"
                  style={{ color: 'var(--text-0)' }}
                >
                  {step.title}
                </h3>
                <p
                  className="text-[13px] leading-relaxed"
                  style={{ color: 'var(--text-2)' }}
                >
                  {step.desc}
                </p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  FEATURES                                                    */}
      {/* ============================================================ */}
      <section
        id="features"
        className="py-20 sm:py-28 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-80px' }}
          variants={stagger}
          className="max-w-5xl mx-auto"
        >
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="text-center mb-14"
          >
            <h2
              className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-4"
              style={{
                color: 'var(--text-0)',
                fontFamily: 'var(--font-display)',
                letterSpacing: '-0.02em',
              }}
            >
              Agent capabilities
            </h2>
            <p className="text-[15px]" style={{ color: 'var(--text-3)' }}>
              Live today across Greenhouse, Lever, Workday, and LinkedIn.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {features.map((f, i) => (
              <motion.div
                key={f.title}
                variants={fadeUp}
                transition={{ duration: 0.5, delay: i * 0.08 }}
                className="p-6 rounded-[var(--radius-l)]"
                style={{
                  background: 'var(--bg-2)',
                  border: '1px solid var(--border-1)',
                  opacity: f.live ? 1 : 0.72,
                }}
              >
                <div className="flex items-center gap-3 mb-3">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center"
                    style={{
                      background: 'var(--bg-3)',
                      color: f.live ? 'var(--teal)' : 'var(--text-3)',
                    }}
                  >
                    <f.icon size={20} />
                  </div>
                  <span
                    className="text-[10px] font-mono font-semibold uppercase tracking-widest px-[6px] py-[2px] rounded-full"
                    style={
                      f.live
                        ? {
                            background: 'var(--teal-glow)',
                            color: 'var(--teal)',
                            border: '1px solid rgba(52,224,187,0.25)',
                          }
                        : {
                            background: 'var(--bg-3)',
                            color: 'var(--text-3)',
                            border: '1px solid var(--border-1)',
                          }
                    }
                  >
                    {f.badge}
                  </span>
                </div>
                <h3
                  className="text-[15px] font-semibold mb-2"
                  style={{ color: 'var(--text-0)' }}
                >
                  {f.title}
                </h3>
                <p
                  className="text-[13px] leading-relaxed"
                  style={{ color: 'var(--text-2)' }}
                >
                  {f.desc}
                </p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  PRICING TEASER                                              */}
      {/* ============================================================ */}
      <section
        id="pricing"
        className="py-20 sm:py-28 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-80px' }}
          variants={stagger}
          className="max-w-5xl mx-auto"
        >
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="text-center mb-12"
          >
            <h2
              className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-4"
              style={{
                color: 'var(--text-0)',
                fontFamily: 'var(--font-display)',
                letterSpacing: '-0.02em',
              }}
            >
              Simple pricing
            </h2>
            <p className="text-[15px]" style={{ color: 'var(--text-3)' }}>
              Start with a 7-day trial on Launch. Card on file, cancel anytime before day 8.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {pricingTeasers.map((tier, i) => (
              <motion.div
                key={tier.id}
                variants={fadeUp}
                transition={{ duration: 0.5, delay: i * 0.08 }}
                className="p-6 rounded-[var(--radius-l)] flex flex-col"
                style={{
                  background: tier.highlight ? 'var(--bg-3)' : 'var(--bg-2)',
                  border: tier.highlight
                    ? '1px solid rgba(52,224,187,0.35)'
                    : '1px solid var(--border-1)',
                  boxShadow: tier.highlight
                    ? '0 0 40px -10px rgba(52,224,187,0.25)'
                    : 'none',
                }}
              >
                <div className="flex items-center gap-2 mb-3">
                  <h3
                    className="text-[18px] font-semibold"
                    style={{ color: 'var(--text-0)' }}
                  >
                    {tier.name}
                  </h3>
                  {tier.highlight && (
                    <span
                      className="text-[10px] font-mono font-semibold uppercase tracking-widest px-[6px] py-[2px] rounded-full"
                      style={{
                        background: 'var(--teal-glow)',
                        color: 'var(--teal)',
                        border: '1px solid rgba(52,224,187,0.25)',
                      }}
                    >
                      Popular
                    </span>
                  )}
                </div>
                <div className="mb-1">
                  <span
                    className="text-[22px] font-semibold"
                    style={{ color: 'var(--text-0)' }}
                  >
                    {tier.priceLine}
                  </span>
                </div>
                <p
                  className="text-[12px] mb-4"
                  style={{ color: 'var(--text-3)' }}
                >
                  {tier.subLine}
                </p>
                <p
                  className="text-[13px] leading-relaxed mb-6 flex-1"
                  style={{ color: 'var(--text-2)' }}
                >
                  {tier.blurb}
                </p>
                <a
                  href={tier.href}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-semibold transition-all duration-150"
                  style={
                    tier.highlight
                      ? {
                          background: 'var(--teal)',
                          color: '#062018',
                          boxShadow:
                            '0 8px 24px -8px rgba(52,224,187,0.5), inset 0 1px 0 rgba(255,255,255,0.3)',
                        }
                      : {
                          background: 'var(--bg-3)',
                          color: 'var(--text-0)',
                          border: '1px solid var(--border-2)',
                        }
                  }
                >
                  {tier.cta}
                  <ArrowRight className="w-4 h-4" />
                </a>
              </motion.div>
            ))}
          </div>

          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="text-center mt-10"
          >
            <a
              href="/jobright"
              className="text-[13px] underline underline-offset-4"
              style={{ color: 'var(--text-3)' }}
            >
              Compare all plans →
            </a>
          </motion.div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  FAQ                                                         */}
      {/* ============================================================ */}
      <section
        id="faq"
        className="py-20 sm:py-28 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-80px' }}
          variants={stagger}
          className="max-w-3xl mx-auto"
        >
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="text-center mb-12"
          >
            <h2
              className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-4"
              style={{
                color: 'var(--text-0)',
                fontFamily: 'var(--font-display)',
                letterSpacing: '-0.02em',
              }}
            >
              Frequently asked
            </h2>
            <p className="text-[15px]" style={{ color: 'var(--text-3)' }}>
              Short answers. If something is still unclear, email us.
            </p>
          </motion.div>

          <div className="space-y-3">
            {faqItems.map((item) => (
              <FaqItem key={item.q} q={item.q} a={item.a} />
            ))}
          </div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  FINAL CTA + WAITLIST                                        */}
      {/* ============================================================ */}
      <section
        className="py-20 sm:py-28 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-80px' }}
          variants={stagger}
          className="max-w-3xl mx-auto text-center"
        >
          <motion.h2
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-6"
            style={{
              color: 'var(--text-0)',
              fontFamily: 'var(--font-display)',
              letterSpacing: '-0.02em',
            }}
          >
            Ready to let the agent
            <br />
            <span className="gradient-text">do the applying?</span>
          </motion.h2>

          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-[15px] mb-10 max-w-xl mx-auto leading-relaxed"
            style={{ color: 'var(--text-3)' }}
          >
            Sign up in under a minute. Upload your resume. Start a 7-day trial.
            Cancel before day 8 and you pay nothing.
          </motion.p>

          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-14"
          >
            <a
              href="/login?intent=signup"
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl text-[14px] font-semibold transition-all duration-150"
              style={{
                background: 'var(--teal)',
                color: '#062018',
                boxShadow:
                  '0 0 0 1px rgba(0,0,0,0.3), 0 12px 28px -8px rgba(52,224,187,0.5), inset 0 1px 0 rgba(255,255,255,0.3)',
              }}
            >
              Upload resume — get matches
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="/jobright"
              className="text-[14px] font-medium"
              style={{ color: 'var(--text-1)' }}
            >
              or open dashboard →
            </a>
          </motion.div>

          {/* Waitlist — still wired to existing /api/waitlist endpoint */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="pt-10"
            id="waitlist"
            style={{ borderTop: '1px solid var(--border-1)' }}
          >
            <p
              className="text-[13px] mb-4"
              style={{ color: 'var(--text-4)' }}
            >
              Not ready? Join the waitlist for launches and discount codes:
            </p>
            <WaitlistForm />
          </motion.div>
        </motion.div>
      </section>

      {/* ============================================================ */}
      {/*  FOOTER                                                      */}
      {/* ============================================================ */}
      <footer
        className="py-12 px-6"
        style={{ borderTop: '1px solid var(--border-1)' }}
      >
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 mb-10">
            {/* Brand */}
            <div>
              <span className="font-display font-semibold text-[18px] gradient-text">
                Rova
              </span>
              <p
                className="text-[13px] mt-3 leading-relaxed"
                style={{ color: 'var(--text-4)' }}
              >
                Land interviews on autopilot. Resume → matches → cover letter → applied.
              </p>
            </div>

            {/* Product */}
            <div>
              <h4
                className="text-[11px] font-semibold uppercase tracking-widest mb-4"
                style={{ color: 'var(--text-2)' }}
              >
                Product
              </h4>
              <ul className="space-y-2">
                <li>
                  <a
                    href="#how-it-works"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    How it works
                  </a>
                </li>
                <li>
                  <a
                    href="#features"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    Features
                  </a>
                </li>
                <li>
                  <a
                    href="#pricing"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    Pricing
                  </a>
                </li>
              </ul>
            </div>

            {/* Company */}
            <div>
              <h4
                className="text-[11px] font-semibold uppercase tracking-widest mb-4"
                style={{ color: 'var(--text-2)' }}
              >
                Company
              </h4>
              <ul className="space-y-2">
                <li>
                  <a
                    href="/about"
                    data-testid="footer-about"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    About
                  </a>
                </li>
                <li>
                  <a
                    href="/blog"
                    data-testid="footer-blog"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    Blog
                  </a>
                </li>
                <li>
                  <a
                    href="mailto:hello@rova.so"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    Contact
                  </a>
                </li>
              </ul>
            </div>

            {/* Legal */}
            <div>
              <h4
                className="text-[11px] font-semibold uppercase tracking-widest mb-4"
                style={{ color: 'var(--text-2)' }}
              >
                Legal
              </h4>
              <ul className="space-y-2">
                <li>
                  <a
                    href="/legal/privacy"
                    data-testid="footer-privacy"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a
                    href="/legal/terms"
                    data-testid="footer-terms"
                    className="text-[13px]"
                    style={{ color: 'var(--text-4)' }}
                  >
                    Terms of Service
                  </a>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom bar */}
          <div
            className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4"
            style={{ borderTop: '1px solid var(--border-1)' }}
          >
            <p
              className="text-[12px]"
              style={{ color: 'var(--text-4)' }}
            >
              © 2026 Rova. All rights reserved.
            </p>
            <div className="flex items-center gap-5" aria-label="Rova links">
              <a
                href="/jobright"
                className="text-[12px] transition-colors"
                style={{ color: 'var(--text-4)' }}
              >
                Dashboard
              </a>
              <a
                href="mailto:hello@rova.so"
                className="text-[12px] transition-colors"
                style={{ color: 'var(--text-4)' }}
              >
                Contact
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
