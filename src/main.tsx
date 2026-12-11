import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mockOptions } from '@/api';
import { useUiSettings } from '@/stores/settings';
import { App } from './App';
import './styles/index.css';

// A seeded demo session skips first-run onboarding.
if (mockOptions.demo) useUiSettings.setState({ onboarded: true });

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 2, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
