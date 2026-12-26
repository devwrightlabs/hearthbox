import { useState } from 'react';
import { CheckCircle2, HelpCircle, Send, ShieldCheck } from 'lucide-react';
import { ErrorBanner } from '../components/StateViews';

interface SupportPageProps {
  onToast: (kind: 'success' | 'error', text: string) => void;
}

const FAQS = [
  {
    q: 'Do my parents or grandparents need a Pi account to add a recipe?',
    a: 'No! Generate a Signed Guest Link from your Family Box. Relatives open it on any phone browser to cook, read, or leave a recipe variation or memory note without downloading an app.',
  },
  {
    q: 'Will my family recipes ever disappear behind a paywall?',
    a: 'Never. You can export your entire box as a printable PDF Keepsake Cookbook or a full JSON backup file anytime with one tap.',
  },
  {
    q: 'How does the Pi-Verified Family Seal work?',
    a: 'It uses a small one-time non-custodial Pi micro-utility via PegPay to timestamp your recipe with your Pi @username, relative lineage, and a permanent verification hash printed on the cookbook card.',
  },
  {
    q: 'Does HearthBox ever ask for my Pi wallet passphrase?',
    a: 'Never. HearthBox is strictly non-custodial and uses official Pi Browser authentication and PegPay quotes only.',
  },
];

export function SupportPage({ onToast }: SupportPageProps) {
  const [topic, setTopic] = useState<'Feedback' | 'Bug Report' | 'Feature Idea'>('Feedback');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 8) {
      setError('Please write at least a short sentence so our team can help.');
      return;
    }
    setError(null);
    setSubmitted(true);
    setMessage('');
    onToast('success', 'Thanks! Your note was logged for the DevWright Labs team.');
  }

  return (
    <div className="space-y-5">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B8502A]/10 px-3 py-1 text-xs font-bold text-[#B8502A]">
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          HearthBox Support &amp; Feedback Hub
        </span>
        <h1 className="font-editorial mt-2 text-2xl font-bold text-[#2C221E]">
          How can we help your family?
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[#6E5D55]">
          Tell us what would make HearthBox easier for your relatives to use during Sunday dinner or
          holiday prep.
        </p>
      </div>

      {/* Feedback Form */}
      <section className="rounded-3xl border border-[#E8DDD0] bg-white p-4 shadow-xs">
        <h2 className="font-editorial text-lg font-bold text-[#2C221E]">Send a note to the team</h2>

        {submitted && (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-[#B8D6C3] bg-[#EEF7F1] p-3.5 text-xs text-[#224A34]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3D6B52]" aria-hidden="true" />
            <div>
              <p className="font-bold">Feedback received!</p>
              <p className="mt-0.5">
                We read every suggestion from Pioneers and family cooks.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3">
            <ErrorBanner message={error} onDismiss={() => setError(null)} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {(['Feedback', 'Feature Idea', 'Bug Report'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTopic(t)}
                className={`min-h-[44px] rounded-xl px-2 text-xs font-bold transition ${
                  topic === t
                    ? 'bg-[#2C221E] text-white'
                    : 'bg-[#F5EFE6] text-[#6E5D55] hover:text-[#2C221E]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="support-message" className="block text-xs font-bold text-[#2C221E]">
              Your message
            </label>
            <textarea
              id="support-message"
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Add a button to print 4x6 index cards for Grandma..."
              className="mt-1.5 w-full rounded-2xl border border-[#E8DDD0] bg-[#FBF7F0] p-3 text-sm text-[#2C221E] placeholder:text-[#9A897E]"
            />
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#B8502A] px-4 text-sm font-extrabold text-white transition hover:bg-[#963E1E]"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            Send {topic}
          </button>
        </form>
      </section>

      {/* FAQs */}
      <section className="space-y-2.5">
        <h2 className="font-editorial text-lg font-bold text-[#2C221E]">Common Questions</h2>
        {FAQS.map((item) => (
          <details
            key={item.q}
            className="group rounded-2xl border border-[#E8DDD0] bg-white p-4"
          >
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-[#2C221E]">
              <span>{item.q}</span>
              <span className="text-[#B8502A] transition group-open:rotate-45">+</span>
            </summary>
            <p className="mt-2.5 text-xs leading-relaxed text-[#6E5D55]">{item.a}</p>
          </details>
        ))}
      </section>

      <div className="flex items-center gap-2.5 rounded-2xl border border-[#D4E4DA] bg-[#EEF7F1] p-3.5 text-xs text-[#224A34]">
        <ShieldCheck className="h-5 w-5 shrink-0 text-[#3D6B52]" aria-hidden="true" />
        <p className="leading-relaxed">
          Built by <strong>DevWright Labs</strong> for the Pi ecosystem. Non-custodial • Pi Auth
          only • Powered by PegPay.
        </p>
      </div>
    </div>
  );
}
