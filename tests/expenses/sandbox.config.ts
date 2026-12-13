import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:['sandbox.spec.ts','workspace.sandbox.spec.ts'],workers:1,timeout:90000,use:{baseURL:process.env.EXPENSE_SANDBOX_APP_URL || 'http://127.0.0.1:4179'},projects:[
  {name:'desktop',use:{...devices['Desktop Chrome']}},
  {name:'phone',use:{...devices['iPhone 13'],viewport:{width:375,height:812}}},
]});
