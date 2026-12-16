import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const ROOT = process.cwd();
const SCAN_DIRS = [
  "packages/protocol/src",
  "apps/signaling/src",
  "apps/web/src",
  "apps/agent/src",
];

const violations = [];

function walk(dir) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  const entries = fs.readdirSync(full, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const abs = path.join(full, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(path.relative(ROOT, abs)));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      files.push(abs);
    }
  }
  return files;
}

function lineAndCol(sourceFile, pos) {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return `${line + 1}:${character + 1}`;
}

function checkFile(absPath) {
  const rel = path.relative(ROOT, absPath).replace(/\\/g, "/");
  const code = fs.readFileSync(absPath, "utf8");
  const scriptKind = absPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(absPath, code, ts.ScriptTarget.ES2022, true, scriptKind);

  // 1. Comment & directive hygiene: disallow @ts-ignore, @ts-expect-error, @ts-nocheck, TODO/FIXME stubs
  const lines = code.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (/@ts-(ignore|expect-error|nocheck)\b/.test(line)) {
      violations.push(`${rel}:${ln} [no-ts-suppression] Forbidden TypeScript suppression directive`);
    }
    if (/\b(TODO|FIXME|XXX)\b/.test(line) && /\/\/|\/\*/.test(line)) {
      violations.push(`${rel}:${ln} [no-todo-stub] Unresolved TODO/FIXME placeholder in production code`);
    }
    if (/eslint-disable/.test(line)) {
      violations.push(`${rel}:${ln} [no-lint-disable] Lint suppression comment is forbidden`);
    }
  });

  // 2. AST structural checks: disallow explicit `any`, `eval()`, `dangerouslySetInnerHTML`, `debugger`
  function visit(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} [no-explicit-any] Explicit 'any' type is forbidden`
      );
    }
    if (node.kind === ts.SyntaxKind.DebuggerStatement) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} [no-debugger] Debugger statement left in source`
      );
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "eval") {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} [no-eval] Direct eval() is forbidden`
      );
    }
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === "dangerouslySetInnerHTML") {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} [no-dangerous-html] dangerouslySetInnerHTML is forbidden`
      );
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
}

const targetFilter = process.argv[2] ? process.argv[2].replace(/\\/g, "/") : "";
let scanned = 0;

for (const dir of SCAN_DIRS) {
  if (targetFilter && !dir.startsWith(targetFilter)) continue;
  for (const file of walk(dir)) {
    checkFile(file);
    scanned += 1;
  }
}

if (violations.length > 0) {
  console.error(`Lint failed with ${violations.length} violation(s) across ${scanned} file(s):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(`Lint passed: 0 violations across ${scanned} TypeScript/TSX file(s).`);
