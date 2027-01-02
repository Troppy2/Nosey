import type { Monaco } from "@monaco-editor/react";

/** Python imports LeetCode solutions use, offered as you type in the code editor:
    - at the start of a line, "from c" or "imp" offers whole import lines
    - after "from collections import ", the names in that module
    - in code, "heappush" or "deque" finishes the name and adds its import at the top */

// Common ones first: the order here is the order in the list.
const MODULES: Record<string, string[]> = {
  collections: ["defaultdict", "deque", "Counter", "OrderedDict"],
  heapq: ["heappush", "heappop", "heapify", "heappushpop", "heapreplace", "nlargest", "nsmallest"],
  typing: ["List", "Optional", "Dict", "Set", "Tuple"],
  functools: ["cache", "lru_cache", "cmp_to_key", "reduce"],
  bisect: ["bisect_left", "bisect_right", "insort"],
  math: ["inf", "gcd", "sqrt", "ceil", "floor", "comb"],
  itertools: ["accumulate", "combinations", "permutations", "product", "pairwise", "groupby", "chain", "zip_longest"],
  string: ["ascii_lowercase", "ascii_uppercase", "digits"],
  random: ["randint", "choice", "shuffle"],
};

const WHOLE_MODULES = ["heapq", "math", "bisect", "collections", "itertools", "functools", "string", "random"];

// Names that are also everyday variable names ("product", "cache", "inf") stay out of
// this list, so Enter on your own variable never adds an import.
const AUTO_IMPORT: [name: string, module: string][] = [
  ...["defaultdict", "deque", "Counter", "OrderedDict"].map((name): [string, string] => [name, "collections"]),
  ...MODULES.heapq.map((name): [string, string] => [name, "heapq"]),
  ...["lru_cache", "cmp_to_key"].map((name): [string, string] => [name, "functools"]),
  ...MODULES.bisect.map((name): [string, string] => [name, "bisect"]),
  ...["accumulate", "combinations", "permutations", "zip_longest"].map((name): [string, string] => [name, "itertools"]),
];
const AUTO_MODULES = ["heapq", "math", "itertools", "functools"];

export type ImportEdit = { line: number; column: number; text: string };
export type ImportSuggestion = {
  label: string;
  kind: "line" | "name" | "module";
  /** 1-based column where the replaced text starts; it ends at the cursor. */
  startColumn: number;
  detail?: string;
  /** The import to add elsewhere in the file when this is picked. */
  edit?: ImportEdit;
};

type FromImport = { module: string; names: string[]; line: number; mergeColumn: number | null };

function readImports(lines: string[]) {
  const froms: FromImport[] = [];
  const modules = new Set<string>();
  let lastLine = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const plain = /^import\s+([^#]+)/.exec(lines[i]);
    if (plain) {
      plain[1].split(",").forEach((part) => modules.add(part.trim()));
      lastLine = i + 1;
      continue;
    }
    const from = /^from\s+([\w.]+)\s+import\s+([^#]*)/.exec(lines[i]);
    if (!from) continue;
    const start = i;
    let names = from[2];
    while (i + 1 < lines.length && ((names.includes("(") && !names.includes(")")) || names.trimEnd().endsWith("\\"))) {
      i += 1;
      names = `${names.trimEnd().replace(/\\$/, "")} ${lines[i].replace(/#.*/, "")}`;
    }
    const oneLine = i === start && !names.includes("(") && names.trim() !== "" && !names.includes("*");
    froms.push({
      module: from[1],
      names: names.replace(/[()]/g, "").split(",").map((name) => name.trim()).filter(Boolean),
      line: start + 1,
      mergeColumn: oneLine ? from[0].trimEnd().length + 1 : null,
    });
    lastLine = i + 1;
  }
  return { froms, modules, lastLine };
}

/** Puts a new import line after the imports already there, or at the very top. */
function newLineEdit(lines: string[], lastLine: number, text: string): ImportEdit {
  if (lastLine > 0) return { line: lastLine, column: lines[lastLine - 1].length + 1, text: `\n${text}` };
  return { line: 1, column: 1, text: lines[0]?.trim() ? `${text}\n\n` : `${text}\n` };
}

export function importSuggestions(lines: string[], line: number, column: number): ImportSuggestion[] {
  const before = (lines[line - 1] ?? "").slice(0, column - 1);
  const word = /[A-Za-z_]\w*$/.exec(before)?.[0] ?? "";
  const wordColumn = column - word.length;

  const { froms, modules, lastLine } = readImports(lines);
  const has = (module: string, name: string) =>
    froms.some((from) => from.module === module && (from.names.includes(name) || from.names.includes("*")));

  const names = /^\s*from\s+(\w+)\s+import\s+(.*)$/.exec(before);
  if (names) {
    const taken = names[2].split(",").slice(0, -1).map((name) => name.trim());
    return (MODULES[names[1]] ?? [])
      .filter((name) => !taken.includes(name))
      .map((name) => ({ label: name, kind: "name", startColumn: wordColumn, detail: names[1] }));
  }

  if (before && ("from".startsWith(before) || /^from\s+\w*$/.test(before))) {
    return Object.entries(MODULES).flatMap(([module, all]) =>
      all.filter((name) => !has(module, name)).map((name): ImportSuggestion => ({ label: `from ${module} import ${name}`, kind: "line", startColumn: 1 })));
  }
  if (before && ("import".startsWith(before) || /^import\s+\w*$/.test(before))) {
    return WHOLE_MODULES.filter((module) => !modules.has(module)).map((module) => ({ label: `import ${module}`, kind: "line", startColumn: 1 }));
  }

  // Anything else on an import line, a member like "heapq.", or no word yet: nothing to add.
  if (!word || /^\s*(from|import)\s/.test(before) || before[wordColumn - 2] === ".") return [];

  // A name the code defines itself is the user's, not the library's.
  const defined = (name: string) =>
    lines.some((text) => new RegExp(`(^|[^\\w.])${name}\\s*(:[^=]*)?=(?!=)|\\b(def|class|for)\\s+${name}\\b`).test(text));

  const found: ImportSuggestion[] = AUTO_IMPORT
    .filter(([name, module]) => !has(module, name) && !defined(name))
    .map(([name, module]) => {
      const merge = froms.find((from) => from.module === module && from.mergeColumn !== null);
      const edit = merge
        ? { line: merge.line, column: merge.mergeColumn as number, text: `, ${name}` }
        : newLineEdit(lines, lastLine, `from ${module} import ${name}`);
      return { label: name, kind: "name", startColumn: wordColumn, detail: `from ${module}`, edit };
    });
  for (const module of AUTO_MODULES) {
    if (modules.has(module) || defined(module)) continue;
    found.push({
      label: module,
      kind: "module",
      startColumn: wordColumn,
      detail: `import ${module}`,
      edit: newLineEdit(lines, lastLine, `import ${module}`),
    });
  }
  return found;
}

/** Turns the suggestions on for one mounted editor. They go away with it. */
export function addPythonImports(editor: any, monaco: Monaco, allowed: () => boolean) {
  const kinds = monaco.languages.CompletionItemKind;
  const kindOf = { line: kinds.Snippet, name: kinds.Function, module: kinds.Module };
  // "*" on purpose: Monaco drops its own word suggestions whenever a provider with a
  // more specific selector (such as "python") has results.
  const provider = monaco.languages.registerCompletionItemProvider("*", {
    provideCompletionItems(model: any, position: any) {
      if (model !== editor.getModel() || model.getLanguageId() !== "python" || !allowed()) return { suggestions: [] };
      const found = importSuggestions(model.getLinesContent(), position.lineNumber, position.column);
      return {
        suggestions: found.map((item, index) => ({
          label: item.edit ? { label: item.label, description: item.detail } : item.label,
          kind: kindOf[item.kind],
          insertText: item.label,
          filterText: item.label,
          // On a tie the user's own names come first in code ("~" sorts after letters),
          // and the library's come first on an import line ("!" sorts before them).
          sortText: `${item.edit ? "~" : "!"}${String(index).padStart(3, "0")}`,
          range: new monaco.Range(position.lineNumber, item.startColumn, position.lineNumber, position.column),
          additionalTextEdits: item.edit
            ? [{ range: new monaco.Range(item.edit.line, item.edit.column, item.edit.line, item.edit.column), text: item.edit.text }]
            : undefined,
        })),
      };
    },
  });
  editor.onDidDispose(() => provider.dispose());
}
