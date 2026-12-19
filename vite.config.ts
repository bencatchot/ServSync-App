import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ownerWorkTarget, isWorkPreview, expenseDiscoveryTarget, isOwnerPlanPreview } from './config/ownerWorkTarget';

const { VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VITE_SUPABASE_URL } = process.env;
const jobPreview = isWorkPreview(VERCEL_ENV, VERCEL_GIT_COMMIT_REF);
const target = ownerWorkTarget(VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VITE_SUPABASE_URL);
const expenses = expenseDiscoveryTarget(VERCEL_ENV, VERCEL_GIT_COMMIT_REF, VITE_SUPABASE_URL);
const ownerPlanPreview = isOwnerPlanPreview(VERCEL_ENV, VERCEL_GIT_COMMIT_REF);
if (ownerPlanPreview) {
  if (!target || target !== expenses || !process.env.VITE_SUPABASE_ANON_KEY) {
    throw new Error('The owner job-plan Preview requires the verified Sandbox backend and a configured client key.');
  }
  console.info('Owner job-plan Preview: Sandbox backend guard passed.');
}

export default defineConfig({
  plugins: [react()],
  // Keep the QA branch disconnected on a misconfigured Preview.
  define: {
    'import.meta.env.VITE_OWNER_WORK_BACKEND': JSON.stringify(target),
    'import.meta.env.VITE_SERVSYNC_EXPENSE_TARGET': JSON.stringify(expenses),
    ...(ownerPlanPreview ? { 'import.meta.env.VITE_SERVSYNC_JOB_CLOSEOUT_PREVIEW': '"true"' } : {}),
    ...(jobPreview && !target ? {
      'import.meta.env.VITE_SUPABASE_URL': '""',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    } : {}),
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
