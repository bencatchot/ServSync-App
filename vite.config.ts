import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ownerWorkTarget } from './config/ownerWorkTarget';

const expensePreview = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/expense-lifecycle-preview';
const jobPreview = expensePreview || process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'codex/core-web-pilot-1213';
const target = ownerWorkTarget(process.env.VERCEL_ENV, process.env.VERCEL_GIT_COMMIT_REF, process.env.VITE_SUPABASE_URL);

export default defineConfig({
  plugins: [react()],
  // Keep the QA branch disconnected on a misconfigured Preview.
  define: {
    'import.meta.env.VITE_OWNER_WORK_BACKEND': JSON.stringify(target),
    'import.meta.env.VITE_SERVSYNC_EXPENSE_SANDBOX_PREVIEW': JSON.stringify(expensePreview && target ? 'true' : 'false'),
    ...(jobPreview && !target ? {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    } : {}),
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
