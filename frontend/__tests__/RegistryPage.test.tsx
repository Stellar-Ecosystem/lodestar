import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import RegistryPage from '../app/registry/page';

jest.mock('swr', () => ({
  __esModule: true,
  default: jest.fn(),
}), { virtual: true });

import useSWR from 'swr';
import { fetchServices } from '@/lib/contract';
import { PAGE_SIZE } from '@/lib/pagination';

jest.mock('@/lib/contract', () => ({
  fetchServices: jest.fn(),
}));

function makeServices(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Service ${i + 1}`,
    description: `Description ${i + 1}`,
    endpoint: `https://example.com/${i + 1}`,
    price_usdc: '0.001',
    category: 'weather',
    provider: `G${'A'.repeat(55)}`,
    reputation: 100,
    active: true,
    registered_at: 1000 + i,
  }));
}

describe('RegistryPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSWR as jest.Mock).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      mutate: jest.fn(),
    });
  });

  it('shows skeleton cards while loading', () => {
    (useSWR as jest.Mock).mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      mutate: jest.fn(),
    });

    render(<RegistryPage />);
    expect(screen.getAllByTestId('service-card-skeleton')).toHaveLength(4);
  });

  it('shows empty-registry message when no services', async () => {
    (useSWR as jest.Mock).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      mutate: jest.fn(),
    });

    render(<RegistryPage />);
    expect(await screen.findByText(/registry is empty/i)).toBeInTheDocument();
  });

  it('renders services from SWR data without pagination when within one page', async () => {
    const services = makeServices(PAGE_SIZE - 1);
    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      error: null,
      mutate: jest.fn(),
    });

    render(<RegistryPage />);
    await waitFor(() => {
      expect(screen.getAllByText(/^Service \d+$/).length).toBe(PAGE_SIZE - 1);
    });
    expect(screen.queryByRole('navigation', { name: /pagination/i })).not.toBeInTheDocument();
  });

  it('shows pagination when results exceed one page', async () => {
    const services = makeServices(PAGE_SIZE + 5);
    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      error: null,
      mutate: jest.fn(),
    });

    render(<RegistryPage />);
    expect(await screen.findByRole('navigation', { name: /pagination/i })).toBeInTheDocument();
  });

  it('shows the current filter, page, and stable service id before acting', async () => {
    const services = makeServices(PAGE_SIZE + 5);
    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      isValidating: false,
      error: null,
      mutate: jest.fn(),
    });

    render(<RegistryPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));

    expect(await screen.findByText('Filter: All categories')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('navigation', { name: 'Pagination, page 2 of 2' })).toBeInTheDocument();
    expect(screen.getByText('ID #13')).toBeInTheDocument();
    expect(screen.getByLabelText('Service ID 13')).toBeInTheDocument();
  });

  it('explains the page reset boundary when changing category from page two while loading', async () => {
    const services = makeServices(PAGE_SIZE + 5);
    const mutate = jest.fn();
    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      isValidating: false,
      error: null,
      mutate,
    });

    render(<RegistryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();

    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      isValidating: true,
      error: null,
      mutate,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Weather' }));

    const boundary = await screen.findByTestId('registry-filter-boundary');
    expect(boundary).toHaveTextContent('Filter changed from All categories to Weather.');
    expect(boundary).toHaveTextContent('Pagination reset from page 2 to page 1.');
    expect(boundary).toHaveTextContent(
      'Showing cached All categories results for page 1 until Weather services finish loading.'
    );
    expect(screen.getByText('Filter: Weather')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Showing cached All categories results')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Weather' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('clears the category boundary notice once the new filter finishes loading', async () => {
    const services = makeServices(PAGE_SIZE + 5);
    const mutate = jest.fn();
    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      isValidating: false,
      error: null,
      mutate,
    });

    const { rerender } = render(<RegistryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));

    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      isValidating: true,
      error: null,
      mutate,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Weather' }));
    expect(await screen.findByTestId('registry-filter-boundary')).toBeInTheDocument();

    (useSWR as jest.Mock).mockReturnValue({
      data: services,
      isLoading: false,
      isValidating: false,
      error: null,
      mutate,
    });
    rerender(<RegistryPage />);

    await waitFor(() => {
      expect(screen.queryByTestId('registry-filter-boundary')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Filter: Weather')).toBeInTheDocument();
    expect(screen.queryByText('Showing cached All categories results')).not.toBeInTheDocument();
  });
});
