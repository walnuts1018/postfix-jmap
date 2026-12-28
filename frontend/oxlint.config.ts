import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "react", "jsx-a11y", "unicorn", "oxc", "import", "promise"],
  jsPlugins: [
    "oxlint-tailwindcss",
    "eslint-plugin-react-you-might-not-need-an-effect",
    "eslint-plugin-compat",
  ],
  options: {
    typeAware: true,
    typeCheck: true,
    reportUnusedDisableDirectives: "deny",
  },
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "warn",
  },
  settings: {
    react: {
      version: "19.3.0",
      linkComponents: [
        {
          name: "Link",
          attribute: "to",
        },
      ],
    },
    tailwindcss: {
      entryPoint: "src/app/styles/global.css",
    },
  },
  env: {
    builtin: true,
    browser: true,
  },
  ignorePatterns: [],
  overrides: [
    {
      files: [".storybook/**", "**/*.stories.*", "**/*.test.*", "vrt/**"],
      rules: {
        "typescript/no-unsafe-type-assertion": "error",
      },
    },
    {
      files: [".storybook/runtime.tsx"],
      rules: {
        // XMLHttpRequestのmonkey patchは実行時の動的なconstructor差し替えを行うため、静的なネスト判定の対象外にする。
        "react/no-unstable-nested-components": "off",
      },
    },
    {
      files: [
        "vite.config.ts",
        "src/entities/media/model/readyMediaState.ts",
        "src/pages/editor/model/editor.ts",
        "src/pages/editor/ui/EditorPage.tsx",
        "src/pages/editor/lib/engine/**",
        "src/pages/editor/ui/inspector/EditorCropPanel.tsx",
        "src/pages/vault-detail/ui/VaultDetailPage.tsx",
        "src/routes/api.telemetry.$.ts",
        "src/shared/lib/vault-crypto/index.ts",
      ],
      rules: {
        "typescript/no-unsafe-type-assertion": "error",
      },
    },
  ],
  rules: {
    // React 19の自動JSX変換を使用しているため、Reactの明示的なimportは不要。
    "react-in-jsx-scope": "off",
    "compat/compat": "error",
    "react/rules-of-hooks": "error",
    "react/hooks": "error",
    "react/immutability": "error",
    "react/refs": "error",
    "react/purity": "error",
    "react/set-state-in-render": "error",
    "react/error-boundaries": "error",
    "react/globals": "error",
    // React Compilerの内部診断は最適化可否を示すため、コードを歪めず警告として記録する。
    "react/invariant": "warn",
    "react/syntax": "error",
    "react/rule-suppression": "error",
    "react/set-state-in-effect": "warn",
    "react/no-deriving-state-in-effects": "warn",
    "react/exhaustive-effect-dependencies": "error",
    "react/static-components": "warn",
    "react/preserve-manual-memoization": "warn",
    "react/memo-dependencies": "warn",
    "react/use-memo": "warn",
    "react/void-use-memo": "warn",
    "react/incompatible-library": "warn",
    "react/unsupported-syntax": "warn",
    "react/capitalized-calls": "warn",
    // React Compilerが未実装のHIR構文を理由に、正常なtry/finallyを変更させない。
    "react/todo": "off",
    // GraphQLの予約フィールド`__typename`はアンダースコアを含むため対象外にする。
    "no-underscore-dangle": "off",
    // Notificationなど副作用を持つWeb APIのconstructor呼び出しを許容する。
    "no-new": "off",
    "unicorn/consistent-function-scoping": "warn",
    // readerの逐次処理やアップロードのbounded concurrencyでは順序制御に必要。
    "eslint/no-await-in-loop": "off",
    // Promise<void>の副作用callbackに値のreturnを要求しない。
    "promise/always-return": "off",
    "typescript/unbound-method": "warn",
    "react/button-has-type": "error",
    "react/no-unknown-property": "error",
    "react/jsx-no-target-blank": "error",
    "react/jsx-no-useless-fragment": "warn",
    "react/no-unstable-nested-components": [
      "error",
      {
        propNamePattern: "{render*,fallback}",
      },
    ],
    "typescript/no-floating-promises": [
      "error",
      {
        ignoreVoid: true,
      },
    ],
    "typescript/no-misused-promises": [
      "error",
      {
        checksVoidReturn: {
          arguments: false,
          attributes: false,
        },
      },
    ],
    "typescript/switch-exhaustiveness-check": "error",
    "typescript/consistent-return": "off",
    // IndexedDB/XHRの単一handlerはon*プロパティの方がライフサイクルを表現しやすい。
    "unicorn/prefer-add-event-listener": "off",
    "import/no-unassigned-import": [
      "error",
      {
        allow: ["**/*.css"],
      },
    ],
    "typescript/no-unnecessary-condition": "warn",
    "typescript/no-explicit-any": "warn",
    "typescript/no-unnecessary-type-assertion": "warn",
    "typescript/no-deprecated": "warn",
    "import/no-cycle": "warn",
    "import/no-duplicates": "error",
    "jsx-a11y/anchor-is-valid": [
      "error",
      {
        components: ["Link"],
        specialLink: ["to"],
        aspects: ["noHref", "invalidHref", "preferButton"],
      },
    ],
    "jsx-a11y/label-has-associated-control": [
      "error",
      {
        controlComponents: ["Input", "Checkbox", "Select"],
        depth: 3,
      },
    ],
    "jsx-a11y/anchor-ambiguous-text": "error",
    "jsx-a11y/click-events-have-key-events": "error",
    "jsx-a11y/control-has-associated-label": "error",
    "jsx-a11y/interactive-supports-focus": "error",
    "jsx-a11y/media-has-caption": "error",
    "jsx-a11y/mouse-events-have-key-events": "error",
    "jsx-a11y/no-autofocus": "error",
    "jsx-a11y/no-noninteractive-element-interactions": "error",
    "jsx-a11y/no-noninteractive-tabindex": "error",
    "jsx-a11y/prefer-tag-over-role": "error",
    "tailwindcss/no-unknown-classes": "error",
    "tailwindcss/no-duplicate-classes": "error",
    "tailwindcss/no-conflicting-classes": "error",
    "tailwindcss/no-deprecated-classes": "error",
    "tailwindcss/no-unnecessary-whitespace": "error",
    "tailwindcss/no-dark-without-light": "warn",
    "tailwindcss/no-contradicting-variants": "warn",
    "tailwindcss/prefer-scale-token": "warn",
    "tailwindcss/enforce-canonical": "warn",
    "tailwindcss/enforce-sort-order": "warn",
    "tailwindcss/enforce-shorthand": "warn",
    "tailwindcss/enforce-logical": "off",
    "tailwindcss/enforce-physical": "off",
    "tailwindcss/enforce-consistent-important-position": "warn",
    "tailwindcss/enforce-negative-arbitrary-values": "warn",
    "tailwindcss/enforce-consistent-variable-syntax": "warn",
    "tailwindcss/consistent-variant-order": "warn",
    "tailwindcss/max-class-count": "off",
    "tailwindcss/enforce-consistent-line-wrapping": "off",
    "tailwindcss/no-restricted-classes": [
      "error",
      {
        patterns: [
          {
            pattern:
              "^(text|bg|border(-[trblxy])?|ring|ring-offset|outline|divide(-[xy])?|shadow|fill|stroke|from|to|via|accent|caret|decoration)-(white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(-[0-9]+)?(/[0-9]+)?$",
          },
        ],
      },
    ],
    "tailwindcss/no-arbitrary-value": "off",
    "tailwindcss/no-hardcoded-colors": "error",
    "tailwindcss/no-unnecessary-arbitrary-value": "warn",
    "tailwindcss/prefer-theme-tokens": "off",
    // React state更新ではcopy-on-writeを優先し、mutationを促す警告を出さない。
    "oxc/no-map-spread": "off",
    "react-you-might-not-need-an-effect/no-derived-state": "warn",
    "react-you-might-not-need-an-effect/no-chain-state-updates": "warn",
    // Canvas/ResizeObserver/Workerなど外部システムとの同期Effectを誤検知するため対象外にする。
    "react-you-might-not-need-an-effect/no-event-handler": "off",
    "react-you-might-not-need-an-effect/no-adjust-state-on-prop-change": "warn",
    "react-you-might-not-need-an-effect/no-reset-all-state-on-prop-change": "warn",
    "react-you-might-not-need-an-effect/no-pass-live-state-to-parent": "warn",
    "react-you-might-not-need-an-effect/no-pass-data-to-parent": "warn",
    "react-you-might-not-need-an-effect/no-external-store-subscription": "warn",
    "react-you-might-not-need-an-effect/no-initialize-state": "warn",
  },
});
