import { Button, cn } from "@helloji/ui";
import type { ReactNode } from "react";

export const when = (d: string | number | null) => (d ? new Date(d).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");
export const Title = ({ children, aside }: { children: ReactNode; aside?: ReactNode }) => <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl">{children}</h1>{aside}</div>;
export const State = ({ error, load }: { error: string | null; load: () => void }) => (error ? <p role="alert">{error} <Button variant="link" onClick={load}>Try again</Button></p> : <div className="skeleton h-40" role="status" aria-label="Loading" />);
export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-dashed border-line p-8 text-soft">{children}</p>;
export function Table({ head, rows, numeric }: { head: string[]; rows: ReactNode[][]; numeric?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card" tabIndex={0} role="region" aria-label="Table">
      <table className={cn("w-full text-left text-[0.95rem]", numeric && "tabular-nums [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:text-right")}>
        <thead><tr className="border-b border-line text-sm text-soft">{head.map((h) => <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="px-4 py-3 align-middle">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
export const Pager = ({ page, total, onPage }: { page: number; total: number; onPage: (n: number) => void }) => (total <= 50 ? null : <div className="mt-4 flex items-center gap-3"><Button size="sm" variant="secondary" disabled={!page} onClick={() => onPage(page - 1)}>Newer</Button><span className="text-sm text-soft">{page * 50 + 1} to {Math.min(total, page * 50 + 50)} of {total}</span><Button size="sm" variant="secondary" disabled={(page + 1) * 50 >= total} onClick={() => onPage(page + 1)}>Older</Button></div>);
