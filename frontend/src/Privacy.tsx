import type { ReactNode } from 'react'
import { FEEDBACK_URL, homeUrl } from './lib/routes'
import { SPACE_NAME } from './separation/onlineSeparator'

// The privacy page at /privacy. Keep it true: when musict starts talking to another service, or
// the online GPU moves to our own Space, update the text and the date.

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl p-4 sm:p-6">
      <article className="neu-raised rounded-[32px] p-6 text-sm leading-relaxed text-muted sm:p-10">
        <a href={homeUrl()} className="text-xs text-accent hover:underline">
          ← Back to musict
        </a>
        <h1 className="mt-4 text-2xl font-bold text-ink">Privacy</h1>
        <p className="mt-1 text-xs">Last updated December 20, 2026</p>
        <p className="mt-4 text-ink">
          musict is a free personal project. It has no accounts and no ads, and your songs stay on your device unless you choose to upload one.
        </p>

        <Section title="What stays on your device">
          <p>
            Songs you open, separated stems, sections, loops and settings are saved in your browser, so they're there next time. musict keeps
            your 8 most recent songs. Remove one from the Recent list to delete its saved file and stems, or clear this site's data in your
            browser to delete everything.
          </p>
        </Section>

        <Section title="If you choose the online GPU">
          <p>
            On slower computers, musict may offer to separate a song online. Only if you agree, a copy of that song's audio, without its file
            name, goes to <Link href={`https://huggingface.co/spaces/${SPACE_NAME}`}>{SPACE_NAME}</Link>, a service on Hugging Face that musict
            doesn't run. It may not delete the song right away.
          </p>
        </Section>

        <Section title="YouTube videos">
          <p>
            YouTube links play in YouTube's own player, which uses YouTube's API services. YouTube receives your IP address and what you watch,
            and may use cookies. By playing a video you agree to the{' '}
            <Link href="https://www.youtube.com/t/terms">YouTube Terms of Service</Link>. Google's{' '}
            <Link href="https://policies.google.com/privacy">Privacy Policy</Link> covers that data. musict saves only the link, the title and
            your own work on the video, in your browser.
          </p>
        </Section>

        <Section title="Visits and other services">
          <p>
            Cloudflare hosts this site and counts visits without cookies. I see totals, such as page views, countries and browsers, not who you
            are or what you play.
          </p>
          <p className="mt-2">
            Your browser also downloads fonts from Google, and, when you separate stems, the AI model from Hugging Face and the software that runs
            it from jsDelivr. Like any website you visit, these services can see your IP address.
          </p>
        </Section>

        <Section title="Feedback">
          <p>
            The <Link href={FEEDBACK_URL}>feedback form</Link> is a Google Form. I use the answers only to improve musict, and your email, if you
            leave one, only to reply. Use the same form to ask a privacy question or to have your answers deleted.
          </p>
        </Section>

        <Section title="Music you open">
          <p>Please only use songs you have the right to use.</p>
        </Section>
      </article>
    </main>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-1.5 text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
      {children}
    </a>
  )
}
