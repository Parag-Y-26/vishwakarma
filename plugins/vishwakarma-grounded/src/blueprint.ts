import { basename, dirname, posix } from 'node:path';
import ts from 'typescript';
import type { FileSystem, FsTarget } from '@deepseek-ai/dsh-fs';
import type { LspService } from '@deepseek-ai/dsh-lsp';
import type { SceneEdge, SceneGroup, SceneNode } from '../../../web/src/types/scene.ts';
import type { CanvasUpdate } from '../../vishwakarma-canvas/src/scene.ts';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'coverage',
  'harness',
  '.dsh',
  '.dsh-build',
  'playwright-report',
  'test-results',
]);

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'] as const;

interface ScannedModule {
  id: string;
  relPath: string;
  processPath: string;
  target: FsTarget;
  folder: string;
  kind: string;
  primaryExport: string | null;
  primaryExportPos: { line: number; character: number } | null;
  exportCount: number;
  importSpecifiers: string[];
  lspRefs: number;
}

export interface BlueprintSummary {
  scannedFiles: number;
  nodeCount: number;
  edgeCount: number;
  groupCount: number;
  lspQueriesRun: number;
  hotspots: string[];
  update: CanvasUpdate;
}

function normalizeSlashes(value: string): string {
  return value.replaceAll('\\', '/');
}

function isSourceFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.d.ts') || lower.endsWith('.test.ts') || lower.endsWith('.test.tsx') || lower.endsWith('.spec.ts')) {
    return false;
  }
  return SOURCE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function inferModuleKind(relPath: string): string {
  const lower = normalizeSlashes(relPath).toLowerCase();
  if (lower.includes('/api/') || lower.includes('route.')) return 'api';
  if (lower.includes('/store')) return 'store';
  if (lower.includes('/engine')) return 'engine';
  if (lower.includes('/components') || lower.endsWith('.tsx') || lower.endsWith('.jsx')) return 'component';
  if (lower.includes('/plugins')) return 'plugin';
  if (lower.includes('/types') || lower.endsWith('types.ts')) return 'types';
  if (lower.includes('/server')) return 'service';
  return 'module';
}

function slugifyModuleId(relPath: string, seen: Set<string>): string {
  const clean = normalizeSlashes(relPath)
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 36);
  const root = clean.length > 0 ? clean : 'module';
  if (!seen.has(root)) {
    seen.add(root);
    return root;
  }
  let suffix = 2;
  while (seen.has(`${root}-${suffix}`)) suffix += 1;
  const next = `${root}-${suffix}`;
  seen.add(next);
  return next;
}

function parseModuleAst(processPath: string, sourceText: string): {
  primaryExport: string | null;
  primaryExportPos: { line: number; character: number } | null;
  exportCount: number;
  importSpecifiers: string[];
} {
  const sf = ts.createSourceFile(processPath, sourceText, ts.ScriptTarget.ES2022, true);
  const importSpecifiers: string[] = [];
  let exportCount = 0;
  let primaryExport: string | null = null;
  let primaryExportPos: { line: number; character: number } | null = null;

  const recordExport = (name: string, node: ts.Node) => {
    exportCount += 1;
    if (!primaryExport) {
      primaryExport = name;
      const lc = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      primaryExportPos = { line: lc.line, character: lc.character };
    }
  };

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      importSpecifiers.push(stmt.moduleSpecifier.text);
      continue;
    }
    const hasExportModifier =
      ts.canHaveModifiers(stmt) &&
      (ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false);
    if (!hasExportModifier) continue;

    if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) && stmt.name) {
      recordExport(stmt.name.text, stmt.name);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) recordExport(decl.name.text, decl.name);
      }
    } else {
      exportCount += 1;
    }
  }

  return { primaryExport, primaryExportPos, exportCount, importSpecifiers };
}

async function collectSourceEntries(params: {
  fs: FileSystem;
  rootTarget: FsTarget;
  rootProcessPath: string;
  maxFiles: number;
  signal?: AbortSignal;
}): Promise<{ relPath: string; processPath: string; target: FsTarget }[]> {
  const { fs, rootTarget, maxFiles, signal } = params;
  const rootNorm = normalizeSlashes(params.rootProcessPath).replace(/\/+$/, '');
  const results: { relPath: string; processPath: string; target: FsTarget }[] = [];
  const queue: FsTarget[] = [rootTarget];

  while (queue.length > 0 && results.length < maxFiles) {
    signal?.throwIfAborted();
    const dirTarget = queue.shift()!;
    const entries = await fs.listDir(dirTarget, signal);
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (entry.type === 'directory') {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.')) {
          queue.push(entry.target);
        }
        continue;
      }
      if (entry.type !== 'file' || !isSourceFile(entry.name)) continue;
      const fullNorm = normalizeSlashes(fs.processPath(entry.target));
      const rel = fullNorm.startsWith(`${rootNorm}/`)
        ? fullNorm.slice(rootNorm.length + 1)
        : entry.name;
      results.push({ relPath: rel, processPath: fullNorm, target: entry.target });
    }
  }
  return results;
}

function stripExt(relPath: string): string {
  return normalizeSlashes(relPath).replace(/\.[a-z0-9]+$/i, '');
}

function resolveInternalTarget(
  fromRelPath: string,
  specifier: string,
  byNoExt: Map<string, ScannedModule>,
): ScannedModule | undefined {
  let candidateBase: string | null = null;
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const dir = posix.dirname(normalizeSlashes(fromRelPath));
    candidateBase = posix.normalize(posix.join(dir === '.' ? '' : dir, stripExt(specifier)));
  } else if (specifier.startsWith('@/')) {
    candidateBase = stripExt(specifier.slice(2));
  }
  if (!candidateBase) return undefined;

  return byNoExt.get(candidateBase) ?? byNoExt.get(`${candidateBase}/index`);
}

/**
 * Traverses workspace source files via `ctx.fs`, runs `ctx.lsp` reference queries on exported
 * symbols, and constructs a grouped architectural `CanvasUpdate` Living Blueprint.
 */
export async function scanCodebaseToBlueprint(params: {
  fs: FileSystem;
  lsp?: LspService;
  workspaceRoot: string;
  targetPath?: string;
  maxNodes?: number;
  signal?: AbortSignal;
}): Promise<BlueprintSummary> {
  const { fs, lsp, workspaceRoot, targetPath = '.', signal } = params;
  const maxNodes = Math.max(4, Math.min(params.maxNodes ?? 18, 28));

  const workspaceTarget = await fs.resolve(workspaceRoot, { signal });
  const scanTarget = await fs.resolve(targetPath, {
    cwd: fs.processPath(workspaceTarget),
    signal,
  });
  if (!fs.contains(workspaceTarget, scanTarget)) {
    throw new Error(`targetPath "${targetPath}" lies outside workspace`);
  }

  const scanInfo = await fs.stat(scanTarget, signal);
  if (!scanInfo || scanInfo.type !== 'directory') {
    throw new Error(`targetPath "${targetPath}" is not a directory`);
  }

  const scanProcessPath = fs.processPath(scanTarget);
  const files = await collectSourceEntries({
    fs,
    rootTarget: scanTarget,
    rootProcessPath: scanProcessPath,
    maxFiles: maxNodes,
    signal,
  });

  if (files.length === 0) {
    throw new Error(`No TypeScript/JavaScript source modules found under "${targetPath}"`);
  }

  const seenIds = new Set<string>();
  const modules: ScannedModule[] = [];
  const byNoExt = new Map<string, ScannedModule>();

  for (const file of files) {
    signal?.throwIfAborted();
    const content = await fs.readText(file.target, signal);
    const ast = parseModuleAst(file.processPath, content);
    const parentDir = normalizeSlashes(dirname(file.relPath));
    const folder = parentDir === '.' ? 'root' : parentDir.split('/')[0];
    const mod: ScannedModule = {
      id: slugifyModuleId(file.relPath, seenIds),
      relPath: file.relPath,
      processPath: file.processPath,
      target: file.target,
      folder,
      kind: inferModuleKind(file.relPath),
      primaryExport: ast.primaryExport,
      primaryExportPos: ast.primaryExportPos,
      exportCount: ast.exportCount,
      importSpecifiers: ast.importSpecifiers,
      lspRefs: 0,
    };
    modules.push(mod);
    byNoExt.set(stripExt(file.relPath), mod);
  }

  let lspQueriesRun = 0;
  if (lsp) {
    const candidates = modules.filter((m) => m.primaryExportPos !== null).slice(0, 8);
    for (const mod of candidates) {
      if (!mod.primaryExportPos) continue;
      try {
        const res = await lsp.query(
          {
            operation: 'findReferences',
            filePath: mod.processPath,
            position: mod.primaryExportPos,
            workspaceRoot: fs.processPath(workspaceTarget),
          },
          signal,
        );
        lspQueriesRun += 1;
        if (res.kind === 'locations') {
          mod.lspRefs = res.locations.length;
        }
      } catch {
        // Keep blueprint resilient if one module lacks a resolvable symbol or parser type.
      }
    }
  }

  const incomingCounts = new Map<string, number>();
  const edges: SceneEdge[] = [];
  const edgeKeys = new Set<string>();

  for (const mod of modules) {
    for (const spec of mod.importSpecifiers) {
      const targetMod = resolveInternalTarget(mod.relPath, spec, byNoExt);
      if (!targetMod || targetMod.id === mod.id) continue;
      const edgeKey = `${mod.id}->${targetMod.id}`;
      if (edgeKeys.has(edgeKey)) continue;
      edgeKeys.add(edgeKey);
      incomingCounts.set(targetMod.id, (incomingCounts.get(targetMod.id) ?? 0) + 1);
      edges.push({
        id: `e-${mod.id}-${targetMod.id}`.slice(0, 48),
        source: mod.id,
        target: targetMod.id,
        label: 'imports',
        dashed: false,
      });
    }
  }

  const folderBuckets = new Map<string, string[]>();
  for (const mod of modules) {
    const list = folderBuckets.get(mod.folder) ?? [];
    list.push(mod.id);
    folderBuckets.set(mod.folder, list);
  }

  const groups: SceneGroup[] = [];
  const groupByNode = new Map<string, string>();
  for (const [folder, ids] of folderBuckets.entries()) {
    if (ids.length < 2) continue;
    const groupId = `grp-${folder.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
    groups.push({ id: groupId, label: folder === 'root' ? 'Entry Modules' : `${folder}/`, nodeIds: ids });
    for (const id of ids) groupByNode.set(id, groupId);
  }

  const nodes: SceneNode[] = modules.map((mod) => {
    const fanIn = incomingCounts.get(mod.id) ?? 0;
    const parts: string[] = [];
    if (mod.primaryExport) parts.push(mod.primaryExport);
    if (mod.lspRefs > 0) parts.push(`lspRefs:${mod.lspRefs}`);
    else parts.push(`exports:${mod.exportCount}`);
    return {
      id: mod.id,
      label: basename(mod.relPath),
      subtitle: parts.join(' · '),
      kind: mod.kind,
      status: fanIn >= 2 || mod.lspRefs >= 3 ? 'active' : 'normal',
      ...(groupByNode.get(mod.id) ? { groupId: groupByNode.get(mod.id) } : {}),
      meta: { filePath: mod.relPath, exports: mod.exportCount, lspRefs: mod.lspRefs, fanIn },
    };
  });

  const sortedHotspots = [...modules]
    .sort((a, b) => (b.lspRefs + (incomingCounts.get(b.id) ?? 0)) - (a.lspRefs + (incomingCounts.get(a.id) ?? 0)))
    .slice(0, 3);

  const update: CanvasUpdate = {
    action: 'switch_surface',
    surface: 'graph',
    reason: `Codebase blueprint for ${targetPath} (${nodes.length} modules, ${edges.length} imports, ${lspQueriesRun} LSP symbol queries)`,
    payload: {
      nodes,
      edges,
      groups,
      focusIds: sortedHotspots.slice(0, 2).map((m) => m.id),
    },
  };

  return {
    scannedFiles: files.length,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    groupCount: groups.length,
    lspQueriesRun,
    hotspots: sortedHotspots.map((m) => basename(m.relPath)),
    update,
  };
}
