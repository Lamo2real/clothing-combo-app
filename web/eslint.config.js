import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";
import ts from "typescript-eslint";

export default ts.config(
  { ignores: ["dist", "dist-*", "playwright-report", "test-results"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { files: ["**/*.{ts,tsx}"], plugins: { "react-hooks": hooks }, rules: { ...hooks.configs.recommended.rules }, languageOptions: { globals: { ...globals.browser, ...globals.worker } } },
  { files: ["scripts/**", "*.js"], languageOptions: { globals: globals.node } },
);
