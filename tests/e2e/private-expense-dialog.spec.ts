import { expect, test } from '@playwright/test';

// Isolated Vite module harness. No application account or network receipt.
test('closing a receipt leaves the expense panel usable, and closing the panel restores focus', async ({ page, baseURL }) => {
  test.skip(!baseURL || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(baseURL), 'Local Vite only');
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)') as (path: string) => Promise<Record<string, unknown>>;
    const react = (await load('/node_modules/.vite/deps/react.js')).default as typeof import('react');
    const dom = (await load('/node_modules/.vite/deps/react-dom_client.js')).default as typeof import('react-dom/client');
    const action = (await load('/src/features/expenses/DurableExpenseDrawer.tsx')).PricingExpenseAction as import('react').ComponentType<Record<string,unknown>>;
    const png = document.createElement('canvas').toDataURL().split(',')[1];
    const entry = {id:'example', created_at:'2026-12-13', purchase_date:'2026-12-13', amount_cents:1234,
      vendor:'Sample', category:'Materials', has_receipt:true};
    const client = { rpc: async (name:string) => {
      if (name === 'servsync_job_expense_view') return {data:{kind:'manage',entries:[entry],costs_cents:1234}};
      if (name === 'servsync_job_expense_receipt') return {data:{media_type:'image/png',base64:png}};
      throw Error('No writes in this test');
    }};
    const root = document.body.appendChild(document.createElement('div'));
    dom.createRoot(root).render(react.createElement(action, {client,scope:{kind:'draft',id:'sample'},recoveryKey:'fixture'}));
  });
  const add = page.getByRole('button',{name:'Add expense'});
  await add.click();
  const panel = page.getByRole('dialog',{name:'Private expenses'});
  await panel.getByLabel(/Amount/).fill('24.00');
  for (let i=0; i<2; i++) {
    await panel.getByRole('button',{name:'View receipt'}).click();
    await expect(page.getByAltText('Attached purchase receipt')).toBeVisible();
    await page.getByRole('button',{name:'Close receipt'}).click();
    await expect(panel.getByLabel(/Amount/)).toHaveValue('24.00');
  }
  await panel.getByRole('button',{name:'Close expenses'}).click();
  await expect(add).toBeFocused();
});
