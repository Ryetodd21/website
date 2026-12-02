import { ChevronDown } from "lucide-react";
import { CHANGELOG, KIND_DOT, KIND_LABEL } from "./_data";

// ─── Changelog list — Server / ML / Website / Android ─────────────────────
// Setiap kanal adalah blok terpisah dengan daftar versi yang dapat
// diperluas (accordion). Versi paling atas otomatis terbuka.

// Tabel KIND_LABEL + KIND_DOT dipindahkan ke `_data.ts` agar bisa
// dibagikan tanpa duplikasi. Impor di sini.

export function ChangelogList() {
  return (
    <div className="grid lg:grid-cols-2 gap-x-12 gap-y-16">
      {CHANGELOG.map((channel, idx) => (
        <ChangelogChannelBlock
          key={channel.channel}
          channel={channel}
          delay={idx * 80}
        />
      ))}
    </div>
  );
}

function ChangelogChannelBlock({
  channel,
  delay,
}: {
  channel: (typeof CHANGELOG)[number];
  delay: number;
}) {
  return (
    <section
      className="animate-fade-up"
      style={{ animationDelay: `${delay}ms` }}
    >
      <header className="flex items-baseline justify-between gap-3 mb-4 pb-4 border-b border-hairline">
        <div className="min-w-0">
          <span className="eyebrow-sm text-ink tabular-nums">
            {channel.channel.toUpperCase()}
          </span>
          <h2 className="display-sans text-2xl sm:text-3xl text-ink mt-1 leading-tight">
            {channel.title}
          </h2>
        </div>
        <span className="font-mono text-[11px] text-ink/55 shrink-0">
          {channel.versions.length} catatan
        </span>
      </header>

      <p className="text-sm text-ink/65 leading-relaxed mb-6">{channel.blurb}</p>

      <ol className="space-y-5">
        {channel.versions.map((v, index) => {
          return (
            <li
              key={v.version}
              className="border border-hairline bg-paper transition-shadow hover:shadow-[var(--shadow-card)]"
            >
              <details name={channel.channel} open={index === 0} className="group">
              <summary
                className="flex w-full cursor-pointer list-none items-start gap-4 px-5 py-4 text-left [&::-webkit-details-marker]:hidden"
              >
                <span className="font-mono text-[11px] text-ink/45 shrink-0 tabular-nums mt-1 w-16">
                  {v.version}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block display-sans text-base text-ink leading-tight">
                    {v.highlight}
                  </span>
                  <span className="block text-[11px] text-ink/55 mt-1.5 font-mono">
                    {v.date} · {v.changes.length} butir
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="mt-1 h-4 w-4 shrink-0 text-ink/65 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  strokeWidth={2}
                />
              </summary>
                <div className="px-5 pb-5 pt-1 border-t border-hairline bg-paper">
                  <ul className="space-y-2.5">
                    {v.changes.map((c, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-3 text-sm text-ink/80 leading-relaxed"
                      >
                        <span className="mt-1.5 shrink-0 inline-flex items-center gap-2 min-w-[110px]">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${KIND_DOT[c.kind]}`}
                          />
                          <span className="eyebrow-sm text-ink/70 tabular-nums">
                            {KIND_LABEL[c.kind]}
                          </span>
                        </span>
                        <span className="flex-1 min-w-0">{c.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
