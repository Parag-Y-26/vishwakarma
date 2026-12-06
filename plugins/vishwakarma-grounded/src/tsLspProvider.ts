import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { FileSystem } from '@deepseek-ai/dsh-fs';
import {
  LspError,
  LspProviderId,
  type LspLocation,
  type LspProvider,
  type LspProviderQuery,
  type LspQueryResult,
  type LspRange,
} from '@deepseek-ai/dsh-lsp';

const TS_EXTENSIONS: Readonly<Record<string, string>> = {
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascriptreact',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
};

function normalizePathSlashes(value: string): string {
  return value.replaceAll('\\', '/');
}

function spanToRange(sourceFile: ts.SourceFile, start: number, length: number): LspRange {
  const safeStart = Math.max(0, Math.min(start, sourceFile.text.length));
  const safeEnd = Math.max(safeStart, Math.min(start + Math.max(0, length), sourceFile.text.length));
  const startPos = sourceFile.getLineAndCharacterOfPosition(safeStart);
  const endPos = sourceFile.getLineAndCharacterOfPosition(safeEnd);
  return {
    start: { line: startPos.line, character: startPos.character },
    end: { line: endPos.line, character: endPos.character },
  };
}

function dedupeLocations(items: readonly LspLocation[]): LspLocation[] {
  const seen = new Set<string>();
  const unique: LspLocation[] = [];
  for (const loc of items) {
    const key = `${loc.uri}:${loc.range.start.line}:${loc.range.start.character}:${loc.range.end.line}:${loc.range.end.character}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(loc);
  }
  return unique;
}

/**
 * Creates a transient in-process TypeScript Compiler API provider registered on `ctx.lsp`,
 * reading workspace files exclusively through `ctx.fs` containment boundaries.
 */
export function createTypeScriptLspProvider(fs: FileSystem): LspProvider {
  return {
    id: LspProviderId('typescript-inproc'),
    extensionToLanguage: TS_EXTENSIONS,

    async query(request: LspProviderQuery, signal?: AbortSignal): Promise<LspQueryResult> {
      signal?.throwIfAborted();

      const workspaceTarget = await fs.resolve(request.workspaceRoot, { signal });
      const workspaceInfo = await fs.stat(workspaceTarget, signal);
      if (!workspaceInfo || workspaceInfo.type !== 'directory') {
        throw new LspError(`workspaceRoot "${request.workspaceRoot}" is not a readable directory`, 'LSP_WORKSPACE_REQUIRED');
      }

      const fileTarget = await fs.resolve(request.filePath, {
        cwd: fs.processPath(workspaceTarget),
        signal,
      });
      if (!fs.contains(workspaceTarget, fileTarget)) {
        throw new LspError(`source "${request.filePath}" lies outside workspace`, 'LSP_FILE_OUTSIDE_WORKSPACE');
      }

      const content = await fs.readText(fileTarget, signal);
      signal?.throwIfAborted();

      const processFilePath = normalizePathSlashes(fs.processPath(fileTarget));
      const resolvedWorkspaceUri = fs.fileUrl(workspaceTarget);
      const targetUri = fs.fileUrl(fileTarget);

      const snapshots = new Map<string, ts.IScriptSnapshot>();
      snapshots.set(processFilePath.toLowerCase(), ts.ScriptSnapshot.fromString(content));

      const host: ts.LanguageServiceHost = {
        getCompilationSettings: () => ({
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          allowJs: true,
          jsx: ts.JsxEmit.ReactJSX,
          strict: true,
        }),
        getScriptFileNames: () => [processFilePath],
        getScriptVersion: () => '1',
        getScriptSnapshot: (fileName) => snapshots.get(normalizePathSlashes(fileName).toLowerCase()),
        getCurrentDirectory: () => normalizePathSlashes(fs.processPath(workspaceTarget)),
        getDefaultLibFileName: () => ts.getDefaultLibFilePath({ target: ts.ScriptTarget.ES2022 }),
        fileExists: (fileName) => {
          const normalized = normalizePathSlashes(fileName).toLowerCase();
          if (snapshots.has(normalized)) return true;
          return ts.sys.fileExists(fileName);
        },
        readFile: (fileName) => {
          const normalized = normalizePathSlashes(fileName).toLowerCase();
          const cached = snapshots.get(normalized);
          if (cached) return cached.getText(0, cached.getLength());
          return ts.sys.readFile(fileName);
        },
      };

      const service = ts.createLanguageService(host, ts.createDocumentRegistry());
      try {
        const program = service.getProgram();
        const sourceFile = program?.getSourceFile(processFilePath);
        if (!sourceFile) {
          throw new LspError(`failed to parse TypeScript source "${request.filePath}"`, 'LSP_MALFORMED_RESPONSE');
        }

        const clampedLine = Math.max(0, Math.min(request.position.line, Math.max(0, sourceFile.getLineStarts().length - 1)));
        const offset = Math.min(
          sourceFile.text.length,
          sourceFile.getPositionOfLineAndCharacter(clampedLine, Math.max(0, request.position.character)),
        );

        const toUri = (fileName: string): string => {
          if (normalizePathSlashes(fileName).toLowerCase() === processFilePath.toLowerCase()) {
            return targetUri;
          }
          return pathToFileURL(fileName).toString();
        };

        switch (request.operation) {
          case 'hover': {
            const info = service.getQuickInfoAtPosition(processFilePath, offset);
            if (!info) {
              return { kind: 'hover', hover: null };
            }
            const signature = ts.displayPartsToString(info.displayParts);
            const docs = ts.displayPartsToString(info.documentation);
            const contents = docs ? `${signature}\n\n${docs}` : signature;
            return {
              kind: 'hover',
              hover: {
                contents,
                range: spanToRange(sourceFile, info.textSpan.start, info.textSpan.length),
              },
            };
          }

          case 'goToDefinition': {
            const def = service.getDefinitionAndBoundSpan(processFilePath, offset);
            const locations: LspLocation[] = [];
            for (const item of def?.definitions ?? []) {
              const targetSf = program?.getSourceFile(item.fileName);
              if (!targetSf) continue;
              locations.push({
                uri: toUri(item.fileName),
                range: spanToRange(targetSf, item.textSpan.start, item.textSpan.length),
              });
            }
            return {
              kind: 'locations',
              locations: dedupeLocations(locations),
              resolvedWorkspaceUri,
            };
          }

          case 'goToImplementation': {
            const impls = service.getImplementationAtPosition(processFilePath, offset) ?? [];
            const locations: LspLocation[] = [];
            for (const item of impls) {
              const targetSf = program?.getSourceFile(item.fileName);
              if (!targetSf) continue;
              locations.push({
                uri: toUri(item.fileName),
                range: spanToRange(targetSf, item.textSpan.start, item.textSpan.length),
              });
            }
            return {
              kind: 'locations',
              locations: dedupeLocations(locations),
              resolvedWorkspaceUri,
            };
          }

          case 'findReferences': {
            const refSymbols = service.findReferences(processFilePath, offset) ?? [];
            const locations: LspLocation[] = [];
            for (const refSymbol of refSymbols) {
              for (const ref of refSymbol.references) {
                const targetSf = program?.getSourceFile(ref.fileName);
                if (!targetSf) continue;
                locations.push({
                  uri: toUri(ref.fileName),
                  range: spanToRange(targetSf, ref.textSpan.start, ref.textSpan.length),
                });
              }
            }
            return {
              kind: 'locations',
              locations: dedupeLocations(locations),
              resolvedWorkspaceUri,
            };
          }
        }
      } finally {
        service.dispose();
      }
    },
  };
}
