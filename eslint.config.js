const js = require("@eslint/js");
const { FlatCompat } = require("@eslint/eslintrc");

const compat = new FlatCompat({
  baseDirectory: __dirname,
  resolvePluginsRelativeTo: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
});

module.exports = [
  {
    ignores: [
      "eslint.config.js",
      "node_modules/**",
      "dist/**",
      "dist-electron/**",
      "out/**",
      "artifacts/**",
      ".vite/**",
      "*.db",
      "*.db-shm",
      "*.db-wal",
      "release/**",
      ".env",
      ".env.*",
      ".DS_Store",
      "Thumbs.db",
      ".vscode/**",
      ".idea/**",
      "*.log",
      "npm-debug.log*",
      "__pycache__/**",
      "*.pyc",
      "*.pyo",
      "resources/scripts/__pycache__/**",
      "src/shared/release-notes-markdown.mjs",
      "src/shared/release-notes-markdown.d.mts",
      "src/shared/release-notes-markdown.corpus.mjs",
      "scripts/release-lib.mjs",
      "scripts/release-notes-markdown.mjs",
      "scripts/release-notes-markdown.d.mts",
      "scripts/release-notes-markdown.corpus.mjs",
      "scripts/check-changelog.mjs",
      "scripts/extract-release-notes.mjs",
      "scripts/check-version-consistency.mjs",
      "scripts/release-prepare.mjs",
      "scripts/verify-release-draft.mjs",
      "scripts/list-open-drafts.mjs",
      "scripts/wait-for-run.mjs",
      "scripts/release-scripts.test.mjs",
      "scripts/release-notes-markdown.test.mjs",
      "fixtures/release-notes-md-v1/",
    ],
  },
  ...compat.config({
    env: {
      browser: true,
      commonjs: true,
      es6: true,
      node: true,
    },
    parser: "@typescript-eslint/parser",
    parserOptions: {
      ecmaFeatures: {
        jsx: true,
      },
      sourceType: "module",
      ecmaVersion: 2021,
    },
    plugins: ["@typescript-eslint", "react-hooks", "prettier"],
    extends: [
      "plugin:@typescript-eslint/recommended",
      "plugin:prettier/recommended",
    ],
    rules: {
      "@typescript-eslint/explicit-function-return-type": "off",
      "@typescript-eslint/no-empty-function": [
        "error",
        {
          allow: [
            "arrowFunctions",
            "asyncFunctions",
            "asyncMethods",
            "functions",
            "methods",
          ],
        },
      ],
      "@typescript-eslint/no-empty-object-type": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "prettier/prettier": "warn",
    },
  }),
];
