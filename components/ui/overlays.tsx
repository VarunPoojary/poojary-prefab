"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EllipsisVertical, X } from "lucide-react";
import { Icon } from "./icons";

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    // Phones: a sheet from the bottom edge. Larger screens: a centred dialog. Both scroll inside when tall.
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/40 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[92dvh] w-full flex-col ${wide ? "sm:max-w-3xl" : "sm:max-w-md"} rounded-t-2xl bg-white shadow-[0_8px_24px_rgba(0,0,0,0.12)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 py-3 pl-5 pr-3">
          <h2 className="text-base font-medium text-slate-900">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            onClick={onClose}
          >
            <Icon icon={X} size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

const MENU_WIDTH = 208; // w-52
const MENU_GAP = 4;
const EDGE = 8; // keep this far from the screen edges

/**
 * Options button (vertical ellipsis) with a dropdown.
 * The dropdown is drawn on top of the page (not inside the list), so a card or scroll box never cuts it off.
 * It opens below the button, or above it when there is no room below, and always stays on screen.
 */
export function OptionsMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const close = useCallback((focusButton = false) => {
    setOpen(false);
    setPos(null);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  // Place the menu once it has been drawn and its height is known.
  useLayoutEffect(() => {
    if (!open) return;
    const b = buttonRef.current?.getBoundingClientRect();
    const m = menuRef.current;
    if (!b || !m) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const h = m.offsetHeight;
    const below = b.bottom + MENU_GAP;
    const above = b.top - MENU_GAP - h;
    const top = below + h <= vh - EDGE || above < EDGE ? Math.max(EDGE, Math.min(below, vh - EDGE - h)) : above;
    const left = Math.min(Math.max(EDGE, b.right - MENU_WIDTH), vw - EDGE - MENU_WIDTH);
    setPos({ top, left });
    m.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  }, [open]);

  // Close on a click outside, Escape, scrolling (the button moves away) or resizing.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(true);
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    const onResize = () => close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (open) close();
          else setOpen(true);
        }}
        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
      >
        <Icon icon={EllipsisVertical} />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              // Clicks inside must not reach the row (React passes portal events up to the row's handlers).
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
              className="fixed z-50 max-h-[calc(100dvh-1rem)] w-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
            >
              {items.map((it) => (
                <button
                  key={it.label}
                  role="menuitem"
                  type="button"
                  disabled={it.disabled}
                  onClick={() => {
                    close();
                    it.onSelect();
                  }}
                  className={`flex h-10 w-full items-center rounded-lg px-3 text-left text-sm transition-colors disabled:opacity-40 sm:h-9 ${
                    it.danger ? "text-red-700 hover:bg-red-50" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {it.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
