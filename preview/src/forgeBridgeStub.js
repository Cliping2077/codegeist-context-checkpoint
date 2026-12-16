// Safe browser-only stub for local preview workbench (`preview/demo-bundle.js`).
// Production Forge Custom UI bundles (`static/*/build/app.js`) always bundle the real `@forge/bridge`.
export async function invoke() {
  throw new Error('Local preview stub: pass mockBridge prop to component.');
}

export const view = {
  theme: {
    enable: async () => {},
  },
};

export const router = {
  open: async () => {},
};
