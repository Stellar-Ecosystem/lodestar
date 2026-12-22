import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ServiceDetailPage from '../app/services/[id]/page';
import { generateMetadata } from '../app/services/[id]/layout';
import { fetchServiceById, submitReputation } from '@/lib/contract';
import type { ServiceEntry } from '@/lib/types';

const mockUseParams = jest.fn();

jest.mock('next/navigation', () => ({
  useParams: () => mockUseParams(),
}));

jest.mock('@/lib/contract', () => ({
  fetchServiceById: jest.fn(),
  submitReputation: jest.fn(),
}));

const fetchMock = fetchServiceById as jest.MockedFunction<typeof fetchServiceById>;
const voteMock = submitReputation as jest.MockedFunction<typeof submitReputation>;

function service(overrides: Partial<ServiceEntry> = {}): ServiceEntry {
  return {
    id: 42,
    name: 'Forecast API',
    description: 'Weather data for agents',
    endpoint: 'https://detail.example.com/forecast',
    price_usdc: '0.010',
    category: 'weather',
    provider: `G${'A'.repeat(55)}`,
    reputation: 7,
    active: true,
    registered_at: 123456,
    ...overrides,
  };
}

describe('Service detail provenance transitions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseParams.mockReturnValue({ id: '42' });
    Object.assign(navigator, {
      clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  it('shows detail-record fields when they differ from the cached listing', async () => {
    const cachedListing = service({
      name: 'Cached Forecast API',
      endpoint: 'https://cached.example.com/old-forecast',
      price_usdc: '0.001',
    });
    const detailRecord = service();
    fetchMock.mockResolvedValue(detailRecord);

    render(<ServiceDetailPage />);

    expect(await screen.findByText(detailRecord.name)).toBeInTheDocument();
    expect(screen.getByText('detail.example.com/forecast')).toBeInTheDocument();
    expect(screen.queryByText(cachedListing.name)).not.toBeInTheDocument();
    expect(screen.queryByText(/cached\.example\.com/)).not.toBeInTheDocument();
    expect(screen.getByTestId('service-provenance')).toHaveTextContent(
      'On-chain service ID #42'
    );
    expect(screen.getByTestId('service-provenance')).toHaveTextContent(
      'Fields shown from the registry record fetched for this detail page'
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(42);

    fireEvent.click(screen.getByRole('button', { name: 'Use Endpoint' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(detailRecord.endpoint);
    expect(navigator.clipboard.writeText).not.toHaveBeenCalledWith(cachedListing.endpoint);
  });

  it('does not let a late response for the previous detail URL overwrite the new service', async () => {
    let resolveFirst!: (value: ServiceEntry) => void;
    const firstResponse = new Promise<ServiceEntry>((resolve) => {
      resolveFirst = resolve;
    });
    fetchMock
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce(
        service({ id: 43, name: 'Search API', endpoint: 'https://search.example.com/query' })
      );

    const { rerender } = render(<ServiceDetailPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(42));

    mockUseParams.mockReturnValue({ id: '43' });
    rerender(<ServiceDetailPage />);

    expect(await screen.findByText('Search API')).toBeInTheDocument();
    expect(screen.getByTestId('service-provenance')).toHaveTextContent(
      'On-chain service ID #43'
    );

    await act(async () => {
      resolveFirst(service({ name: 'Late Forecast API' }));
      await firstResponse;
    });

    expect(screen.getByText('Search API')).toBeInTheDocument();
    expect(screen.queryByText('Late Forecast API')).not.toBeInTheDocument();
    expect(screen.getByText('search.example.com/query')).toBeInTheDocument();
  });

  it('prevents duplicate reputation actions while a vote is in flight', async () => {
    fetchMock.mockResolvedValue(service());
    let resolveVote!: (value: { success: boolean; newReputation: number }) => void;
    voteMock.mockReturnValue(
      new Promise((resolve) => {
        resolveVote = resolve;
      })
    );

    render(<ServiceDetailPage />);
    const upVote = await screen.findByRole('button', { name: '+' });
    const downVote = screen.getByRole('button', { name: '−' });

    fireEvent.click(upVote);
    fireEvent.click(upVote);
    fireEvent.click(downVote);

    expect(voteMock).toHaveBeenCalledTimes(1);
    expect(voteMock).toHaveBeenCalledWith(42, true);

    await act(async () => {
      resolveVote({ success: true, newReputation: 8 });
    });
    expect(await screen.findByText('+8')).toBeInTheDocument();
  });

  it('uses a generic title when detail metadata is unavailable', async () => {
    fetchMock.mockRejectedValue(new Error('metadata unavailable'));

    const metadata = await generateMetadata({
      params: { id: '42' },
      children: null,
    });

    expect(metadata.title).toBe('Service #42 | Lodestar');
    expect(metadata.description).not.toContain('Forecast API');
    expect(metadata.openGraph?.url).toContain('/services/42');
  });
});
