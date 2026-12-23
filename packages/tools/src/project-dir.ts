import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * The game a command works on: `--project-dir`, else the folder it runs in, else
 * the only game of the monorepo it runs in.
 */
export function findProjectDir(cwd: string, flag?: string): string {
  if (flag) return resolve(cwd, flag);
  if (!existsSync(join(cwd, "pnpm-workspace.yaml"))) return resolve(cwd);

  const games = ["apps", "examples"].flatMap((folder) => {
    const dir = join(cwd, folder);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).map((name) => join(dir, name)).filter((game) => existsSync(join(game, "public")));
  });
  const own = games.filter((game) => relative(cwd, game).startsWith("apps"));
  if (own.length === 1) return own[0];
  if (games.length === 1) return games[0];

  const names = games.map((game) => relative(cwd, game).replaceAll("\\", "/"));
  throw new Error(`Which game? Add --project-dir=${names[0] ?? "<folder>"}${names.length > 1 ? ` (or ${names.slice(1).join(", ")})` : ""}`);
}
