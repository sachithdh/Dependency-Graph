import fs from 'fs';
import path from 'path';
import { globSync } from 'glob';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';

// Deal with esm default export issue for babel/traverse
const traverse = _traverse.default || _traverse;

// Accept directory from CLI arg, fallback to src/
const targetArg = process.argv[2];
const projectRoot = targetArg ? path.resolve(targetArg) : process.cwd();
const analyzeDir = targetArg ? path.resolve(targetArg, 'src') : path.join(process.cwd(), 'src');
const lockFilePath = targetArg
  ? path.join(path.resolve(targetArg), 'package-lock.json')
  : path.join(process.cwd(), 'package-lock.json');
const packageJsonPath = targetArg
  ? path.join(path.resolve(targetArg), 'package.json')
  : path.join(process.cwd(), 'package.json');

console.log(`Analyzing project: ${projectRoot}`);
console.log(`Source directory: ${analyzeDir}`);

function isLocalFile(importPath) {
  return importPath.startsWith('.') || importPath.startsWith('/');
}

function resolveLocalPath(baseFilePath, importPath) {
  let resolvedPath = path.resolve(path.dirname(baseFilePath), importPath);
  const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];
  if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory()) {
    for (const ext of extensions) {
      const indexPath = path.join(resolvedPath, `index${ext}`);
      if (fs.existsSync(indexPath)) return indexPath;
    }
  }
  if (!fs.existsSync(resolvedPath)) {
    for (const ext of extensions) {
      if (fs.existsSync(`${resolvedPath}${ext}`)) return `${resolvedPath}${ext}`;
    }
  }
  return resolvedPath;
}

function extractPackageName(importPath) {
  const parts = importPath.split('/');
  return importPath.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

// ── Parse package-lock.json for full transitive dep tree ─────────────────────
function parseLockFile(lockPath) {
  if (!fs.existsSync(lockPath)) {
    console.warn(`⚠️  No package-lock.json found at: ${lockPath}`);
    return null;
  }

  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf-8'));

  if (lock.lockfileVersion < 2) {
    console.warn('⚠️  Only lockfileVersion 2 or 3 supported for transitive dep resolution.');
    return null;
  }

  // packages is the flat map of all installed packages in lockfileVersion 2/3
  const packages = lock.packages || {};
  
  // Build a map: packageName → { version, license, dependencies, devDependencies, peer, optional, dev }
  const pkgMeta = new Map();

  for (const [pkgPath, info] of Object.entries(packages)) {
    if (pkgPath === '') continue; // root project entry

    // pkgPath looks like "node_modules/foo" or "node_modules/@scope/foo"
    // or "node_modules/foo/node_modules/bar" (nested)
    const name = pkgPath
      .replace(/^.*node_modules\//, '')  // strip prefix up to last node_modules/
      .replace(/\\/g, '/');

    // Use the most-root definition (prefer non-nested)
    const isNested = (pkgPath.match(/node_modules/g) || []).length > 1;
    if (isNested && pkgMeta.has(name)) continue;

    pkgMeta.set(name, {
      name,
      version: info.version || 'unknown',
      license: info.license || null,
      isDev: info.dev === true,
      isOptional: info.optional === true,
      isPeer: info.peer === true,
      dependencies: Object.keys(info.dependencies || {}),
      optionalDependencies: Object.keys(info.optionalDependencies || {}),
      peerDependencies: Object.keys(info.peerDependencies || {}),
      funding: info.funding || null,
      resolved: info.resolved || null,
    });
  }

  return pkgMeta;
}

// ── Parse package.json to know which are direct deps ─────────────────────────
function parsePackageJson(pkgPath) {
  if (!fs.existsSync(pkgPath)) return { direct: new Set(), dev: new Set() };
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
  const direct = new Set(Object.keys(pkg.dependencies || {}));
  const dev = new Set(Object.keys(pkg.devDependencies || {}));
  return { direct, dev };
}

// ── Source file analysis: which files import which packages ───────────────────
function analyzeSourceFiles(directory, projectRootPath) {
  if (!fs.existsSync(directory)) {
    console.warn(`⚠️  Source directory not found: ${directory}`);
    return { fileNodes: new Map(), sourceEdges: [] };
  }

  const files = globSync('**/*.{js,jsx,ts,tsx,mjs,cjs}', {
    cwd: directory,
    ignore: ['**/node_modules/**', '**/*.d.ts', 'dist/**', 'build/**', '.next/**', 'out/**'],
    absolute: true,
  });

  const fileNodes = new Map();
  const sourceEdges = [];
  const edgeSet = new Set();

  const getRelativeId = (absolutePath) =>
    'src/' + path.relative(directory, absolutePath).replace(/\\/g, '/');

  const addFileNode = (id, extra = {}) => {
    if (!fileNodes.has(id)) fileNodes.set(id, { id, ...extra });
  };

  files.forEach(file => {
    const fileId = getRelativeId(file);
    addFileNode(fileId, {
      type: 'file',
      ext: path.extname(file),
      name: path.basename(file),
    });

    const content = fs.readFileSync(file, 'utf-8');

    try {
      const ast = parse(content, {
        sourceType: 'module',
        plugins: ['typescript', 'jsx', 'decorators-legacy'],
        errorRecovery: true,
      });

      const recordImport = (importPath) => {
        if (isLocalFile(importPath)) {
          const resolved = resolveLocalPath(file, importPath);
          const targetId = getRelativeId(resolved);
          addFileNode(targetId, { type: 'file', ext: path.extname(resolved), name: path.basename(resolved) });
          const key = `${fileId}→${targetId}`;
          if (!edgeSet.has(key)) {
            edgeSet.add(key);
            sourceEdges.push({ source: fileId, target: targetId, edgeType: 'file-import' });
          }
        } else {
          const pkgName = extractPackageName(importPath);
          const key = `${fileId}→${pkgName}`;
          if (!edgeSet.has(key)) {
            edgeSet.add(key);
            sourceEdges.push({ source: fileId, target: pkgName, edgeType: 'pkg-use' });
          }
        }
      };

      traverse(ast, {
        ImportDeclaration({ node }) { recordImport(node.source.value); },
        CallExpression({ node }) {
          if (node.callee.name === 'require' && node.arguments[0]?.type === 'StringLiteral') {
            recordImport(node.arguments[0].value);
          }
        },
      });
    } catch (err) {
      console.warn(`Failed to parse ${fileId}:`, err.message);
    }
  });

  return { fileNodes, sourceEdges };
}

// ── Build full transitive package dependency graph ────────────────────────────
function buildFullTransitivGraph(pkgMeta, directDeps, devDeps) {
  const pkgNodes = new Map();
  const pkgEdges = [];
  const pkgEdgeSet = new Set();

  // Only include packages that actually exist in lock file
  const addPkgNode = (name) => {
    if (pkgNodes.has(name)) return;
    const meta = pkgMeta.get(name);
    if (!meta) return;

    const isDirect = directDeps.has(name);
    const isDev = devDeps.has(name) || meta.isDev;

    pkgNodes.set(name, {
      id: name,
      type: 'package',
      name,
      version: meta.version,
      license: meta.license,
      isDirect,
      isDev,
      isOptional: meta.isOptional,
      isPeer: meta.isPeer,
      funding: meta.funding,
      resolved: meta.resolved,
      dependencyCount: meta.dependencies.length,
    });
  };

  // BFS to walk transitive deps
  const queue = [...directDeps, ...devDeps];
  const visited = new Set();

  while (queue.length > 0) {
    const pkgName = queue.shift();
    if (visited.has(pkgName)) continue;
    visited.add(pkgName);

    addPkgNode(pkgName);
    const meta = pkgMeta.get(pkgName);
    if (!meta) continue;

    for (const dep of meta.dependencies) {
      const edgeKey = `${pkgName}→${dep}`;
      if (!pkgEdgeSet.has(edgeKey)) {
        pkgEdgeSet.add(edgeKey);
        pkgEdges.push({ source: pkgName, target: dep, edgeType: 'pkg-dep' });
      }
      if (!visited.has(dep)) queue.push(dep);
      addPkgNode(dep);
    }

    for (const dep of meta.optionalDependencies) {
      const edgeKey = `${pkgName}→${dep}:opt`;
      if (!pkgEdgeSet.has(edgeKey)) {
        // We still store without :opt for deduplication of display
        const displayKey = `${pkgName}→${dep}`;
        if (!pkgEdgeSet.has(displayKey)) {
          pkgEdgeSet.add(displayKey);
          pkgEdges.push({ source: pkgName, target: dep, edgeType: 'pkg-dep-optional' });
        }
      }
      if (!visited.has(dep)) queue.push(dep);
      addPkgNode(dep);
    }
  }

  return { pkgNodes, pkgEdges };
}

// ── Circular dependency detection ─────────────────────────────────────────────
function detectCircular(allEdges, allNodeIds) {
  const adjacency = new Map();
  allEdges.forEach(({ source, target }) => {
    if (!adjacency.has(source)) adjacency.set(source, []);
    adjacency.get(source).push(target);
  });

  const circularNodes = new Set();
  const visited = new Set();
  const recStack = new Set();

  function dfs(node) {
    if (!visited.has(node)) {
      visited.add(node);
      recStack.add(node);
      for (const neighbor of (adjacency.get(node) || [])) {
        if (!visited.has(neighbor) && dfs(neighbor)) {
          circularNodes.add(node);
          circularNodes.add(neighbor);
        } else if (recStack.has(neighbor)) {
          circularNodes.add(node);
          circularNodes.add(neighbor);
        }
      }
    }
    recStack.delete(node);
    return false;
  }

  for (const id of allNodeIds) {
    if (!visited.has(id)) dfs(id);
  }

  return circularNodes;
}

// ── Usage map: which source files use each package ───────────────────────────
function buildUsageMap(sourceEdges) {
  const usage = new Map(); // pkgName → Set<fileId>
  for (const edge of sourceEdges) {
    if (edge.edgeType === 'pkg-use') {
      if (!usage.has(edge.target)) usage.set(edge.target, new Set());
      usage.get(edge.target).add(edge.source);
    }
  }
  return usage;
}

// ── Compute transitive depth from direct deps ─────────────────────────────────
function computeDepths(directDeps, pkgMeta) {
  const depths = new Map();
  const queue = [];

  for (const dep of directDeps) {
    depths.set(dep, 1);
    queue.push(dep);
  }

  const visited = new Set();
  while (queue.length > 0) {
    const pkgName = queue.shift();
    if (visited.has(pkgName)) continue;
    visited.add(pkgName);
    const currentDepth = depths.get(pkgName) || 1;
    const meta = pkgMeta.get(pkgName);
    if (!meta) continue;
    for (const dep of [...meta.dependencies, ...meta.optionalDependencies]) {
      const existingDepth = depths.get(dep);
      const newDepth = currentDepth + 1;
      if (existingDepth === undefined || newDepth < existingDepth) {
        depths.set(dep, newDepth);
        queue.push(dep);
      }
    }
  }

  return depths;
}

// ── MAIN ──────────────────────────────────────────────────────────────────────
export function analyzeProject(srcDir, projRoot, lockFile, pkgFile) {
  const pkgMeta = parseLockFile(lockFile);
  const { direct: directDeps, dev: devDeps } = parsePackageJson(pkgFile);
  const { fileNodes, sourceEdges } = analyzeSourceFiles(srcDir, projRoot);

  // Collect all packages actually imported in source code
  const sourceImportedPkgs = new Set();
  for (const edge of sourceEdges) {
    if (edge.edgeType === 'pkg-use') sourceImportedPkgs.add(edge.target);
  }

  let pkgNodes = new Map();
  let pkgEdges = [];
  let allPkgMeta = new Map();
  let depths = new Map();

  if (pkgMeta) {
    allPkgMeta = pkgMeta;

    // Build full transitive package graph starting from all direct deps
    const allDirect = new Set([...directDeps, ...devDeps]);
    const result = buildFullTransitivGraph(pkgMeta, allDirect, new Set());
    pkgNodes = result.pkgNodes;
    pkgEdges = result.pkgEdges;

    // Compute transitive depths
    depths = computeDepths(allDirect, pkgMeta);

    // Annotate pkg nodes with depth and usage
    const usageMap = buildUsageMap(sourceEdges);
    for (const [name, node] of pkgNodes) {
      node.depth = depths.get(name) ?? 99;
      node.usedBy = [...(usageMap.get(name) || [])];
      node.isUsedInSource = sourceImportedPkgs.has(name);
    }

    // Add any packages used in source but not yet in pkgNodes (fallback)
    for (const pkgName of sourceImportedPkgs) {
      if (!pkgNodes.has(pkgName)) {
        const meta = pkgMeta.get(pkgName);
        pkgNodes.set(pkgName, {
          id: pkgName,
          type: 'package',
          name: pkgName,
          version: meta?.version || 'unknown',
          license: meta?.license || null,
          isDirect: directDeps.has(pkgName),
          isDev: devDeps.has(pkgName) || meta?.isDev || false,
          isOptional: meta?.isOptional || false,
          depth: depths.get(pkgName) ?? 1,
          usedBy: [...(usageMap.get(pkgName) || [])],
          isUsedInSource: true,
        });
      }
    }
  } else {
    // Fallback: just create nodes for source-imported packages
    const usageMap = buildUsageMap(sourceEdges);
    for (const pkgName of sourceImportedPkgs) {
      pkgNodes.set(pkgName, {
        id: pkgName,
        type: 'package',
        name: pkgName,
        version: 'unknown',
        isDirect: directDeps.has(pkgName),
        isDev: devDeps.has(pkgName),
        depth: 1,
        usedBy: [...(usageMap.get(pkgName) || [])],
        isUsedInSource: true,
      });
    }
  }

  // Combine all nodes and edges
  const allNodes = [...fileNodes.values(), ...pkgNodes.values()];
  const allEdges = [...sourceEdges, ...pkgEdges];

  // Detect circular deps
  const allIds = new Set(allNodes.map(n => n.id));
  const validEdges = allEdges.filter(e => allIds.has(e.source) && allIds.has(e.target));
  const circularNodes = detectCircular(validEdges, allIds);

  // Mark circular
  for (const node of allNodes) {
    if (circularNodes.has(node.id)) node.circular = true;
  }

  // Filter valid edges
  const filteredEdges = validEdges;

  // Compute stats
  const fileNodeArr = allNodes.filter(n => n.type === 'file');
  const pkgNodeArr = allNodes.filter(n => n.type === 'package');
  const directPkgCount = pkgNodeArr.filter(n => n.isDirect).length;
  const transitivePkgCount = pkgNodeArr.filter(n => !n.isDirect).length;

  return {
    nodes: allNodes,
    edges: filteredEdges,
    meta: {
      totalFiles: fileNodeArr.length,
      totalPackages: pkgNodeArr.length,
      totalDirectPackages: directPkgCount,
      totalTransitivePackages: transitivePkgCount,
      totalEdges: filteredEdges.length,
      circularDeps: circularNodes.size,
      analyzedDir: srcDir,
      projectRoot: projRoot,
      lockFileFound: !!pkgMeta,
      generatedAt: new Date().toISOString(),
    },
  };
}

const graphData = analyzeProject(analyzeDir, projectRoot, lockFilePath, packageJsonPath);
const outputPath = path.join(process.cwd(), 'public', 'graph.json');

fs.writeFileSync(outputPath, JSON.stringify(graphData, null, 2));

const { meta } = graphData;
console.log(`\n✅ Analysis complete:`);
console.log(`   📁 Files:              ${meta.totalFiles}`);
console.log(`   📦 Total packages:     ${meta.totalPackages}`);
console.log(`   🔗 Direct deps:        ${meta.totalDirectPackages}`);
console.log(`   🔀 Transitive deps:    ${meta.totalTransitivePackages}`);
console.log(`   ↔️  Edges:              ${meta.totalEdges}`);
if (meta.circularDeps > 0) {
  console.warn(`   ⚠️  Circular nodes:     ${meta.circularDeps}`);
}
console.log(`   🔒 Lock file parsed:   ${meta.lockFileFound}`);
console.log(`\n💾 Saved to public/graph.json`);
