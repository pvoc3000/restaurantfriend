"use client";

// Asking the question. The PANEL that answers it is
// `components/ui/ConfirmDialog.tsx`; this half is deliberately component-free.
//
// The split is not tidiness. Fast Refresh does a FULL PAGE RELOAD whenever a
// file that exports a React component is also imported by something outside the
// React tree — and `useAttachmentActions` is a plain hook module that asks a
// confirm, so keeping these functions beside the provider made every edit to
// any of ~20 files reload the whole app. Next says so in as many words in the
// console ("Consider migrating the non-React component export to a separate
// file"). That is worse here than it sounds: a full reload also wipes
// `lib/scrollMemory`, whose whole point is surviving navigation, so the two
// features would have quietly fought each other all day in dev.

export type ConfirmRequest = {
  /**
   * The question, in the black title bar. Short — this is the sentence a
   * `window.confirm` message opened with ("Close 3 orders?").
   */
  title: string;
  /**
   * Everything the reader needs before answering: what is about to happen, what
   * is unresolved, what cannot be undone. Blank lines separate paragraphs and
   * single newlines are kept, so the `· ` lists these messages already carried
   * survive the move verbatim.
   */
  body?: string;
  /** Defaults to a bare "Confirm"; name the act instead where you can. */
  confirmLabel?: string;
  cancelLabel?: string;
  /**
   * `danger` for anything that destroys or discards — the accent commit, and
   * Enter refuses to fire it. Default otherwise, which is the black commit.
   */
  tone?: "default" | "danger";
  /**
   * One consequence of saying yes, offered as a ticked box the reader can
   * untick — the `whatFollows` shape from special orders, where "the app may
   * suggest and must never write" is kept by making every line individually
   * refusable while saving the typing in the ordinary case.
   *
   * ONE, deliberately. A confirm with a list of options is a form, and a form
   * asked at the moment you press a button is a worse form than a screen.
   */
  option?: ConfirmOption;
  /**
   * A second way out that is neither yes nor no — "Open bill" on a confirm
   * that has just told you the bill already exists (Mark, 2026-12-01: the
   * warning named the bill and offered only to make another). A white button
   * between Cancel and the commit. Asked through `confirmDialogWithAlternate`,
   * never `confirmDialog`, whose boolean would read it as a No.
   */
  alternateLabel?: string;
  /**
   * A NOTICE rather than a question — one button, no Cancel. For an error the
   * reader must see (a write that failed on a screen where the failure line is
   * a scroll away), never for anything that writes. See `alertDialog`.
   */
  notice?: boolean;
};

export type ConfirmOption = {
  label: string;
  /** Ticked by default — an offer, not a question. */
  defaultChecked?: boolean;
};

/** What the reader answered: the commit, and the option's final state. */
export type ConfirmOutcome = { ok: boolean; option: boolean; alternate?: boolean };

export type ConfirmAsk = (request: ConfirmRequest) => Promise<ConfirmOutcome>;

/** Set by `ConfirmProvider` on mount. See `confirmDialog`. */
let live: ConfirmAsk | null = null;

/** Called by `ConfirmProvider` on mount, so `confirmDialog` has somewhere to go. */
export function setConfirmHandler(ask: ConfirmAsk) {
  live = ask;
}

/** Cleanup, and only of its OWN registration — a provider being torn down after
 *  its replacement mounted must not unregister the replacement. */
export function clearConfirmHandler(ask: ConfirmAsk) {
  if (live === ask) live = null;
}

/**
 * Ask the question, and resolve true only if the reader takes the commit —
 * Escape, the ✕, clicking away and Cancel all resolve false.
 *
 * This is the one entry point; there is no hook twin, because a confirm is
 * asked from an EVENT HANDLER rather than during render, so a hook would buy
 * nothing and cost a line in every component that asks. Call it exactly where
 * `window.confirm` used to sit:
 *
 * ```ts
 * if (!(await confirmDialog({ title: "Delete 3 lines?", tone: "danger" }))) return;
 * ```
 */
export function confirmDialog(request: ConfirmRequest): Promise<boolean> {
  return ask(request).then((outcome) => outcome.ok);
}

/**
 * The same confirm, when saying yes ALSO does something the reader may decline.
 *
 * Separate from `confirmDialog` rather than a widened return type: that
 * function is called from ~28 places as `if (!(await confirmDialog(…))) return;`
 * and a boolean is exactly what all of them want. A single entry point
 * returning an object would read as truthy at every one of those call sites and
 * work by accident, which is the kind of thing that stops working quietly.
 */
export function confirmDialogWithOption(
  request: ConfirmRequest & { option: ConfirmOption }
): Promise<ConfirmOutcome> {
  return ask(request);
}

/**
 * The same confirm with a third answer: the commit, the alternate, or neither.
 * Separate for the same reason `confirmDialogWithOption` is — every
 * `confirmDialog` caller wants a boolean, and the alternate is not one.
 */
export function confirmDialogWithAlternate(
  request: ConfirmRequest & { alternateLabel: string }
): Promise<"confirm" | "alternate" | "cancel"> {
  return ask(request).then((outcome) =>
    outcome.alternate ? "alternate" : outcome.ok ? "confirm" : "cancel"
  );
}

function ask(request: ConfirmRequest): Promise<ConfirmOutcome> {
  if (live) return live(request);
  // No provider — outside the (app) layout, or a render this beat. Ask the
  // browser rather than returning false (which would silently skip the action)
  // or true (which would silently take it).
  //
  // The OPTION cannot be offered here, so it is stated in the text and comes
  // back at its default: `window.confirm` has one question and one answer, and
  // taking an unmentioned action on the back of it would be worse than either.
  const text = [request.title, request.body, request.option?.label]
    .filter(Boolean)
    .join("\n\n");
  return Promise.resolve({
    ok: window.confirm(text),
    option: request.option?.defaultChecked ?? false,
  });
}

/**
 * Split a `window.confirm`-shaped message into the panel's two parts: the
 * question becomes the title, everything after the first blank line the body.
 *
 * These messages were all written as one string with `\n\n` between paragraphs,
 * and they are carefully worded — they name what is unresolved, what cannot be
 * undone, how many rows carry received quantities. Re-typing 28 of them into
 * title/body pairs by hand is exactly where a wrong warning would get attached
 * to the wrong action, so the split is done here instead and each message moves
 * verbatim. Spread it:
 *
 * ```ts
 * await confirmDialog({ ...splitConfirmMessage(message), tone: "danger" })
 * ```
 */
export function splitConfirmMessage(message: string): { title: string; body?: string } {
  const [title, ...rest] = message.split(/\n\s*\n/);
  const body = rest.join("\n\n").trim();
  return body ? { title: title.trim(), body } : { title: title.trim() };
}

/**
 * Tell the reader something and wait until they have seen it — the confirm
 * dialog with one button (Mark, 2026-09-04, on the plan matrix: a failure
 * reported at the top of the page went unread while he worked at the bottom).
 * Use it for a failed write, never for a question and never for something the
 * screen already says beside the control.
 */
export async function alertDialog(request: { title: string; body?: string; label?: string }): Promise<void> {
  await confirmDialog({
    title: request.title,
    body: request.body,
    confirmLabel: request.label ?? "OK",
    notice: true,
  });
}
