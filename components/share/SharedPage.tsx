"use client";

import { Download, FileText, Image as ImageIcon } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { pctText, ProgressBar } from "@/components/projects/bits";
import { tonnes } from "@/components/sitework/bits";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { COMPANY } from "@/config/company";
import { formatBytes, formatDate } from "@/lib/format";
import { labelOf, PRIORITIES, SNAG_STATUSES } from "@/lib/quality/rules";
import { shareVisitor, type SharedFile, type SharedPhoto, type SharedProject, type SharedReport } from "@/lib/share";

const PHOTOS = 24;

/** What a client sees behind a link: no menu, no login, nothing that can be changed. */
export function SharedPage() {
  const { token } = useParams<{ token: string }>();
  const key = ["share", token];
  const { data, error, refetch } = useQuery({ queryKey: key, queryFn: () => shareVisitor.open(token), retry: 1, staleTime: Infinity, refetchOnReconnect: false });
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3 sm:px-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- small fixed logo */}
          <img src={COMPANY.assets.logoMark} alt="" className="h-9 w-auto" />
          <span className="font-medium text-slate-900">{COMPANY.name}</span>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        {error ? (
          <Message title="This page could not be loaded" text="Check your internet connection.">
            <Button onClick={() => void refetch()}>Try again</Button>
          </Message>
        ) : !data ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : data.state === "gone" ? (
          <Message title="This link does not work" text={`It may have ended or been stopped. Please ask ${COMPANY.name} for a new one.`} />
        ) : data.state === "locked" ? (
          <Password token={token} />
        ) : data.view.kind === "report" ? (
          <Report view={data.view} token={token} />
        ) : (
          <Progress view={data.view} token={token} />
        )}
      </main>
      <footer className="mx-auto max-w-4xl px-4 pb-8 text-xs text-slate-500 sm:px-6">
        {COMPANY.name}, {COMPANY.footerPhone}, {COMPANY.email}
      </footer>
    </div>
  );
}

function Message({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <Card>
      <h1 className="text-lg font-medium text-slate-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{text}</p>
      {children ? <div className="mt-4">{children}</div> : null}
    </Card>
  );
}

function Password({ token }: { token: string }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    try {
      const message = await shareVisitor.unlock(token, password);
      if (message) setProblem(message);
      else await qc.refetchQueries({ queryKey: ["share", token] });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mx-auto max-w-sm">
      <h1 className="text-lg font-medium text-slate-900">Enter the password</h1>
      <p className="mt-1 text-sm text-slate-600">Ask the person who sent you this link if you do not have it.</p>
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        <input type="password" aria-label="Password" autoComplete="off" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 outline-none focus:border-red-700 focus:ring-3 focus:ring-red-700/10" />
        {problem ? (
          <p role="alert" className="text-sm text-red-700">
            {problem}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={!password || busy}>
          Open
        </Button>
      </form>
    </Card>
  );
}

/** Address of a file of this link, released again when it was made in this browser. */
function useSharedUrl(token: string, file: SharedFile, save = false) {
  const [url, setUrl] = useState<string | null>(null);
  const { id, name } = file;
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    void shareVisitor
      .fileUrl(token, { id, name }, save)
      .then((u) => {
        made = u;
        if (alive) setUrl(u);
        else if (u?.startsWith("blob:")) URL.revokeObjectURL(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made?.startsWith("blob:")) URL.revokeObjectURL(made);
    };
  }, [token, id, name, save]);
  return url;
}

function FileButtons({ token, file, canOpen }: { token: string; file: SharedFile; canOpen: boolean }) {
  const view = useSharedUrl(token, file);
  const save = useSharedUrl(token, file, true);
  const look = "inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50";
  return (
    <span className="flex shrink-0 gap-2">
      {canOpen && view ? (
        <a href={view} target="_blank" rel="noreferrer" className={look} aria-label={`Open ${file.name}`}>
          Open
        </a>
      ) : null}
      {save ? (
        <a href={save} download={file.name} className={look} aria-label={`Save ${file.name}`} title="Save">
          <Icon icon={Download} />
        </a>
      ) : null}
    </span>
  );
}

function Report({ view, token }: { view: SharedReport; token: string }) {
  return (
    <Card>
      <h1 className="text-[22px] font-medium leading-tight text-slate-900">Progress report {view.number}</h1>
      <p className="mt-1 text-sm text-slate-600">{view.name}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-slate-700">
          <Icon icon={FileText} className="text-slate-500" />
          {formatDate(view.from)} to {formatDate(view.to)}, {formatBytes(view.size)}
        </p>
        <FileButtons token={token} file={view.file} canOpen />
      </div>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-base font-medium tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

function Progress({ view: v, token }: { view: SharedProject; token: string }) {
  const { roof, wall } = v.sheeting;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] font-medium leading-tight text-slate-900 sm:text-[28px]">{v.name}</h1>
        <p className="mt-1 text-sm text-slate-600">{v.completedOn ? `Completed ${formatDate(v.completedOn)}` : v.plannedCompletion ? `Planned completion ${formatDate(v.plannedCompletion)}` : "Project progress"}</p>
      </div>
      <Card>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-medium text-slate-900">Overall progress</h2>
          <span className="text-2xl font-medium tabular-nums text-slate-900" data-testid="shared-percent">
            {pctText(v.percent)}
          </span>
        </div>
        <ProgressBar pct={v.percent} className="mt-2" />
        <ul className="mt-5 space-y-3">
          {v.stages.map((s) => (
            <li key={s.label} className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[12rem_minmax(0,1fr)_3rem]">
              <span className="text-slate-700">{s.label}</span>
              <ProgressBar pct={s.percent} className="order-last col-span-2 sm:order-none sm:col-span-1" />
              <span className="text-right tabular-nums text-slate-900">{pctText(s.percent)}</span>
            </li>
          ))}
        </ul>
      </Card>
      {v.steel || roof !== null || wall !== null ? (
        <Card title="Steel and sheeting">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {v.steel ? (
              <>
                <Figure label="In the building" value={tonnes(v.steel.totalKg)} />
                <Figure label="Dispatched" value={tonnes(v.steel.dispatchedKg)} />
                <Figure label="Received at site" value={tonnes(v.steel.receivedKg)} />
                <Figure label="Erected" value={tonnes(v.steel.erectedKg)} />
              </>
            ) : null}
            {roof !== null ? <Figure label="Roof sheeting" value={pctText(roof)} /> : null}
            {wall !== null ? <Figure label="Wall cladding" value={pctText(wall)} /> : null}
          </dl>
        </Card>
      ) : null}
      {v.drawings?.length ? (
        <Card title="Approved drawings">
          <ul className="divide-y divide-slate-100">
            {v.drawings.map((d) => (
              <li key={d.file.id} className="flex items-center gap-3 py-3 text-sm" data-testid="shared-drawing">
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium text-slate-900">
                    {d.title}, {d.revision}
                  </span>
                  <span className="block text-slate-600">
                    {d.approval}
                    {d.approvedAt ? `, ${formatDate(d.approvedAt)}` : ""}
                  </span>
                </span>
                <FileButtons token={token} file={d.file} canOpen={!!d.opens} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {v.snags?.length ? (
        <Card title={`Open snags (${v.snags.length})`}>
          <ul className="divide-y divide-slate-100">
            {v.snags.map((s) => (
              <li key={s.number} className="py-3 text-sm">
                <p className="break-words font-medium text-slate-900">
                  {s.number}. {s.title}
                </p>
                <p className="text-slate-600">{[s.place, `${labelOf(PRIORITIES, s.priority)} priority`, labelOf(SNAG_STATUSES, s.status), s.dueDate && `due ${formatDate(s.dueDate)}`].filter(Boolean).join(", ")}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {v.photos?.length ? <Photos photos={v.photos} token={token} /> : null}
    </div>
  );
}

function Photos({ photos, token }: { photos: SharedPhoto[]; token: string }) {
  const [count, setCount] = useState(PHOTOS);
  return (
    <Card title={`Photos (${photos.length})`}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {photos.slice(0, count).map((x) => (
          <li key={x.file.id}>
            <Photo x={x} token={token} />
          </li>
        ))}
      </ul>
      {photos.length > count ? (
        <div className="mt-4 text-center">
          <Button onClick={() => setCount(count + PHOTOS)}>Show more ({photos.length - count} left)</Button>
        </div>
      ) : null}
    </Card>
  );
}

function Photo({ x, token }: { x: SharedPhoto; token: string }) {
  const url = useSharedUrl(token, x.file);
  const text = [formatDate(x.day), x.place].filter(Boolean).join(", ");
  return (
    <a href={url ?? undefined} target="_blank" rel="noreferrer" className="block text-xs text-slate-600" data-testid="shared-photo">
      <span className="block aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a private file with a short-lived address
          <img src={url} alt={`Site photo, ${text}`} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-slate-400">
            <Icon icon={ImageIcon} size={18} />
          </span>
        )}
      </span>
      <span className="mt-1 block">{text}</span>
    </a>
  );
}
