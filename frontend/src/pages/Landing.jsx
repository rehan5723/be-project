import React from 'react'
import { Link } from 'react-router-dom'
import { FileText, Stethoscope, Building2, ArrowRight, Activity, CheckCircle2 } from 'lucide-react'

const CAPABILITIES = [
  {
    icon: FileText,
    title: 'Medical Report Analysis',
    subtitle: 'Blood tests · Lab reports · Parameters',
    description:
      'Upload your blood tests or laboratory reports. Get AI-assisted extraction of parameters, reference-range comparisons, and plain-language explanations.',
    bg: 'bg-brand-50',
    border: 'border-brand-100',
    iconColor: 'text-brand-500',
    features: ['18+ parameter types', 'Reference range comparison', 'Urgency categorisation'],
  },
  {
    icon: Stethoscope,
    title: 'Dermatology Analysis',
    subtitle: 'Skin images · Symptom description',
    description:
      'Upload a photo of a skin concern or describe your symptoms in plain text. Receive AI-assisted possible condition matches and guidance on when to seek care.',
    bg: 'bg-violet-50',
    border: 'border-violet-100',
    iconColor: 'text-violet-600',
    features: ['Image or text input', 'Possible condition matches', 'Confidence indicators'],
  },
  {
    icon: Building2,
    title: 'Government Healthcare Support',
    subtitle: 'Schemes · Eligibility · Benefits',
    description:
      'Enter basic information about yourself and discover potentially relevant central and state government healthcare schemes such as Ayushman Bharat.',
    bg: 'bg-amber-50',
    border: 'border-amber-100',
    iconColor: 'text-amber-600',
    features: ['Central + state schemes', 'Eligibility guidance', 'Application information'],
  },
]

export default function Landing() {
  return (
    <div className="min-h-screen bg-surface-50 text-ink-900 flex flex-col">
      {/* Navbar */}
      <header className="bg-white border-b border-surface-200">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-brand-500 flex items-center justify-center">
              <Activity size={16} className="text-white" />
            </div>
            <span className="text-[16px] font-bold text-brand-600 tracking-tight">
              Swasthya Setu
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="px-4 h-9 inline-flex items-center text-[13px] font-semibold text-ink-700 rounded-xl hover:bg-surface-100 transition-colors"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="px-4 h-9 inline-flex items-center text-[13px] font-semibold text-white bg-brand-500 hover:bg-brand-600 rounded-xl transition-colors"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="max-w-5xl mx-auto px-6 pt-16 pb-14 text-center">
          <h1 className="text-[34px] sm:text-[42px] font-bold text-ink-900 leading-tight max-w-2xl mx-auto">
            Understand your health reports in plain language
          </h1>
          <p className="text-[15px] text-ink-500 mt-4 max-w-xl mx-auto leading-relaxed">
            Swasthya Setu helps you review lab reports, check skin concerns, and find relevant government healthcare schemes in one place.
          </p>
          <div className="mt-8 flex items-center justify-center gap-3">
            <Link
              to="/register"
              className="inline-flex items-center gap-2 px-6 h-11 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[14px] font-semibold transition-colors"
            >
              Get Started <ArrowRight size={16} />
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center px-6 h-11 rounded-xl bg-white border border-surface-200 hover:bg-surface-100 text-ink-700 text-[14px] font-semibold transition-colors"
            >
              Sign In
            </Link>
          </div>
        </section>

        {/* Capabilities */}
        <section className="max-w-5xl mx-auto px-6 pb-20">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {CAPABILITIES.map(({ icon: Icon, title, subtitle, description, bg, border, iconColor, features }) => (
              <div
                key={title}
                className="bg-white rounded-2xl border border-surface-200 p-6 flex flex-col"
              >
                <div className={`w-10 h-10 rounded-xl ${bg} border ${border} flex items-center justify-center mb-4`}>
                  <Icon size={20} className={iconColor} />
                </div>
                <h2 className="text-[16px] font-bold text-ink-900">{title}</h2>
                <p className="text-[12px] text-ink-400 mt-0.5 mb-3">{subtitle}</p>
                <p className="text-[13px] text-ink-500 leading-relaxed mb-4 flex-1">
                  {description}
                </p>
                <ul className="flex flex-col gap-1.5 pt-3 border-t border-surface-100">
                  {features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-[12px] text-ink-600">
                      <CheckCircle2 size={14} className={iconColor} />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-surface-200 py-6 px-6">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-ink-400">
          <span>Swasthya Setu · AI-Assisted Healthcare Navigation</span>
          <span>For informational use only — not a substitute for professional medical advice.</span>
        </div>
      </footer>
    </div>
  )
}
