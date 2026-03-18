# Dependency Graph Visualizer

A sophisticated, modern React tool to extract and visualize file and package dependencies across your JavaScript/TypeScript project.

![Dependency Graph Example](./src/assets/hero.png) *A placeholder for a preview image*

## Features

- **AST Parsing**: Leverages `@babel/parser` to accurately trace imports and requires inside `js`, `jsx`, `ts`, and `tsx` files.
- **Interactive Visuals**: Powered by `@xyflow/react` and auto-layouted beautifully using `dagre`.
- **Deep Inspector**: Interactive sidebar for examining "used by" and "depends on" edges.
- **Fluid UI**: Dark-mode themed with TailwindCSS 4 and stunning micro-interactions.

## Getting Started

### 1. Install Dependencies

You'll need Node.js installed on your system.
```bash
npm install
```

### 2. Generate Dependency Graph Data

The graph relies on a JSON file containing nodes and edges. It generates it by scanning the `src` directory (you can modify the source directory inside `analyze.js`).

Run the analyzer script:
```bash
node analyze.js
```
*This will output public/graph.json containing the extracted AST dependency tree.*

### 3. Run the Tool

Start the Vite development server:
```bash
npm run dev
```

Then, open your browser to `http://localhost:5173` to explore your project's architecture!

## How it works

1. **`analyze.js`**: Scans the project root, parses source files into Abstract Syntax Trees (ASTs), extracts node `import` and `require` declarations, resolves local imports directly to valid files, and constructs a directed graph of files vs. third-party `dependencies`.
2. **`React Flow + Dagre`**: The UI reads `graph.json`, maps it to X-Y coordinates dynamically, and renders modern node components.

## Customization

- To analyze a different folder, update `const srcDir = path.join(projectRoot, 'src');` in `analyze.js` to point to a different target.
- Tailwind configs are baked globally into `src/index.css`.
