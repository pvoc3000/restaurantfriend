"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { alertDialog } from "@/lib/confirm";
import { Dialog, DIALOG_CANCEL_CLASS, DIALOG_COMMIT_CLASS } from "@/components/ui/Dialog";
import { TextInput } from "@/components/ui/TextInput";
import { PickList, type PickOption } from "@/components/ui/PickList";
import { recipeJoinNote, type RecipeLink } from "@/lib/recipes";
import { duplicateRecipe } from "./recipeWrites";

/**
 * DUPLICATE RECIPE asks what the copy is called and what it makes (Mark,
 * 2026-12-03), then makes it from the version on screen (`duplicateRecipe`).
 * It had been a menu row that wrote at once, so every copy arrived named
 * "… copy" against the original's element, and making "Royal icing, green"
 * took a duplicate, a rename and a move.
 *
 * The name STARTS AS THE ORIGINAL'S, which is not the example text a field
 * must not carry: it is the live value being copied, and the usual edit is to
 * add to it ("Royal Icing" → "Royal Icing, green"). Duplicate stays off until
 * the name is different, because two recipes of one name on one list can only
 * be told apart by opening them.
 *
 * Makes starts as the original's element. When the choice would take over
 * another recipe's costing, the dialog says so before anything is written.
 */
export function DuplicateRecipeDialog({
  recipeId,
  recipeName,
  versionId,
  versionLabel,
  elementId,
  elements,
  recipes,
  onClose,
}: {
  recipeId: string;
  recipeName: string;
  /** The version on screen: the one copied. */
  versionId: string;
  versionLabel: string;
  /** The element the original makes, where Makes starts. */
  elementId: string;
  /** Every element, retired ones sunk under their own heading. */
  elements: PickOption[];
  /** Every recipe family, for what the copy does to costs. */
  recipes: RecipeLink[];
  onClose: () => void;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);

  const [name, setName] = useState(recipeName);
  const [makes, setMakes] = useState(elementId);

  const trimmed = name.trim();
  const ready =
    trimmed !== "" && trimmed.toLowerCase() !== recipeName.trim().toLowerCase() && makes !== "";

  const elementName = elements.find((e) => e.value === makes)?.label ?? "That element";
  const note = makes ? recipeJoinNote(recipes, makes, trimmed, elementName) : null;

  function close() {
    if (!pending) onClose();
  }

  function duplicate() {
    if (!ready || pending) return;
    setFailed(null);
    startTransition(async () => {
      const result = await duplicateRecipe(supabase, recipeId, versionId, {
        name: trimmed,
        elementId: makes,
      });
      if ("error" in result) {
        // The recipe may exist even so; land on it rather than report a
        // failure over a record that is really there.
        if (result.id) {
          await alertDialog({ title: "Recipe duplicated in part", body: result.error });
          router.push(`/recipes/${result.id}`);
          router.refresh();
        } else {
          setFailed(result.error);
        }
        return;
      }
      if (result.warning) {
        await alertDialog({ title: "Recipe duplicated", body: result.warning });
      }
      router.push(`/recipes/${result.id}`);
      router.refresh();
    });
  }

  return (
    <Dialog
      title={`Duplicate ${recipeName} v${versionLabel}`}
      onClose={close}
      busy={pending}
      onSubmit={duplicate}
      width="max-w-lg"
      footer={
        <>
          <button type="button" onClick={close} disabled={pending} className={DIALOG_CANCEL_CLASS}>
            Cancel
          </button>
          <button
            type="button"
            onClick={duplicate}
            disabled={!ready || pending}
            className={DIALOG_COMMIT_CLASS}
          >
            {pending ? "Duplicating…" : "Duplicate"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Name">
          <TextInput value={name} onValueChange={setName} aria-label="Recipe name" autoFocus />
        </Field>

        <Field label="Makes">
          <PickList
            variant="field"
            value={makes}
            onPick={setMakes}
            options={elements}
            ariaLabel="Which element this recipe makes"
            placeholder="Choose an element"
          />
        </Field>

        {note ? <p className="text-[13px]">{note}</p> : null}
        {failed ? <p className="text-[13px] text-accent">{failed}</p> : null}
      </div>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
        {label}
      </span>
      {children}
    </div>
  );
}
