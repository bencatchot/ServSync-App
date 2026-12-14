import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ownerWorkTarget, isWorkPreview, expensePreviewEnabled } from './config/ownerWorkTarget';

const { VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VITE_SUPABASE_URL } = process.env;
const jobPreview = isWorkPreview(VERCEL_ENV, VERCEL_GIT_COMMIT_REF);
const target = ownerWorkTarget(VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VITE_SUPABASE_URL);
const expenses = expensePreviewEnabled(VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VITE_SUPABASE_URL);

export default defineConfig({
  plugins: [react()],
  // Keep the QA branch disconnected on a misconfigured Preview.
  define: {
    'import.meta.env.VITE_OWNER_WORK_BACKEND': JSON.stringify(target),
    'import.meta.env.VITE_SERVSYNC_EXPENSE_SANDBOX_PREVIEW': JSON.stringify(String(expenses)),
    ...(jobPreview && !target ? {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    } : {}),
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
