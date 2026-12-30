import fsd from "@feature-sliced/steiger-plugin";
import { defineConfig } from "steiger";

export default defineConfig([
  ...fsd.configs.recommended,
  {
    rules: {
      "fsd/no-segmentless-slices": "off",
    },
  },
  {
    files: ["./src/shared/assets/**", "./src/shared/styles/**"],
    rules: {
      "fsd/public-api": "off",
      "fsd/segments-by-purpose": "off",
    },
  },
  {
    files: ["./src/app/providers/**"],
    rules: {
      "fsd/segments-by-purpose": "off",
    },
  },
]);
