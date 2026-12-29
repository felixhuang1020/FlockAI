import { redirect } from "next/navigation"
import { getOptionalCurrentUser } from "@/features/auth/current-user"

export default async function HomePage() {
  const user = await getOptionalCurrentUser()
  redirect(user ? "/workspace" : "/login")
}
