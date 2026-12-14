import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ownerWorkTarget } from './config/ownerWorkTarget';

const jobPreview = process.env.VERCEL_ENV === 'preview' && (process.env.VERCEL_GIT_COMMIT_REF === 'codex/core-web-pilot-1213' || process.env.VERCEL_GIT_COMMIT_REF === 'codex/work-home-1214');
const target = ownerWorkTarget(process.env.VERCEL_ENV, process.env.VERCEL_GIT_COMMIT_REF, process.env.VITE_SUPABASE_URL);

export default defineConfig({
  plugins: [react()],
  // Keep the QA branch disconnected on a misconfigured Preview.
  define: {
    'import.meta.env.VITE_OWNER_WORK_BACKEND': JSON.stringify(target),
    ...(jobPreview && !target ? {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    } : {}),
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
