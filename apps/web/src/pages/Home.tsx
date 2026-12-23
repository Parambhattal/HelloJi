import { Button, Faq } from "@helloji/ui";
import { AnimatePresence, motion } from "framer-motion";
import { MessageSquareText, Mic, Video } from "lucide-react";
import { Link } from "react-router";
import { HelloMap } from "../components/landing/HelloMap";
import { InterestPicker } from "../components/matchmaking/PreferencePanel";
import { usePrefs } from "../stores/prefs";
import { useSession } from "../stores/session";
import { useT } from "../utils/i18n";
import { useOnline } from "./Chat";

const wrap = "mx-auto w-full max-w-7xl px-5 sm:px-6";
export const STEPS = [["Check in", "Tell us you're an adult and agree to be decent. No email, no phone number, no name."], ["Choose how to talk", "Video, voice or text. Add interests, a language or a country if you care who you meet."], ["Say hello", "We find someone who fits. Stay as long as you like, or press Next to meet someone else."]] as const;
const SAFETY = [["Your address stays hidden", "Calls go through our relay, so strangers can't see your IP address."], ["Blurred until you say so", "A stranger's video starts blurred. You decide when to look."], ["Nothing is recorded by us", "Video and voice are encrypted and never saved. Text disappears when you leave."], ["Report or block in two taps", "It ends the conversation and you won't meet them again. People, not just software, review reports."]] as const;
const FAQ = [
  { q: "Do I need an account?", a: "No. You can chat as a guest. An account lets you add friends, save preferences and keep your block list." },
  { q: "Am I anonymous?", a: <>To the people you meet, yes: they see a made-up name, and your country only if you choose to show it. Our servers still handle some technical data to run the service. The <Link className="text-brand-text underline" to="/privacy">privacy policy</Link> lists exactly what.</> },
  { q: "Can someone record me?", a: "We don't record calls, but we can't stop someone from filming their own screen. Don't show or say anything you wouldn't want shared." },
  { q: "Why am I waiting?", a: "Someone needs to be looking at the same time as you. If you've set strict filters, loosening them helps most." },
  { q: "Is it free?", a: "Yes. Safety features will always be free." },
];
export function Home() {
  const t = useT(), online = useOnline(), interests = useSession((s) => s.interests), picked = usePrefs((s) => s.match.interests);
  const names = picked.map((s) => interests.find((i) => i.slug === s)?.label).filter(Boolean) as string[];
  return (
    <>
      <section className="relative isolate overflow-hidden">
        <HelloMap className="absolute -z-10 max-md:-left-[35%] max-md:top-6 max-md:h-[17rem] max-md:w-[170%] md:-right-[12%] md:top-1/2 md:h-[min(46rem,56vw)] md:w-[min(92rem,108%)] md:-translate-y-1/2 md:[mask-image:linear-gradient(90deg,transparent_12%,rgb(0_0_0/.45)_34%,#000_52%)]" />
        <div className={`${wrap} flex min-h-[min(46rem,calc(100dvh-4rem))] flex-col justify-end pb-12 pt-72 md:justify-center md:py-20`}>
          <h1 className="max-w-[11ch] text-[clamp(2.9rem,7.4vw,6.25rem)] font-extrabold leading-[0.98] tracking-[-0.045em]">{t("The world is one Hello away.")}</h1>
          <p className="mt-6 max-w-[44ch] text-lg text-soft md:text-xl">{t("Meet strangers, discover cultures, share stories and create meaningful connections, one conversation at a time.")}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg" className="max-sm:w-full"><Link to="/video"><Video />{t("Start video chat")}</Link></Button>
            <Button asChild size="lg" variant="secondary" className="max-sm:grow max-sm:px-4"><Link to="/voice"><Mic />{t("Voice chat")}</Link></Button>
            <Button asChild size="lg" variant="secondary" className="max-sm:grow max-sm:px-4"><Link to="/text"><MessageSquareText />{t("Text chat")}</Link></Button>
          </div>
          <p className="mt-5 min-h-12 text-soft">{t("No account needed. For adults aged 18 and over.")}<br /><span data-testid="online">{online}</span></p>
        </div>
      </section>

      <section className={`${wrap} py-20`}>
        <h2 className="text-4xl">{t("How it works")}</h2>
        <ol className="mt-10 grid gap-x-12 gap-y-10 md:grid-cols-3">{STEPS.map(([title, text], i) => <li key={title} className="border-t-2 border-brand pt-5"><h3 className="text-2xl"><span className="mr-2 text-accent-text">{i + 1}.</span>{title}</h3><p className="mt-2 text-soft">{text}</p></li>)}</ol>
      </section>

      <section className="border-y border-line bg-card">
        <div className={`${wrap} grid gap-10 py-20 lg:grid-cols-[1fr_1.25fr] lg:gap-20`}>
          <div><h2 className="text-4xl">Start with something you both like</h2><p className="mt-4 text-soft">Pick a few topics. We look for someone who picked them too, and give you both a first question so nobody has to open with "hi".</p></div>
          <div>
            <InterestPicker />
            <AnimatePresence initial={false}>{names.length > 0 && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden"><Button asChild className="mt-6 h-auto min-h-11 whitespace-normal py-2.5"><Link to="/text">Talk about {new Intl.ListFormat("en", { type: "disjunction" }).format(names)}</Link></Button></motion.div>}</AnimatePresence>
          </div>
        </div>
      </section>

      <section className={`${wrap} grid gap-12 py-20 lg:grid-cols-[1fr_1.6fr]`}>
        <div><h2 className="text-4xl">Meeting strangers should feel safe</h2><p className="mt-4 text-soft">We can't make every stranger kind. We can make it easy to leave, and hard for the wrong people to stay.</p><Button asChild variant="secondary" className="mt-6"><Link to="/safety">Read about safety</Link></Button></div>
        <dl className="grid gap-x-12 gap-y-9 sm:grid-cols-2">{SAFETY.map(([a, b]) => <div key={a}><dt className="text-xl font-bold tracking-tight">{a}</dt><dd className="mt-1.5 text-soft">{b}</dd></div>)}</dl>
      </section>

      <section className={`${wrap} grid gap-10 pb-24 lg:grid-cols-[1fr_1.6fr]`}><h2 className="text-4xl">Questions people ask</h2><Faq items={FAQ} /></section>
    </>
  );
}
