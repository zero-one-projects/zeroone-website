import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PracticeWorkspaceBanner from './PracticeWorkspaceBanner';
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; localStorage.clear(); });
test('practice is clearly labeled and sample verification emails can be read without sending', async () => {
  localStorage.setItem('zerooneAdminToken', 'sample-token');
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/workspace') ? { mode: 'practice' } : { emails: [{ id: 1, message: { subject: 'Sample verification', body: { content: 'Your sample code: 123456' } } }] } }));
  render(<PracticeWorkspaceBanner />);
  expect(await screen.findByText('Practice workspace')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sample email inbox' }));
  expect(await screen.findByText('Sample verification')).toBeInTheDocument();
  expect(screen.getByText('Your sample code: 123456')).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/admin/practice/emails'), { headers: { Authorization: 'Bearer sample-token' } });
});
test('live workspaces have no practice banner', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ mode: 'live' }) }));
  const { container } = render(<PracticeWorkspaceBanner />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
