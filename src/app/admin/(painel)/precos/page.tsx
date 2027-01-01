import type { Metadata } from "next";
import { asc, isNull } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { tiersVersion } from "@/lib/tiers";
import { requireUser } from "@/server/auth";
import { itemState } from "../components/state";
import { PriceEditor } from "./price-editor";

export const metadata: Metadata = { title: "Preços e pacotes" };

export default async function Page() {
  await requireUser();
  const [sizes, categories, tiers] = await Promise.all([
    db.select().from(t.mealSizes).orderBy(asc(t.mealSizes.position), asc(t.mealSizes.id)),
    db.select().from(t.categories).where(isNull(t.categories.archivedAt)).orderBy(asc(t.categories.position), asc(t.categories.id)),
    db.select().from(t.priceTiers).orderBy(asc(t.priceTiers.quantity)),
  ]);
  const tables = categories.filter((c) => c.kind !== "poke").flatMap((c) => {
    const sized = c.kind === "semanal" || c.kind === "propria";
    return (sized ? sizes.filter((s) => !s.archivedAt) : [null]).map((size) => {
      const own = tiers.filter((x) => x.categoryId === c.id && x.sizeId === (size?.id ?? null)).map(({ quantity, priceCents, active }) => ({ quantity, priceCents, active }));
      return {
        key: `${c.id}:${size?.id ?? ""}`, categoryId: c.id, sizeId: size?.id ?? null, title: size ? `${c.name} ${size.code}` : c.name,
        hidden: !c.active || size?.active === false, version: tiersVersion(own), tiers: own,
      };
    });
  });
  const poke = categories.find((c) => c.kind === "poke");
  return (
    <PriceEditor tables={tables} sized={categories.filter((c) => c.kind === "semanal" || c.kind === "propria").map(({ id, name }) => ({ id, name }))} pokeCents={tiers.find((x) => x.categoryId === poke?.id && x.quantity === 1)?.priceCents ?? null}
      sizes={sizes.map((s) => ({ id: s.id, code: s.code, weightGrams: s.weightGrams, state: itemState(s) }))} />
  );
}
