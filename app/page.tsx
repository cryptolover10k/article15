import { UploadForm } from "@/components/UploadForm";

/** The 8 Article 15 items, spec §10.5 screen 1 (right ink panel). */
const ARTICLE_15_ITEMS = [
  "A copy of your personal data",
  "Why they use it",
  "What kinds of data they hold",
  "Who they share it with",
  "How long they keep it",
  "Where they got data you didn't give them",
  "Whether automated decisions or profiling are used",
  "Your rights to correct, delete, object and complain",
];

/** Screen 1 · Upload (spec §10.5). Static in Milestone 1. */
export default function UploadPage() {
  return (
    <div className="mx-auto max-w-content px-5 py-10 sm:px-10 sm:py-14">
      <div className="grid gap-10 lg:grid-cols-[1fr_380px] lg:gap-14">
        <div>
          <p className="font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-muted">
            Right of access · GDPR Article 15
          </p>
          <h1 className="mt-4 font-display text-[40px] font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-[52px]">
            Did they send you all your data?
          </h1>
          <p className="mt-5 max-w-[560px] text-[17px] leading-relaxed text-text-2">
            Upload the data export a company sent you. Article 15 checks it
            against the law and against the company&rsquo;s own privacy
            policy, then drafts a follow-up for anything missing.
          </p>

          <div id="how-it-works" className="mt-9">
            <UploadForm />
          </div>
        </div>

        {/* Right ink panel */}
        <aside
          id="your-rights"
          className="panel-bordered h-fit rounded-card bg-panel p-7 text-[#F7F6F2] sm:p-9"
        >
          <h2 className="font-display text-[22px] font-semibold leading-snug">
            Under Article 15, a company must give you:
          </h2>
          <ul className="mt-6 space-y-4">
            {ARTICLE_15_ITEMS.map((item, i) => (
              <li key={item} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-[7px] h-3 w-3 shrink-0 rounded-square bg-[#F7F6F2]"
                />
                <span className="text-[15px] leading-snug">
                  <span className="sr-only">{`Item ${i + 1}: `}</span>
                  {item}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-8 border-t border-white/15 pt-5 text-[13px] leading-relaxed text-[#C4C9D0]">
            Article 15 checks each item and shows its evidence. It flags what
            looks missing; it is not legal advice.
          </p>
        </aside>
      </div>
    </div>
  );
}
