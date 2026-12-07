import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import MoneyInput from './MoneyInput';
function Field({ initial = '' }) {
 const [value, setValue] = useState(initial);
 return <><label>Fee<MoneyInput value={value} onChange={setValue} required={false} /></label><output data-testid="saved-value">{value}</output></>;
}

test('shows separators and two decimals without adding commas to the saved amount', () => {
 render(<Field initial="35000" />);
 const input = screen.getByLabelText('Fee');
 expect(input).toHaveValue('35,000.00');
 fireEvent.focus(input);
 expect(input).toHaveValue('35000');
 fireEvent.change(input, { target: { value: '35200.5' } });
 fireEvent.blur(input);
 expect(input).toHaveValue('35,200.50');
 expect(screen.getByTestId('saved-value')).toHaveTextContent('35200.50');
});

test('accepts pasted formatted amounts and keeps an optional empty fee empty', () => {
 render(<Field />);
 const input = screen.getByLabelText('Fee');
 expect(input).not.toBeRequired();
 fireEvent.change(input, { target: { value: '1,000.25' } });
 expect(input).toHaveValue('1,000.25');
 expect(screen.getByTestId('saved-value')).toHaveTextContent('1000.25');
 fireEvent.change(input, { target: { value: '' } });
 fireEvent.blur(input);
 expect(input).toHaveValue('');
 expect(screen.getByTestId('saved-value')).toBeEmptyDOMElement();
});

test('keeps cent precision, normalizes leading zeros, and rejects invalid input', () => {
 render(<Field />);
 const input = screen.getByLabelText('Fee');
 fireEvent.focus(input);
 fireEvent.change(input, { target: { value: '.5' } });
 fireEvent.blur(input);
 expect(input).toHaveValue('0.50');
 fireEvent.change(input, { target: { value: '000123.45' } });
 expect(input).toHaveValue('123.45');
 for (const invalid of ['-1', '2.345', 'abc']) {
  fireEvent.change(input, { target: { value: invalid } });
  expect(input).toHaveValue('123.45');
 }
});
