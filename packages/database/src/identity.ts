import { eq } from "drizzle-orm"
import type { Database } from "./index"
import { actors, users } from "./schema"

export async function ensureHumanActor(db: Database, userId: string) {
  const findActor = () =>
    db
      .select({ id: actors.id, type: actors.type })
      .from(actors)
      .where(eq(actors.userId, userId))

  const [existing] = await findActor()
  if (existing?.type === "human")
    return { id: existing.id, type: "human" as const }

  await db
    .insert(actors)
    .values({ userId })
    .onConflictDoNothing({ target: actors.userId })
  const [actor] = await findActor()
  if (actor?.type !== "human")
    throw new Error("Human actor could not be resolved")
  return { id: actor.id, type: "human" as const }
}

export async function updateDisplayName(
  db: Database,
  userId: string,
  name: string,
) {
  const [user] = await db
    .update(users)
    .set({ name, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning({ id: users.id, name: users.name, email: users.email })

  if (!user) throw new Error("User no longer exists")
  return user
}
