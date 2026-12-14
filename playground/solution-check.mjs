// Rider's Solution view shows only what TypeSpecPlayground.slnx lists, so a playground file that is
// missing there is invisible in the IDE. This fails when the list and the folder disagree.
// Run: bun run playground/solution-check.mjs
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const playground = dirname(fileURLToPath(import.meta.url));
const solutionName = "TypeSpecPlayground.slnx";

// Rider writes paths with backslashes, hand edits use slashes; both name the same file.
const entries = [...readFileSync(resolve(playground, solutionName), "utf8").matchAll(/<(File|Project) Path="([^"]+)"/g)].map(
  ([, kind, path]) => ({ kind, path: path.replaceAll("\\", "/") }),
);
const listedFiles = new Set(entries.filter((entry) => entry.kind === "File").map((entry) => entry.path));
const listedProjects = new Set(entries.filter((entry) => entry.kind === "Project").map((entry) => entry.path));

// Tracked files plus new ones that are not ignored, so a file counts before its first commit.
const git = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: playground, encoding: "utf8" });
if (git.status !== 0) {
  console.error(`git ls-files failed: ${git.stderr.trim()}`);
  process.exit(1);
}
const onDisk = git.stdout.split("\0").filter((path) => path && path !== solutionName && existsSync(resolve(playground, path)));
const projectDirs = onDisk.filter((path) => path.endsWith(".csproj")).map((path) => `${dirname(path)}/`);

const problems = [];
for (const { path } of entries) {
  if (!existsSync(resolve(playground, path))) problems.push(`listed, but not on disk: ${path} (remove its line)`);
}
for (const path of onDisk) {
  const folder = path.includes("/") ? path.split("/")[0] : "Solution Items";
  if (path.endsWith(".csproj")) {
    if (!listedProjects.has(path)) problems.push(`not listed: add <Project Path="${path}" /> to the folder "/${folder}/"`);
  } else if (!projectDirs.some((dir) => path.startsWith(dir)) && !listedFiles.has(path)) {
    // Files inside a C# project's folder show under the project node and need no line of their own.
    problems.push(`not listed: add <File Path="${path}" /> to the folder "/${folder}/"`);
  }
}

if (problems.length > 0) {
  console.error(`${solutionName} and the playground folder disagree:`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(`${solutionName} lists all ${onDisk.length} playground files (${listedProjects.size} projects, ${listedFiles.size} files incl. ${[...listedFiles].filter((path) => path.startsWith("../")).length} from the repository root).`);
