import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ServiceDetailPage from '../app/services/[id]/page';
import { fetchServiceById } from '@/lib/contract';

const mockUseParams = jest.fn();
const mockUseSearchParams = jest.fn();

jest.mock('next/navigation', () => ({
  useParams: () => mockUseParams(),
  useSearchParams: () => mockUseSearchParams(),
}));
jest.mock('@/lib/contract', () => ({ fetchServiceById: jest.fn() }));

const fetchMock = fetchServiceById as jest.MockedFunction<typeof fetchServiceById>;
const service = {
  id: 42, name: 'Forecast API', description: 'Weather data for agents',
  endpoint: 'https://detail.example.com/forecast', price_usdc: '0.010',
  category: 'weather', provider: `G${'A'.repeat(55)}`, reputation: 7,
  active: true, registered_at: 123456,
};

describe('Service detail recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseParams.mockReturnValue({ id: '42' });
    mockUseSearchParams.mockReturnValue(new URLSearchParams(
      'returnTo=%2Fregistry%3Fcategory%3Dweather%26sort%3Dprice'
    ));
  });

  it('preserves the registry return context', async () => {
    fetchMock.mockResolvedValue(service);
    render(<ServiceDetailPage />);
    expect(await screen.findByText('Forecast API')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All services/ })).toHaveAttribute(
      'href', '/registry?category=weather&sort=price'
    );
    expect(screen.getByTestId('service-provenance')).toHaveTextContent('On-chain service ID #42');
  });

  it('retries metadata directly and explains that no payment is submitted', async () => {
    fetchMock.mockRejectedValueOnce(new Error('metadata unavailable')).mockResolvedValueOnce(service);
    render(<ServiceDetailPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('metadata unavailable');
    expect(screen.getByText(/metadata only. It will not submit a payment/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry service details' }));
    expect(await screen.findByText('Forecast API')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(2, 42);
  });

  it('rejects external return URLs', async () => {
    mockUseSearchParams.mockReturnValue(new URLSearchParams('returnTo=https%3A%2F%2Fevil.example'));
    fetchMock.mockResolvedValue(service);
    render(<ServiceDetailPage />);
    expect(await screen.findByText('Forecast API')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All services/ })).toHaveAttribute('href', '/registry');
  });
});
