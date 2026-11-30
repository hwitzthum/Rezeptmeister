"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useClientValue } from "@/lib/hooks/useClientValue";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  /**
   * "dialog" (Vorgabe) — zentriert, wie bisher.
   * "sheet"  — unter md von unten eingeschoben, ab md identisch zum Dialog.
   */
  variant?: "dialog" | "sheet";
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeOnBackdrop?: boolean;
  className?: string;
}

const sizeStyles = {
  sm:   "max-w-sm",
  md:   "max-w-md",
  lg:   "max-w-lg",
  xl:   "max-w-2xl",
  full: "max-w-[95vw] max-h-[95dvh]",
};

// Als Sheet nimmt das Panel unter md die volle Breite ein; ab md greifen
// dieselben Grenzen wie beim Dialog.
const sheetSizeStyles = {
  sm:   "md:max-w-sm",
  md:   "md:max-w-md",
  lg:   "md:max-w-lg",
  xl:   "md:max-w-2xl",
  full: "md:max-w-[95vw] md:max-h-[95dvh]",
};

const FOCUSABLE =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

let openModalCount = 0;

export function Modal({
  open,
  onClose,
  title,
  description,
  size = "md",
  variant = "dialog",
  children,
  footer,
  closeOnBackdrop = true,
  className = "",
}: ModalProps) {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  // Hydration guard: das Portal braucht `document`.
  const mounted = useClientValue(() => true, false);
  const [visible, setVisible] = React.useState(false);

  // Animate in/out. Beim Oeffnen sofort sichtbar, angepasst waehrend des
  // Renderns statt in einem Effekt; beim Schliessen bleibt das Panel 200 ms
  // fuer die Ausblendung stehen.
  if (open && !visible) setVisible(true);
  React.useEffect(() => {
    if (open) return;
    const t = setTimeout(() => setVisible(false), 200);
    return () => clearTimeout(t);
  }, [open]);

  // Lock body scroll (counter-based to handle stacked modals)
  React.useEffect(() => {
    if (!open) return;
    openModalCount++;
    document.body.style.overflow = "hidden";
    return () => {
      openModalCount--;
      if (openModalCount <= 0) {
        openModalCount = 0;
        document.body.style.overflow = "";
      }
    };
  }, [open]);

  // `onClose` wird von den meisten Aufrufern als frisch erzeugte Funktion
  // uebergeben, ist also bei jedem Rendern eine andere. Ueber eine Ref hat der
  // Tastatur-Handler trotzdem immer die aktuelle Fassung, ohne dass die Effekte
  // unten bei jedem Tastendruck neu laufen muessten.
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Erstfokus — genau einmal, wenn das Panel erscheint.
  //
  // Frueher steckte das im selben Effekt wie die Tastatur-Falle, mit `onClose`
  // in den Abhaengigkeiten. Damit lief `focus()` bei *jedem* Rendern des
  // aufrufenden Dialogs erneut und riss den Fokus aus dem gerade bedienten
  // Feld zurueck auf den Schliessen-Knopf. Auf dem iPhone fiel dadurch nach dem
  // ersten Buchstaben die Tastatur zu und die Eingabe war verloren.
  //
  // `visible` gehoert in die Abhaengigkeiten: das Panel und damit `dialogRef`
  // existieren nur, solange `visible` gilt (siehe unten).
  React.useEffect(() => {
    if (!open || !visible) return;
    dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, [open, visible]);

  // Escape schliesst, Tab bleibt im Dialog.
  React.useEffect(() => {
    if (!open) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;

      // Die Liste wird bei jedem Tastendruck frisch gelesen. Als Momentaufnahme
      // veraltete sie, sobald ein Dialog seinen Inhalt wechselt — etwa der
      // URL-Import von der Adresseingabe zur Vorschau.
      const el = dialogRef.current;
      if (!el) return;
      const focusable = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  if (!mounted || !visible) return null;

  const isSheet = variant === "sheet";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? "modal-title" : undefined}
      aria-describedby={description ? "modal-description" : undefined}
      className={[
        "fixed inset-0 z-50 flex justify-center",
        isSheet
          ? "items-end p-0 md:items-center md:p-4"
          : "items-center p-4",
        open ? "animate-fade-in" : "opacity-0",
      ].join(" ")}
    >
      {/* Backdrop */}
      <div
        className={[
          "absolute inset-0 bg-warm-900/40 dark:bg-black/60 backdrop-blur-[2px]",
          "transition-opacity duration-200",
          open ? "opacity-100" : "opacity-0",
        ].join(" ")}
        aria-hidden="true"
        onClick={closeOnBackdrop ? onClose : undefined}
      />

      {/* Panel */}
      <div
        ref={dialogRef}
        className={[
          "relative w-full bg-[var(--bg-surface)]",
          "border border-[var(--border-base)]",
          "shadow-warm-xl flex flex-col",
          "transition-all duration-200",
          isSheet
            ? "rounded-t-2xl rounded-b-none md:rounded-2xl max-h-[92dvh] md:max-h-[90dvh]"
            : "rounded-2xl max-h-[90dvh]",
          open
            ? isSheet
              ? "animate-sheet-up"
              : "animate-scale-in"
            : isSheet
              ? "translate-y-full opacity-0 md:translate-y-0 md:scale-95"
              : "scale-95 opacity-0",
          isSheet ? sheetSizeStyles[size] : sizeStyles[size],
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {/* Greifleiste — nur als Sheet auf schmalen Viewports */}
        {isSheet && (
          <div
            className="md:hidden mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-[var(--border-strong)]"
            aria-hidden="true"
          />
        )}

        {/* Header */}
        {(title || description) && (
          <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-[var(--border-base)] shrink-0">
            <div>
              {title && (
                <h2
                  id="modal-title"
                  className="text-lg font-semibold text-[var(--text-primary)] font-display"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p id="modal-description" className="mt-1 text-sm text-[var(--text-muted)]">
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 w-8 h-8 pointer-coarse:min-tap rounded-lg flex items-center justify-center text-warm-500 hover:text-warm-700 hover:bg-warm-100 dark:text-warm-400 dark:hover:text-warm-200 dark:hover:bg-warm-800 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terra-500"
              aria-label="Schliessen"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {/* Footer */}
        {footer && (
          <div
            className={[
              "shrink-0 flex items-center justify-end gap-3 px-6 py-4",
              "border-t border-[var(--border-base)] bg-[var(--bg-subtle)]",
              isSheet ? "rounded-b-none md:rounded-b-2xl" : "rounded-b-2xl",
            ].join(" ")}
          >
            {footer}
          </div>
        )}

        {/* Ein Sheet klebt am unteren Rand — dieser Streifen hält es über dem
            Home-Indicator. Ohne Notch kollabiert er auf 0 px. */}
        {isSheet && (
          <div
            aria-hidden="true"
            className={[
              "shrink-0 md:hidden",
              footer ? "bg-[var(--bg-subtle)]" : "",
            ].join(" ")}
            style={{ height: "env(safe-area-inset-bottom, 0px)" }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

/* ─── Confirm Dialog ─── */
interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "info";
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Bestätigen",
  cancelLabel = "Abbrechen",
  variant = "danger",
  loading = false,
}: ConfirmDialogProps) {
  const iconColor = variant === "danger" ? "text-red-500" : variant === "warning" ? "text-gold-500" : "text-blue-500";
  const iconBg    = variant === "danger" ? "bg-red-50 dark:bg-red-950/30"   : variant === "warning" ? "bg-gold-50 dark:bg-gold-950/30"   : "bg-blue-50 dark:bg-blue-950/30";

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-warm-700 hover:text-warm-900 hover:bg-warm-100 dark:text-warm-300 dark:hover:text-warm-100 dark:hover:bg-warm-800 rounded-lg transition-all duration-150"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={[
              "px-4 py-2 text-sm font-medium rounded-lg transition-all duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-warm-900",
              variant === "danger"
                ? "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600"
                : variant === "warning"
                ? "bg-gold-500 text-warm-900 hover:bg-gold-600 focus-visible:ring-gold-500"
                : "bg-terra-500 text-cream-100 hover:bg-terra-600 focus-visible:ring-terra-500",
              loading ? "opacity-60 cursor-not-allowed" : "",
            ].join(" ")}
          >
            {loading ? "Bitte warten…" : confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex gap-4">
        <div className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center ${iconBg}`}>
          <svg className={`w-5 h-5 ${iconColor}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d={variant === "danger"
                ? "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                : "M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"}
            />
          </svg>
        </div>
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)] font-display">{title}</h3>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{message}</p>
        </div>
      </div>
    </Modal>
  );
}