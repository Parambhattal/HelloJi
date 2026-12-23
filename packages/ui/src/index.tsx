import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Check, ChevronDown, LoaderCircle, X } from "lucide-react";
import { Accordion as A, Checkbox as C, Dialog as D, DropdownMenu as M, Label, Select as S, Slider as Sl, Slot, Switch as Sw, Tabs as T, Tooltip as Tt } from "radix-ui";
import { useId, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

const button = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-[1.15em] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-brand text-white hover:bg-[#6d28d9]",
        secondary: "border border-line bg-card text-ink hover:bg-raised",
        ghost: "text-ink hover:bg-raised",
        danger: "bg-[#c81e4a] text-white hover:bg-[#a8183d]",
        link: "text-brand-text underline underline-offset-4 hover:no-underline",
      },
      size: { sm: "h-9 rounded-sm px-3.5 text-sm", md: "h-11 rounded-md px-5 text-[0.95rem]", lg: "h-14 rounded-lg px-7 text-lg", icon: "size-11 rounded-md text-lg", inline: "h-auto p-0" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
type ButtonProps = ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean; busy?: boolean };
export function Button({ className, variant, size, asChild, busy, children, disabled, ...p }: ButtonProps) {
  const cls = cn(button({ variant, size: variant === "link" && !size ? "inline" : size }), className);
  if (asChild) return <Slot.Root className={cls} {...p}>{children}</Slot.Root>;
  return <button type="button" className={cls} disabled={disabled || busy} aria-busy={busy || undefined} {...p}>{busy && <LoaderCircle className="animate-spin" aria-hidden />}{children}</button>;
}

export const TooltipProvider = Tt.Provider;
export function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tt.Root delayDuration={300}>
      <Tt.Trigger asChild>{children}</Tt.Trigger>
      <Tt.Portal><Tt.Content sideOffset={8} className="pop z-60 rounded-sm bg-ink px-3 py-1.5 text-sm font-medium text-bg">{label}</Tt.Content></Tt.Portal>
    </Tt.Root>
  );
}
export function IconButton({ label, pressed, className, variant = "secondary", ...p }: ButtonProps & { label: string; pressed?: boolean }) {
  return <Tip label={label}><Button size="icon" variant={variant} aria-label={label} aria-pressed={pressed} className={className} {...p} /></Tip>;
}

export function Dialog({ open, onOpenChange, title, description, children, className }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <D.Content {...(description ? {} : { "aria-describedby": undefined })} className={cn("pop fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-xl border border-line bg-card p-6 text-ink sm:inset-x-4 sm:bottom-auto sm:top-1/2 sm:mx-auto sm:max-w-lg sm:-translate-y-1/2 sm:rounded-xl", className)}>
          <D.Title className="pr-10 text-xl font-bold">{title}</D.Title>
          {description && <D.Description className="mt-1.5 text-soft">{description}</D.Description>}
          <div className="mt-5">{children}</div>
          <D.Close className="absolute right-4 top-4 grid size-10 place-items-center rounded-sm text-soft hover:bg-raised hover:text-ink" aria-label="Close"><X className="size-5" /></D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode }) {
  const id = useId(), note = error ?? hint;
  return (
    <div className="grid gap-1.5">
      <Label.Root htmlFor={id} className="text-sm font-semibold">{label}</Label.Root>
      {children({ id, "aria-describedby": note ? `${id}-note` : undefined, "aria-invalid": error ? true : undefined })}
      {note && <p id={`${id}-note`} className={cn("text-sm", error ? "text-bad" : "text-soft")}>{note}</p>}
    </div>
  );
}
const box = "w-full rounded-md border border-line bg-bg text-ink placeholder:text-soft aria-invalid:border-bad";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(box, "h-11 px-3.5", className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(box, "min-h-24 px-3.5 py-2.5", className)} {...p} />;

export interface Option { value: string; label: string }
export function Select({ value, onChange, options, className, placeholder, ...p }: { value: string; placeholder?: string; onChange: (v: string) => void; options: Option[]; className?: string; id?: string; "aria-label"?: string; "aria-describedby"?: string; disabled?: boolean }) {
  return (
    <S.Root value={value} onValueChange={onChange} disabled={p.disabled}>
      <S.Trigger {...p} className={cn(box, "flex h-11 items-center justify-between gap-2 px-3.5 text-left disabled:opacity-50 data-[placeholder]:text-soft [&>span]:truncate", className)}><S.Value placeholder={placeholder} /><S.Icon><ChevronDown className="size-4 text-soft" /></S.Icon></S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={6} className="pop z-60 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-line bg-card text-ink shadow-xl shadow-black/20">
          <S.Viewport className="p-1.5">
            {options.map((o) => (
              <S.Item key={o.value} value={o.value} className="flex select-none items-center justify-between gap-3 rounded-[9px] px-3 py-2 outline-none data-[highlighted]:bg-raised"><S.ItemText>{o.label}</S.ItemText><S.ItemIndicator><Check className="size-4 text-brand-text" /></S.ItemIndicator></S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="grid gap-0.5"><span className="font-medium">{label}</span>{hint && <span className="text-sm text-soft">{hint}</span>}</label>
      <Sw.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full border border-line bg-raised transition-colors disabled:opacity-50 data-[state=checked]:border-brand data-[state=checked]:bg-brand">
        <Sw.Thumb className="block size-5 translate-x-[3px] rounded-full bg-soft transition-transform data-[state=checked]:translate-x-[23px] data-[state=checked]:bg-white" />
      </Sw.Root>
    </div>
  );
}
export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <C.Root id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-[7px] border border-soft bg-bg data-[state=checked]:border-brand data-[state=checked]:bg-brand"><C.Indicator><Check className="size-4 text-white" strokeWidth={3} /></C.Indicator></C.Root>
      <label htmlFor={id}>{children}</label>
    </div>
  );
}
export function Slider({ value, onChange, label, max = 100, step = 1, className }: { value: number; onChange: (v: number) => void; label: string; max?: number; step?: number; className?: string }) {
  return (
    <Sl.Root value={[value]} max={max} step={step} onValueChange={([v]) => onChange(v ?? 0)} className={cn("relative flex h-6 w-full touch-none select-none items-center", className)}>
      <Sl.Track className="relative h-1.5 grow rounded-full bg-raised"><Sl.Range className="absolute h-full rounded-full bg-brand" /></Sl.Track>
      <Sl.Thumb aria-label={label} className="block size-5 rounded-full border-2 border-brand bg-white" />
    </Sl.Root>
  );
}

export function Menu({ trigger, items }: { trigger: ReactNode; items: { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; checked?: boolean }[] }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align="end" sideOffset={8} className="pop z-60 min-w-48 rounded-md border border-line bg-card p-1.5 text-ink shadow-xl shadow-black/20">
          {items.map((i) => (
            <M.Item key={i.label} onSelect={i.onSelect} className={cn("flex select-none items-center gap-3 rounded-[9px] px-3 py-2.5 outline-none data-[highlighted]:bg-raised [&_svg]:size-4", i.danger && "text-bad")}>{i.icon}<span className="grow">{i.label}</span>{i.checked && <Check aria-label="Selected" />}</M.Item>
          ))}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
export function Tabs({ value, onChange, tabs, label, children }: { value: string; onChange: (v: string) => void; tabs: Option[]; label: string; children: ReactNode }) {
  return (
    <T.Root value={value} onValueChange={onChange}>
      <T.List aria-label={label} className="mb-8 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => <T.Trigger key={t.value} value={t.value} className="-mb-px shrink-0 border-b-2 border-transparent px-4 py-3 font-semibold text-soft hover:text-ink data-[state=active]:border-brand-text data-[state=active]:text-ink">{t.label}</T.Trigger>)}
      </T.List>
      <T.Content value={value} className="outline-none">{children}</T.Content>
    </T.Root>
  );
}
export function Faq({ items }: { items: { q: string; a: ReactNode }[] }) {
  return (
    <A.Root type="single" collapsible className="border-t border-line">
      {items.map((i) => (
        <A.Item key={i.q} value={i.q} className="border-b border-line">
          <A.Header><A.Trigger className="group flex w-full items-center justify-between gap-6 py-5 text-left text-lg font-semibold">{i.q}<ChevronDown className="size-5 shrink-0 text-soft transition-transform group-data-[state=open]:rotate-180" /></A.Trigger></A.Header>
          <A.Content className="max-w-[65ch] pb-6 text-soft">{i.a}</A.Content>
        </A.Item>
      ))}
    </A.Root>
  );
}

/* Toasts */
interface Toast { id: number; text: string; tone: "info" | "warn" | "bad"; action?: { label: string; run: () => void } }
let toasts: Toast[] = [], nextId = 1;
const listeners = new Set<() => void>();
const set = (t: Toast[]) => { toasts = t; listeners.forEach((l) => l()); };
const dismiss = (id: number) => set(toasts.filter((x) => x.id !== id));
export function toast(text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) {
  if (toasts.some((t) => t.text === text)) return;
  const id = nextId++;
  set([...toasts.slice(-2), { id, text, tone, action }]);
  setTimeout(() => dismiss(id), action ? 15_000 : 6000);
}
export function Toaster() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => toasts);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 top-4 z-70 flex flex-col items-center gap-2">
      {list.map((t) => (
        <div key={t.id} className={cn("pop pointer-events-auto flex max-w-md items-center gap-3 rounded-md border bg-card py-2.5 pl-4 pr-2 text-ink shadow-xl shadow-black/25", t.tone === "info" ? "border-line" : t.tone === "warn" ? "border-warn" : "border-bad")}>
          <p className="grow">{t.text}</p>
          {t.action && <Button size="sm" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</Button>}
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="grid size-9 shrink-0 place-items-center rounded-sm text-soft hover:bg-raised"><X className="size-4" /></button>
        </div>
      ))}
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-xl font-extrabold tracking-tight", className)}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden><path d="M16 3a13 13 0 0 1 0 26c-2.300 0-4.400-.6-6.300-1.600L4 29l1.600-5.400A13 13 0 0 1 16 3Z" fill="#7C3AED" /><circle cx="16" cy="16" r="2.600" fill="#fff" /><path d="M11.400 20.600a6.500 6.500 0 1 1 9.200 0" fill="none" stroke="#fff" strokeWidth="2.200" strokeLinecap="round" /><path d="M8.300 21.500a10 10 0 0 1 .6-12.500" fill="none" stroke="#F9A8D0" strokeWidth="2.200" strokeLinecap="round" /></svg>
      HelloJi
    </span>
  );
}

export type Theme = "dark" | "light" | "system";
export function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#09090f" : "#f8fafc");
}
