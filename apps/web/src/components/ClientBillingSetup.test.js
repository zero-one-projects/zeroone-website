import { fireEvent, render, screen } from '@testing-library/react';
import ClientBillingSetup, { newBillingProfile } from './ClientBillingSetup';

jest.mock('./CustomSubscriptionSystem', () => () => null);
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
const client = { id: 'client-1', type: 'solutions' };

test('new setup collapses only after saving and the edit icon restores saved values', async () => {
  const saved = { ...newBillingProfile(), title: 'Saved project' };
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ billingProfile: saved, message: 'Billing setup saved.' }) }));
  const onSaved = jest.fn();
  render(<ClientBillingSetup client={client} token="admin" onSaved={onSaved} />);
  fireEvent.change(screen.getByLabelText('System / project title'), { target: { value: saved.title } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Billing Setup' }));
  const edit = await screen.findByRole('button', { name: 'Edit billing setup' });
  expect(screen.queryByLabelText('System / project title')).not.toBeInTheDocument();
  fireEvent.click(edit);
  expect(screen.getByLabelText('System / project title')).toHaveValue(saved.title);
  expect(onSaved).toHaveBeenCalledWith(saved);
});

test('saved profiles start collapsed and failed saves keep the editor and values visible', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ message: 'Unable to save.' }) }));
  render(<ClientBillingSetup client={{ ...client, billingProfile: newBillingProfile() }} token="admin" />);
  expect(screen.queryByLabelText('Billing currency')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit billing setup' }));
  fireEvent.change(screen.getByLabelText('System / project title'), { target: { value: 'Unsaved changes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Billing Setup' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to save.');
  expect(screen.getByLabelText('System / project title')).toHaveValue('Unsaved changes');
});
