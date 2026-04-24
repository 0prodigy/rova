'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Users,
  Camera,
  Inbox,
  Brain,
  Target,
  Menu,
  X,
  Zap,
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
    title: 'Goal-driven',
    desc: 'Tell Rova the outcome — "book 5 podcast interviews this month" — not the task. The agent plans the path itself.',
  },
  {
    icon: Zap,
    title: 'Autonomous',
    desc: "Rova researches prospects, drafts outreach, schedules content, and executes across LinkedIn and Instagram while you sleep.",
  },
  {
    icon: CheckCircle2,
    title: 'Human-in-the-loop',
    desc: "Every outbound action waits for your approval. You stay in control; Rova does the work.",
  },
];

/* ------------------------------------------------------------------ */
/*  Features (live vs. coming soon)                                    */
/* ------------------------------------------------------------------ */

const features = [
  {
    icon: Users,
    title: 'LinkedIn Interview Agent',
    desc: 'Rova identifies relevant podcast hosts, drafts personalised outreach, and hands off to you for one-click approval.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Camera,
    title: 'Instagram Collab Agent',
    desc: 'Monitors niche hashtags and engagement signals, finds collab-ready creators, writes DM pitches in your brand voice.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Inbox,
    title: 'Unified approval queue',
    desc: 'Every approval, reply, and pending action in one feed. No platform-hopping.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Brain,
    title: 'Memory that compounds',
    desc: 'Each correction writes into long-term memory. Every run smarter than the last.',
    badge: 'Live',
    live: true,
  },
  {
    icon: Sparkles,
    title: 'X / Bluesky agents',
    desc: 'Short-form thread building and community engagement on the timeline platforms.',
    badge: 'Soon',
    live: false,
  },
  {
    icon: Camera,
    title: 'Media generation',
    desc: 'On-demand images, GIFs, and short video — generated inside the agent loop.',
    badge: 'Soon',
    live: false,
  },
];

/* ------------------------------------------------------------------ */
/*  How it works steps                                                 */
/* ------------------------------------------------------------------ */

const steps = [
  {
    icon: Target,
    title: 'Set a goal',
    desc: 'Pick an outcome — interviews, collabs, follower growth. Answer a short quiz so Rova knows your brand voice and constraints.',
    badge: 'Step 1',
  },
  {
    icon: Zap,
    title: 'Rova plans & drafts',
    desc: 'The agent researches prospects, writes outreach, schedules content, and logs every thought → action → outcome.',
    badge: 'Step 2',
  },
  {
    icon: CheckCircle2,
    title: 'You approve, Rova acts',
    desc: 'Review the queue. Approve, edit, or reject. Nothing goes out without your sign-off — unless you opt into auto-post per platform.',
    badge: 'Step 3',
  },
];

/* ------------------------------------------------------------------ */
/*  Pricing teaser tiers (mirrors PRICING_TIERS shape at summary level)*/
/* ------------------------------------------------------------------ */

const pricingTeasers = [
  {
    id: 'launch',
    name: 'Launch',
    priceLine: '7-day free trial',
    subLine: 'Then from ₹499 / $9 per month',
    blurb: 'One goal at a time, one platform, full approval queue.',
    cta: 'Start 7-day trial',
    href: '/login?intent=signup&plan=launch',
    highlight: false,
  },
  {
    id: 'growth',
    name: 'Growth',
    priceLine: '₹999 / $19 per month',
    subLine: 'Billed monthly or yearly',
    blurb: 'Three active goals, multi-platform, memory roll-ups.',
    cta: 'Start with Growth',
    href: '/login?intent=signup&plan=growth',
    highlight: true,
  },
  {
    id: 'scale',
    name: 'Scale',
    priceLine: '₹1,999 / $39 per month',
    subLine: 'Billed monthly or yearly',
    blurb: 'Everything in Growth plus higher rate limits and priority support.',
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
    q: 'Will Rova post without asking me?',
    a: "No — not unless you explicitly turn on auto-post for a specific platform in Settings. By default every outbound action waits in your approval queue.",
  },
  {
    q: 'Which platforms does Rova support today?',
    a: 'LinkedIn and Instagram are fully live end-to-end. X and Bluesky agents are next on the roadmap; you can already connect those accounts and see read-only activity.',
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
    q: 'How is this different from Buffer / Later / Hootsuite?',
    a: "Those are schedulers — you still write every post. Rova is an agent that drives toward an outcome: it researches, drafts, adapts based on what works, and you just approve. A scheduler moves posts onto a calendar; Rova moves the needle on your goal.",
  },
  {
    q: 'What data do you store?',
    a: "Your connected-account metadata (never passwords), generated drafts, approval history, and agent memory scoped to your user. See our privacy policy for the full breakdown.",
  },
  {
    q: "Do I need to bring my own API keys?",
    a: "LLM calls are on us, within fair-use caps per tier. Platform connections are handled directly — no third-party social API key required.",
  },
];

/* ------------------------------------------------------------------ */
/*  Platform icons                                                     */
/* ------------------------------------------------------------------ */

function LinkedInIcon({ className, style }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  );
}

function InstagramIcon({ className, style }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
    </svg>
  );
}

function TwitterIcon({ className, style }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function BlueskyIcon({ className, style }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.785 2.627 3.6 3.503 6.204 3.254-4.603.656-6.009 3.358-3.376 6.074 4.29 3.398 7.463-1.27 8.548-4.09.1-.259.163-.423.196-.518a.66.66 0 01.008 0c.033.095.096.259.196.518 1.085 2.82 4.258 7.488 8.548 4.09 2.633-2.716 1.227-5.418-3.376-6.074 2.604.249 5.42-.627 6.204-3.254.246-.829.624-5.789.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8z" />
    </svg>
  );
}

const platformIcons = [
  { Icon: LinkedInIcon, label: 'LinkedIn', live: true },
  { Icon: InstagramIcon, label: 'Instagram', live: true },
  { Icon: TwitterIcon, label: 'X / Twitter', live: false },
  { Icon: BlueskyIcon, label: 'Bluesky', live: false },
];

/* ------------------------------------------------------------------ */
/*  Animated demo strip (thought → action → outcome)                   */
/* ------------------------------------------------------------------ */

const demoFrames = [
  {
    label: 'Thought',
    text: "Paul Millerd runs a top-100 solo-creator podcast. His last 3 guests mapped to my ICP.",
    tone: 'var(--teal)',
  },
  {
    label: 'Action',
    text: "DM drafted → queued for approval (LinkedIn / @paulmillerd).",
    tone: '#F4A23A',
  },
  {
    label: 'Outcome',
    text: "Approved at 09:12 · Sent · Reply received 2h later.",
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
          rova · agent_run_id=run_7f2a · LinkedIn Interview Agent · live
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
            Agent-first social growth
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
            Your AI employee
            <br />
            for <span className="gradient-text">social growth.</span>
          </motion.h1>

          {/* Sub */}
          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="mt-6 text-lg sm:text-xl max-w-2xl mx-auto leading-relaxed"
            style={{ color: 'var(--text-2)' }}
          >
            Rova drives your goal autonomously — from audience research to DMs —
            with a one-click approval queue keeping you in the loop.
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
              Sign up free
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="/login"
              className="inline-flex items-center gap-2 px-4 py-3.5 text-[14px] font-medium transition-colors"
              style={{ color: 'var(--text-1)' }}
            >
              or sign in →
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

          {/* Platform icons */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="mt-12 flex items-center justify-center gap-5 sm:gap-7"
          >
            {platformIcons.map(({ Icon, label, live }) => (
              <div key={label} className="flex flex-col items-center gap-2 relative">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center transition-all duration-200 relative"
                  style={{
                    background: 'var(--bg-2)',
                    border: '1px solid var(--border-1)',
                    opacity: live ? 1 : 0.55,
                  }}
                >
                  <Icon
                    className="w-6 h-6"
                    style={{ color: 'var(--text-3)' }}
                  />
                  {!live && (
                    <span
                      className="absolute -top-2 -right-2 text-[9px] font-mono font-semibold uppercase tracking-wider px-[6px] py-[2px] rounded-full"
                      style={{
                        background: 'var(--bg-3)',
                        color: 'var(--text-3)',
                        border: '1px solid var(--border-1)',
                      }}
                    >
                      Soon
                    </span>
                  )}
                </div>
                <span
                  className="text-[11px]"
                  style={{ color: live ? 'var(--text-4)' : 'var(--text-4)' }}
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
              Not another scheduler. An employee that moves the needle.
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
              Three steps. No learning curve.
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
              Live today on LinkedIn + Instagram. More platforms and media tools rolling out.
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
              href="/dashboard/pricing"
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
            <span className="gradient-text">do the work?</span>
          </motion.h2>

          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-[15px] mb-10 max-w-xl mx-auto leading-relaxed"
            style={{ color: 'var(--text-3)' }}
          >
            Sign up in under a minute. Start a 7-day trial. Cancel before day 8
            and you pay nothing.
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
              Sign up free
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="/login"
              className="text-[14px] font-medium"
              style={{ color: 'var(--text-1)' }}
            >
              or sign in →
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
                Your AI employee for social growth. Goal-driven, autonomous,
                human-in-the-loop.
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
            <div className="flex items-center gap-5" aria-label="Rova social links">
              <a
                href="https://twitter.com/rovaagent"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors"
                style={{ color: 'var(--text-4)' }}
                aria-label="Rova on X / Twitter"
              >
                <TwitterIcon className="w-4 h-4" />
              </a>
              <a
                href="https://www.linkedin.com/company/rovaagent"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors"
                style={{ color: 'var(--text-4)' }}
                aria-label="Rova on LinkedIn"
              >
                <LinkedInIcon className="w-4 h-4" />
              </a>
              <a
                href="https://instagram.com/rovaagent"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors"
                style={{ color: 'var(--text-4)' }}
                aria-label="Rova on Instagram"
              >
                <InstagramIcon className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
