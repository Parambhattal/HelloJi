import { COUNTRIES, LANGUAGES } from "@helloji/shared-config";
import { Button, cn, Field, Select, Toggle } from "@helloji/ui";
import { useMemo } from "react";
import { usePrefs } from "../../stores/prefs";
import { useSession } from "../../stores/session";
import { countryName, useT } from "../../utils/i18n";

export function InterestPicker({ max = 10 }: { max?: number }) {
  const interests = useSession((s) => s.interests), { match, setMatch } = usePrefs();
  if (!interests.length) return <div className="skeleton h-24" />;
  return (
    <div className="flex flex-wrap gap-2">
      {interests.map((i) => {
        const on = match.interests.includes(i.slug);
        return (
          <button key={i.slug} type="button" aria-pressed={on} disabled={!on && match.interests.length >= max} onClick={() => setMatch({ interests: on ? match.interests.filter((x) => x !== i.slug) : [...match.interests, i.slug] })}
            className={cn("h-10 rounded-full border px-4 text-[0.95rem] font-medium transition-colors disabled:opacity-40", on ? "border-brand bg-brand text-white" : "border-line bg-card hover:bg-raised")}>{i.label}</button>
        );
      })}
    </div>
  );
}
export function PreferencePanel() {
  const { match: m, setMatch } = usePrefs(), t = useT();
  const countries = useMemo(() => COUNTRIES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label)), []);
  const languages = Object.entries(LANGUAGES).map(([value, label]) => ({ value, label }));
  return (
    <div className="grid gap-6">
      <div><h3 className="mb-3 text-base">{t("Your interests")}</h3><InterestPicker /></div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t("Your language")}>{(p) => <Select {...p} value={m.language} onChange={(language) => setMatch({ language })} options={languages} />}</Field>
        <Field label={t("They speak")}>{(p) => <Select {...p} value={m.preferredLanguage} onChange={(preferredLanguage) => setMatch({ preferredLanguage, ...(preferredLanguage === "any" ? { languageStrict: false } : {}) })} options={[{ value: "any", label: t("Any language") }, ...languages]} />}</Field>
        <Field label={t("Your country")}>{(p) => <Select {...p} value={m.country ?? "none"} onChange={(c) => setMatch(c === "none" ? { country: null, showCountry: false } : { country: c })} options={[{ value: "none", label: "Rather not say" }, ...countries]} />}</Field>
        <Field label={t("They're from")}>{(p) => <Select {...p} value={m.preferredCountry} onChange={(preferredCountry) => setMatch({ preferredCountry, ...(preferredCountry === "any" ? { countryStrict: false } : {}) })} options={[{ value: "any", label: t("Anywhere") }, ...countries]} />}</Field>
      </div>
      <div className="grid gap-4">
        {m.country && <Toggle label="Show my country to the person I meet" checked={m.showCountry} onChange={(showCountry) => setMatch({ showCountry })} />}
        {m.preferredLanguage !== "any" && <Toggle label={`Only people who speak ${LANGUAGES[m.preferredLanguage]}`} hint="Otherwise it's a preference, and we widen the search if you're waiting." checked={m.languageStrict} onChange={(languageStrict) => setMatch({ languageStrict })} />}
        {m.preferredCountry !== "any" && <Toggle label={`Only people from ${countryName(m.preferredCountry)}`} hint="Based on what people say about themselves." checked={m.countryStrict} onChange={(countryStrict) => setMatch({ countryStrict })} />}
      </div>
    </div>
  );
}
/** Loosening a strict filter always needs the person's say-so. */
export function WidenButton({ onWiden }: { onWiden: () => void }) {
  const { match: m, setMatch } = usePrefs();
  if (!m.countryStrict && !m.languageStrict) return null;
  return <Button variant="secondary" onClick={() => { setMatch({ countryStrict: false, languageStrict: false }); onWiden(); }}>Include people outside my filters</Button>;
}
