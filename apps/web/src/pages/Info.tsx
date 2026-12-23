import { Button } from "@helloji/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { GUIDELINES } from "../components/safety/Gate";
import { useSession } from "../stores/session";
import { STEPS } from "./Home";

const a = "text-brand-text underline underline-offset-4";
function Page({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return <article className="mx-auto w-full max-w-3xl px-5 py-14 sm:py-20 [&_h2]:mb-3 [&_h2]:mt-12 [&_h2]:text-2xl [&_li]:text-soft [&_p]:text-soft [&_section>p+p]:mt-4 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-2 [&_ul]:pl-5"><h1 className="text-4xl sm:text-5xl">{title}</h1>{intro && <p className="mt-5 text-xl">{intro}</p>}{children}</article>;
}
const S = ({ title, children }: { title: string; children: ReactNode }) => <section><h2>{title}</h2>{children}</section>;

export const HowItWorks = () => (
  <Page title="How it works" intro="From opening the site to talking to someone takes under a minute.">
    {STEPS.map(([t, d], i) => <S key={t} title={`${i + 1}. ${t}`}><p>{d}</p></S>)}
    <S title="How we pick who you meet"><p>Someone must want the same kind of chat, and neither of you may have blocked the other. After that we favour shared interests, a common language and your country preference. The longer you wait, the more flexible we get. Filters you mark as "only" are never loosened unless you say so.</p></S>
    <S title="How calls connect"><p>Your browser encrypts video and sound before sending them. They pass through a relay that can't open them, which hides your address from the other person. If your connection is weak, picture quality drops first so the conversation can continue.</p></S>
    <Button asChild size="lg" className="mt-12"><Link to="/video">Start video chat</Link></Button>
  </Page>
);
export const Guidelines = () => (
  <Page title="Community guidelines" intro="Treat people the way you'd want a stranger to treat someone you love.">
    <S title="The short version"><ul>{GUIDELINES.map((g) => <li key={g}>{g}</li>)}</ul></S>
    <S title="Never allowed"><ul><li>Anyone under 18, or any sexual content involving minors. We act on this immediately and report it to the authorities where the law requires.</li><li>Nudity, sexual acts, or pressuring someone for sexual content.</li><li>Threats, stalking, or trying to find out where someone lives.</li><li>Attacks on people for their race, religion, caste, nationality, disability, gender or sexuality.</li><li>Asking for money, codes or account details.</li><li>Recording someone, or sharing a recording, without their consent.</li></ul></S>
    <S title="What happens if you break them"><p>Depending on what happened, you may get a warning, a temporary restriction or a permanent ban. Software can pause an account for a short time, but only a person can ban one permanently.</p><p>You can appeal any restriction. The option appears when you try to start a chat.</p></S>
  </Page>
);
export const Safety = () => (
  <Page title="Safety" intro="What we do, what you can do, and what we can't promise.">
    <S title="What we do"><ul><li>Hide your IP address by sending every call through a relay.</li><li>Check text messages before they're delivered. Threats, hate speech, scams and links are stopped.</li><li>Check video on your own device for explicit images, and blur it if something looks wrong. The pictures aren't sent to us.</li><li>Pause people who are reported by several others until a moderator has looked.</li></ul></S>
    <S title="What you can do"><ul><li>Leave. You never owe anyone an explanation. Press Next, Stop or Escape.</li><li>Report from the top of any conversation, or just after it ends.</li><li>Block, so you're never matched with that person again.</li><li>Keep your name, address, workplace, school and social accounts to yourself.</li><li>Be wary of anyone who quickly brings up money, or asks to move to another app.</li></ul></S>
    <S title="What we can't promise"><p>Automatic checks miss things and sometimes flag harmless ones. We can't stop someone recording their own screen. We can't verify that people are who they say they are.</p></S>
    <S title="If you're in danger"><p>Contact your local emergency number first. If someone is threatening to share intimate images of you, <a className={a} href="https://stopncii.org" rel="noopener noreferrer" target="_blank">StopNCII.org</a> can help stop them spreading.</p></S>
  </Page>
);
export const About = () => (
  <Page title="About us" intro="HelloJi exists because some of the best conversations are with people you'd never have met.">
    <S title="Why the name"><p>"Ji" is a small word of respect in Hindi. You add it to a name, or a hello, to show the person matters. That's how we'd like strangers to greet each other.</p></S>
    <S title="What we believe"><p>Talking to someone new shouldn't cost you your privacy. So there's no sign-up wall, no public profile and no follower count. Safety features are free, and always will be.</p></S>
  </Page>
);
export function Contact() {
  const email = useSession((s) => s.config?.supportEmail);
  return (
    <Page title="Contact and support">
      <S title="Report a person"><p>Use the Report button during a conversation or right after it. It tells us which conversation you mean, which an email can't.</p></S>
      <S title="Appeal a restriction"><p>Open <Link className={a} to="/text">text chat</Link>. If you're restricted, you'll see the reason and a form to appeal.</p></S>
      <S title="Your data"><p>Download or delete it from <Link className={a} to="/profile#data">your profile</Link>.</p></S>
      <S title="Anything else">{email ? <p>Email <a className={a} href={`mailto:${email}`}>{email}</a>.</p> : <p>A support address hasn't been set up yet.</p>}</S>
    </Page>
  );
}
export const Terms = () => (
  <Page title="Terms" intro="The rules for using HelloJi, in plain language.">
    <S title="Who can use HelloJi"><p>You must be 18 or older, and old enough to agree to these terms where you live. You may not use HelloJi if we've banned you.</p></S>
    <S title="How you may use it"><p>Follow the <Link className={a} to="/guidelines">community guidelines</Link>. Don't use bots, scrape the service, try to get around safety features or restrictions, or interfere with other people's use.</p></S>
    <S title="Other people"><p>You'll meet strangers we haven't vetted. You're responsible for what you share and do. We don't control what other people say or show.</p></S>
    <S title="Restrictions"><p>We may limit or end your access if you break these terms or put others at risk. You can appeal.</p></S>
    <S title="The service"><p>HelloJi is provided as it is. It may change, be interrupted or have faults. Nothing here limits rights that the law says can't be limited.</p></S>
  </Page>
);
export const Privacy = () => (
  <Page title="Privacy policy" intro="We keep as little as we can, for as short a time as we can.">
    <S title="What strangers see"><p>A made-up name (or your username), your language, the interests you share, and your country only if you turn that on. Never your email, IP address or account details.</p></S>
    <S title="What we never have"><ul><li>Recordings of your video or voice. They're encrypted between the two of you, and our relay can't open them.</li><li>Your date of birth. We check it and throw it away.</li><li>Your IP address in our database. We keep a scrambled code made from it, which is used to stop abuse.</li></ul></S>
    <S title="What we keep, and for how long"><ul><li>Guest session (made-up name, scrambled network code): 24 hours after you leave, or longer if there's an open report or restriction.</li><li>Recent text messages: the last 20 in a conversation, deleted 10 minutes after it ends.</li><li>That a conversation happened, when, and how it ended, but not what was said: 30 days.</li><li>If someone reports a conversation: those last messages, encrypted, for up to 30 days. Only moderators can open them, and each time is logged.</li><li>Account details, preferences, friends and blocks: until you delete them.</li><li>Reports and restrictions: as long as we need them to keep people safe.</li></ul></S>
    <S title="Anonymous to strangers, not invisible"><p>Our servers and relay have to handle your network address to connect you. We may have to give information to authorities when the law requires it.</p></S>
    <S title="Checks on your device"><p>During video chats, your browser looks for explicit images. Only a score is sent to us, never a picture.</p></S>
    <S title="Your choices"><p>You can download or delete your data from <Link className={a} to="/profile#data">your profile</Link> at any time, even as a guest.</p></S>
    <S title="Cookies"><p>We use only the cookies needed to keep your session. No advertising or tracking cookies.</p></S>
  </Page>
);
