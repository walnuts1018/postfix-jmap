import { defineConfig } from "oxfmt";

export default defineConfig({
  ignorePatterns: [
    "src/paraglide/**",
    "src/**/__generated__/**",
    "src/routeTree.gen.ts",
    ".output/**",
  ],
  sortImports: {
    groups: [
      "type-import",
      ["value-builtin", "value-external"],
      "type-internal",
      "value-internal",
      ["type-parent", "type-sibling", "type-index"],
      ["value-parent", "value-sibling", "value-index"],
      "style",
      "unknown",
    ],
    sortSideEffects: false,
  },
  sortTailwindcss: {
    stylesheet: "./src/app/styles/global.css",
    functions: ["cn", "clsx", "cva"],
  },
  sortPackageJson: {
    sortScripts: true,
  },
});
