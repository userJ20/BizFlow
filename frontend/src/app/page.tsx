import Link from "next/link";

const CAPABILITIES = [
  {
    title: "Business Operations",
    description:
      "Manage Trading, Brokerage, Jewellery, Customers and Suppliers.",
  },
  {
    title: "Financial Management",
    description:
      "Manage payments, receivables, payables, Cash Book, Bank Book and ledgers.",
  },
  {
    title: "Business Overview",
    description:
      "Track business activity, due dates, notifications and financial reports.",
  },
] as const;

export default function WelcomePage() {
  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-3 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-label="BizFlow home"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--accent)]">
              B
            </span>
            <span className="text-xs font-semibold tracking-[0.26em] text-[var(--foreground)]">
              BIZFLOW
            </span>
          </Link>
          <span className="hidden text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--muted)] sm:block">
            Private workspace
          </span>
        </header>

        <div className="flex flex-1 flex-col justify-center py-14 lg:py-12">
          <section className="max-w-2xl">
            <div className="mb-6 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--accent)]">
              <span className="h-px w-8 bg-[var(--border)]" />
              BUSINESS MANAGEMENT, REFINED.
            </div>

            <h1 className="text-4xl font-medium leading-[1.08] tracking-[-0.03em] text-[var(--foreground)] sm:text-5xl lg:text-6xl">
              Welcome to BizFlow.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-7 text-[var(--muted)] sm:text-lg sm:leading-8">
              One workspace to manage your business operations, financial records
              and transactions with clarity and control.
            </p>

            <div className="mt-8">
              <Link
                href="/login"
                className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-lg bg-[var(--foreground)] px-6 py-3 text-sm font-semibold text-[var(--background)] transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]"
              >
                <span>Continue to BizFlow</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </section>

          <section
            aria-label="Platform capabilities"
            className="mt-14 grid gap-6 border-t border-[var(--border)] pt-10 sm:grid-cols-3 sm:gap-8"
          >
            {CAPABILITIES.map((item) => (
              <div key={item.title} className="space-y-2">
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-[var(--foreground)]">
                  {item.title}
                </h2>
                <p className="text-sm leading-6 text-[var(--muted)]">
                  {item.description}
                </p>
              </div>
            ))}
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-5 text-xs text-[var(--muted)]">
          <span>BizFlow · Private business workspace</span>
          <span>Protected by Google OAuth 2.0</span>
        </footer>
      </div>
    </main>
  );
}
