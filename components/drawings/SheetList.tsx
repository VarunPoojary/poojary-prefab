"use client";

import { useEffect, useRef, useState } from "react";
import type { DrawingSheet } from "@/lib/drawings";
import { isCancelled, type PDFDocumentProxy } from "./pdf";

/** Draws the small picture only when it scrolls into sight: a set can have 200 sheets. */
function Thumbnail({ doc, page, ratio }: { doc: PDFDocumentProxy; page: number; ratio: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: "200px" });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let stopped = false;
    let task: { cancel: () => void } | undefined;
    (async () => {
      const p = await doc.getPage(page);
      const canvas = ref.current;
      if (stopped || !canvas) return;
      const viewport = p.getViewport({ scale: 220 / p.getViewport({ scale: 1 }).width });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const render = p.render({ canvas, viewport });
      task = render;
      await render.promise;
    })().catch((e) => stopped || isCancelled(e) || console.error(e));
    return () => {
      stopped = true;
      task?.cancel();
    };
  }, [doc, page, visible]);
  return <canvas ref={ref} aria-hidden="true" className="w-24 shrink-0 self-start border border-slate-200 bg-white" style={{ aspectRatio: ratio }} />;
}

export const sheetTitle = (s: DrawingSheet) => s.number || `Sheet ${s.page}`;

export function SheetList({ sheets, active, doc, imageUrl, onPick }: { sheets: DrawingSheet[]; active: number; doc: PDFDocumentProxy | null; imageUrl: string | null; onPick: (index: number) => void }) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    void current.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <ul className="divide-y divide-slate-100">
      {sheets.map((s, i) => (
        <li key={s.id}>
          <button
            ref={i === active ? current : undefined}
            type="button"
            aria-current={i === active ? "true" : undefined}
            onClick={() => onPick(i)}
            className={`flex w-full gap-3 border-l-4 p-3 text-left transition-colors ${i === active ? "border-red-700 bg-slate-100" : "border-transparent hover:bg-slate-50"}`}
          >
            {doc ? <Thumbnail doc={doc} page={s.page} ratio={s.width / s.height} /> : null}
            {/* eslint-disable-next-line @next/next/no-img-element -- a stored file, not a public image */}
            {imageUrl ? <img src={imageUrl} alt="" className="w-24 shrink-0 self-start border border-slate-200" /> : null}
            <span className="min-w-0 text-sm">
              <span className="block font-medium text-slate-900">{sheetTitle(s)}</span>
              {s.name ? <span className="block text-xs text-slate-600">{s.name}</span> : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
