import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const jobPreview = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/job-workspace-preview';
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
    'import.meta.env.VITE_SERVSYNC_EXPENSE_SANDBOX_PREVIEW': JSON.stringify(
      jobPreview || (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/private-job-expenses-v1') ? 'true' : 'false',
    ),
  },
  // A standalone, fictional review entry. No route or dependency in the shipping app.
  build: process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/private-job-expenses-v1'
    ? { rollupOptions: { input: ['index.html', 'job-expenses-preview.html'] } }
    : undefined,
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
