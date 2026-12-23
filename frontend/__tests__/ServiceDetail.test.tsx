import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ServiceDetailPage from '../app/services/[id]/page';
import { fetchServiceById, fetchServices, submitReputation } from '../lib/contract';
import type { ServiceEntry } from '../lib/types';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: '42' }),
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock('../lib/contract', () => ({
  fetchServiceById: jest.fn(), fetchServices: jest.fn(), submitReputation: jest.fn(),
}));

const service: ServiceEntry = {
  id: 42, name: 'Weather observations',
  description: 'The complete service description returned by the registry contract.',
  endpoint: 'https://current.example.test/very-long-weather-observations?region=lagos&version=2',
  price_usdc: '0.25', category: 'weather',
  provider: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDEFGHIJKLMNOPQRST',
  reputation: 7, active: true, registered_at: 123456,
};

beforeEach(() => {
  jest.clearAllMocks();
  (fetchServiceById as jest.Mock).mockResolvedValue(service);
  (fetchServices as jest.Mock).mockResolvedValue([{ ...service, endpoint: 'https://stale.example.test/v1' }]);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: jest.fn().mockResolvedValue(undefined) },
  });
});

it('identifies the record and source, displaying the complete detail endpoint instead of listing data', async () => {
  render(<ServiceDetailPage />);
  expect(await screen.findByRole('heading', { name: 'Service details' })).toBeInTheDocument();
  expect(fetchServiceById).toHaveBeenCalledWith(42);
  expect(fetchServices).not.toHaveBeenCalled();
  expect(screen.getByText('On-chain service ID').nextElementSibling).toHaveTextContent('42');
  expect(screen.getByText('Source of displayed fields').nextElementSibling).toHaveTextContent('Registry contract record');
  expect(screen.getByText(service.endpoint)).toBeInTheDocument();
  expect(screen.getByText(service.provider)).toBeInTheDocument();
  expect(screen.getByText(service.description)).toBeInTheDocument();
  expect(screen.queryByText('https://stale.example.test/v1')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Copy', exact: true }));
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(service.endpoint);
  fireEvent.click(screen.getByRole('button', { name: 'Use Endpoint' }));
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
});

it('keeps reputation controls tied to the displayed on-chain ID', async () => {
  (submitReputation as jest.Mock).mockResolvedValue({ newReputation: 8 });
  render(<ServiceDetailPage />);
  const button = await screen.findByRole('button', { name: 'Increase reputation' });
  fireEvent.click(button);
  await waitFor(() => expect(submitReputation).toHaveBeenCalledWith(42, true));
  expect(await screen.findByText('+8')).toBeInTheDocument();
});

it('does not present cached data or provenance after a detail request fails', async () => {
  (fetchServiceById as jest.Mock).mockRejectedValue(new Error('Service unavailable'));
  render(<ServiceDetailPage />);
  expect(await screen.findByText('Service unavailable')).toBeInTheDocument();
  expect(screen.queryByText('On-chain service ID')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Use Endpoint' })).not.toBeInTheDocument();
});
