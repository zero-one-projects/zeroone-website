import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ManualProjectBillForm from './ManualProjectBillForm';

test('upgrade billing filters active projects by client and system type and saves to the selected project', async () => {
  const types = [
    { id: 'upgrade_project', model: 'project', label: 'Custom Development - Upgrade Existing', requiresProject: true },
    { id: 'upgrade_solutions', model: 'solutions', label: 'Subscription-Based Solutions - Upgrade Existing', requiresProject: true },
    { id: 'upgrade_subscription', model: 'subscription', label: 'Custom Subscription Systems - Upgrade Existing', requiresProject: true },
    { id: 'upgrade_hybrid', model: 'hybrid', label: 'Hybrid Solutions - Upgrade Existing', requiresProject: true },
    { id: 'manual', model: 'project', label: 'Manual Billing', requiresProject: false }
  ];
  const clients = [{ id: 'first', clientName: 'First client' }, { id: 'second', clientName: 'Second client' }];
  const listed = [
    { id: 'custom', model: 'project', currency: 'PHP', title: 'Custom site' },
    { id: 'portal', model: 'project', currency: 'USD', title: 'Custom portal' },
    { id: 'retail', model: 'solutions', currency: 'PHP', title: 'Retail system' },
    { id: 'subscription', model: 'subscription', currency: 'PHP', title: 'Subscription site' },
    { id: 'hybrid', model: 'hybrid', currency: 'USD', title: 'Hybrid portal' }
  ];
  const request = jest.fn(async path => ({
    json: async () => path.startsWith('/manual/projects?')
      ? { projects: path.endsWith('clientId=first') ? listed : [] }
      : { projectId: 'hybrid' }
  }));
  const onGenerated = jest.fn();
  const original = Object.getOwnPropertyDescriptor(window, 'crypto');
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => 'request-id' } });
  try {
    render(<ManualProjectBillForm request={request} options={{ types, clients }} onGenerated={onGenerated} />);
    fireEvent.change(screen.getByLabelText('Client / Company'), { target: { value: 'first' } });
    const type = screen.getByLabelText('Billing type');
    fireEvent.change(type, { target: { value: 'upgrade_project' } });
    await screen.findByRole('option', { name: 'Custom portal' });
    const selector = within(screen.getByLabelText('Existing project'));
    expect(selector.getAllByRole('option').map(option => option.textContent)).toEqual([
      'Select an active project', 'Custom site', 'Custom portal'
    ]);
    fireEvent.change(screen.getByLabelText('Existing project'), { target: { value: 'portal' } });
    fireEvent.change(type, { target: { value: 'upgrade_subscription' } });
    expect(screen.getByLabelText('Existing project')).toHaveValue('');
    expect(selector.getByRole('option', { name: 'Subscription site' })).toBeInTheDocument();
    fireEvent.change(type, { target: { value: 'upgrade_solutions' } });
    expect(selector.getByRole('option', { name: 'Retail system' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Client / Company'), { target: { value: 'second' } });
    await screen.findByText('This client has no active projects for this billing type.');
    expect(selector.getAllByRole('option')).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Client / Company'), { target: { value: 'first' } });
    fireEvent.change(type, { target: { value: 'upgrade_hybrid' } });
    await screen.findByRole('option', { name: 'Hybrid portal' });
    fireEvent.change(screen.getByLabelText('Existing project'), { target: { value: 'hybrid' } });
    fireEvent.change(screen.getByLabelText('Upgrade title'), { target: { value: 'New reports' } });
    fireEvent.click(screen.getByRole('button', { name: /Next: Scope/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Pricing/ }));
    expect(screen.getByLabelText('Currency')).toBeDisabled();
    expect(screen.getByLabelText('Currency')).toHaveValue('USD');
    fireEvent.change(screen.getByLabelText('Amount due'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: /Next: Review/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Upgrade Bill' }));
    expect(request).toHaveBeenLastCalledWith('/manual', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(request.mock.calls.at(-1)[1].body)).toMatchObject({
      clientId: 'first', projectId: 'hybrid', billingType: 'upgrade_hybrid', currency: 'USD', amount: '500'
    });
    await waitFor(() => expect(onGenerated).toHaveBeenCalledWith({ projectId: 'hybrid' }));
  } finally {
    if (original) Object.defineProperty(window, 'crypto', original);
    else delete window.crypto;
  }
});

test('optional feature prices total in cents and preserve the original flat amount', () => {
  const options = { clients: [{ id: 'c', clientName: 'Client' }], types: [{ id: 'manual', label: 'Manual Billing' }] };
  render(<ManualProjectBillForm options={options} clientId="c" />);
  const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = name => fireEvent.click(screen.getByRole('button', { name }));
  change('Billing type', 'manual');
  change('Project title', 'Portal');
  click(/Next: Scope/);
  for (const title of ['Reports', 'Export', 'Training']) {
    click(/Add feature/);
    fireEvent.change(screen.getAllByLabelText('Sub feature').at(-1), { target: { value: title } });
  }
  click(/Next: Pricing/);
  change('Amount due', '90');
  const toggle = screen.getByLabelText('Price by feature');
  fireEvent.click(toggle);
  click(/Next: Review/);
  expect(screen.getByRole('alert')).toHaveTextContent(/feature prices/);
  change(/Admin Dashboard.*Reports/, '10.10');
  change(/Admin Dashboard.*Export/, '5.20');
  expect(screen.getByLabelText('Amount due')).toHaveValue(15.3);
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Amount due')).toHaveValue(90);
  fireEvent.click(toggle);
  click(/Next: Review/);
  expect(screen.getByText(/₱15.30/)).toBeVisible();
  expect(screen.getByText(/₱10.10/)).toBeVisible();
});
