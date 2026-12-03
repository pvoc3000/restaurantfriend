"use client";

import { InlineValue } from "@/components/catalog/InlineValue";

/**
 * The recipe's name as its heading, editable in place (Mark, 2026-12-03:
 * "we need to be able to edit a recipe name"). `ProductionItemTitle`'s shape,
 * keeping the h1's dotted underline rather than a box. Until this the name was
 * plain text, so a typo in New Recipe could never be put right.
 *
 * No duplicate check: 036 never made the name unique. The name does decide
 * which of an element's recipes costs it (`costingRecipe`, first by name), so a
 * rename can move that, as it always could in FileMaker.
 */
export function RecipeTitle({
  recipe,
  editable,
}: {
  recipe: { id: string; name: string };
  editable: boolean;
}) {
  return (
    <h1 className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]">
      <InlineValue
        readOnly={!editable}
        table="production_recipes"
        id={recipe.id}
        column="name"
        value={recipe.name}
        nullable={false}
        ariaLabel="Recipe name"
        placeholder="Untitled recipe"
        className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]"
      />
    </h1>
  );
}
