import type { Metadata } from "next";
import { db } from "@/db";
import { readShopping } from "@/db/shopping";
import { requireUser } from "@/server/auth";
import { ShoppingList } from "./shopping-list";

export const metadata: Metadata = { title: "Compras" };

export default async function Page() {
  await requireUser();
  return <ShoppingList {...await readShopping(db)} />;
}
