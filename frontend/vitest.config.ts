import { defineConfig } from "vitest/config";
import fs from "fs";
import path from "path";

/**
 * DATABASE_URL einmal im Hauptprozess lesen und an die Worker vererben.
 * .env.local ist ein 1Password-Mount: lesen mehrere Integrationstests sie
 * gleichzeitig, bekommt einer einen leeren Inhalt und überspringt sich still.
 */
function databaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.resolve(__dirname, ".env.local");
  if (!fs.existsSync(envFile)) return undefined;
  return fs
    .readFileSync(envFile, "utf8")
    .match(/^DATABASE_URL=(.*)$/m)?.[1]
    .trim()
    .replace(/^["']|["']$/g, "");
}

const url = databaseUrl();

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    env: url ? { DATABASE_URL: url } : {},
    include: ["src/**/__tests__/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
