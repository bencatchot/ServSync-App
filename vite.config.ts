import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const jobPreview = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/core-web-pilot-1213';
const sandbox = process.env.VITE_SUPABASE_URL === 'https://zpzdkoaubyjtsomccxya.supabase.co';

export default defineConfig({
  plugins: [react()],
  // A branch Preview only; runtime additionally requires the exact Sandbox URL.
  define: {
    'import.meta.env.VITE_JOB_WORKSPACE_PREVIEW': JSON.stringify(jobPreview && sandbox),
    ...(jobPreview && !sandbox ? {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    } : {}),
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
