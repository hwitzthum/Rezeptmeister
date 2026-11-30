import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import ScannenClient from "./ScannenClient";

export default async function ScannenPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/auth/anmelden");
  }

  // Ohne Schlüssel scheitert der Scan erst nach dem Upload — vorher hinweisen.
  const userRow = await db.query.users.findFirst({
    where: eq(users.id, session.user.id),
    columns: { apiKeyEncrypted: true, apiProvider: true },
  });
  const hasApiKey = !!userRow?.apiKeyEncrypted && userRow.apiProvider === "gemini";

  return <ScannenClient hasApiKey={hasApiKey} />;
}
