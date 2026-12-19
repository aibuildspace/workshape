"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";

export function WorkspaceDialog({ title, subtitle, triggerLabel, primaryTrigger = false, initiallyOpen = false, className, controls, children, dialogRef, onDismiss }: {
  title: string; subtitle?: string; triggerLabel?: ReactNode; onDismiss?: () => void; primaryTrigger?: boolean; initiallyOpen?: boolean; className?: string; controls?: ReactNode; children: ReactNode;
  dialogRef?: RefObject<HTMLDialogElement | null>;
}) {
  const localDialog = useRef<HTMLDialogElement>(null);
  const dialog = dialogRef ?? localDialog;
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const modal = dialog.current;
    if (initiallyOpen && modal && !modal.open) {
      modal.showModal();
      close.current?.focus();
    }
  }, [dialog, initiallyOpen]);

  return <>
    {triggerLabel !== null && <button ref={trigger} type="button" className={`button ${primaryTrigger ? "button-primary" : "button-secondary"}`} aria-haspopup="dialog"
      onClick={() => { dialog.current?.showModal(); close.current?.focus(); }}>{triggerLabel ?? title}</button>}
    <dialog ref={dialog} className={className ? `workspace-dialog ${className}` : "workspace-dialog"} aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
      }}
      onClose={() => { trigger.current?.focus({ preventScroll: true }); onDismiss?.(); }}>
      <div className="workspace-dialog-header">
        <div><h2 id={titleId}>{title}</h2>{subtitle && <p className="muted">{subtitle}</p>}</div>
        <button ref={close} type="button" className="workspace-dialog-close"
          aria-label="Close" title="Close" onClick={() => dialog.current?.close()}><span aria-hidden="true">×</span></button>
      </div>
      {controls}
      <div className="workspace-dialog-body" tabIndex={0} role="region" aria-label={`${title} content`}>
        {children}
      </div>
    </dialog>
  </>;
}
