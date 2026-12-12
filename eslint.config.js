import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

function load(id) {
  const roots = ["frontend/package.json", "server/package.json"];
  for (const pkg of roots) {
    try {
      return createRequire(path.join(root, pkg))(id);
    } catch {
      // Try the other package's install if this one is missing.
    }
  }
  throw new Error(`Cannot resolve ${id}. Install frontend or server dependencies first.`);
}

const js = load("@eslint/js");
const globals = load("globals");
const prettier = load("eslint-config-prettier");
const react = load("eslint-plugin-react");

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.vite/**",
      "frontend/vendor/**",
      "server/local-data/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["frontend/**/*.{js,jsx}"],
    plugins: { react },
    settings: { react: { version: "19" } },
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.builtin, ...globals.browser, ...globals.node },
    },
    rules: {
      "react/jsx-uses-vars": "error",
    },
  },
  {
    files: ["server/**/*.js", "shared/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.builtin, ...globals.node },
    },
  },
  {
    rules: {
      "no-unused-vars": ["error", {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
      }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  prettier,
];
