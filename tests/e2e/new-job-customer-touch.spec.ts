import { expect, test } from '@playwright/test';

test.use({ browserName: 'webkit', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

test('New Job accepts one tap on a customer result while the search field has focus', async ({ page, browserName }) => {
  expect(browserName).toBe('webkit');
  await page.goto('/');
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const { default: React } = await load('/node_modules/.vite/deps/react.js');
    const { default: { createRoot } } = await load('/node_modules/.vite/deps/react-dom_client.js');
    const { JobDocumentFields } = await load('/src/features/drafts/JobDocumentFields.tsx');
    const { createBlankSharedDraftComposerDraft } = await load('/src/features/drafts/draftComposerMappings.ts');
    const customers = [
      { key: 'connected:a', subjectType: 'connected', customerId: 'a', label: 'Alex', statusLabel: 'Connected',
        properties: [{ id: 'main', label: 'Main Home' }] },
      { key: 'local:b', subjectType: 'local', customerId: 'b', label: 'Taylor', statusLabel: 'Local',
        properties: [{ id: 'one', label: 'Home' }, { id: 'two', label: 'Rental' }] },
    ];
    const mount = document.createElement('main');
    document.body.replaceChildren(mount);
    const root = createRoot(mount);
    const render = (draft: unknown) => root.render(React.createElement(JobDocumentFields, { draft, customers, starting: true, onChange: render }));
    render(createBlankSharedDraftComposerDraft());
  });

  const customer = page.getByTestId('durable-draft-customer');
  const property = page.getByTestId('durable-draft-property');
  const results = page.getByRole('listbox', { name: 'Customer search results' });
  await customer.tap();
  await page.keyboard.type('Main');
  await expect(customer).toBeFocused();
  const result = results.getByRole('option');
  await result.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0 });
  await result.dispatchEvent('pointercancel', { pointerType: 'touch', isPrimary: true });
  await expect(customer).toHaveValue('Main');
  await expect(result).toBeVisible();
  await result.tap();
  await expect(customer).toHaveValue('Alex');
  await expect(results).toHaveCount(0);
  await expect(property).toHaveValue('main');

  await customer.tap();
  await page.keyboard.type('Rent');
  await results.getByRole('option').tap();
  await expect(customer).toHaveValue('Taylor');
  await expect(property).toHaveValue('');
  await expect(property.locator('option')).toHaveCount(3);

  await customer.tap();
  await results.getByRole('option', { name: /Alex/ }).tap();
  await expect(customer).toHaveValue('Alex');
  await expect(property).toHaveValue('main');
});
