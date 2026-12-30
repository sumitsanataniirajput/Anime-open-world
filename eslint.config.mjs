import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  // Keep the starter on the flat config export that actually runs under the pinned ESLint/Next toolchain.
  ...nextCoreWebVitals,
  // Vendored third-party assets under public/assets (Draco decoders, licensed glTF packs)
  // are prebuilt libraries, not app source, so they are excluded from linting.
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "node_modules/**", "public/assets/**"]),
]);
