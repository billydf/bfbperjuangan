import { useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured } from '../lib/supabase';
import { fetchPaginatedRfqsFromDb, PaginatedRfqsQueryParams } from '../lib/supabaseData';
import { RFQ } from '../types/rfq';
import { UnifiedStatusFilter } from '../utils/formatters';

export interface UsePaginatedRfqsOptions {
  clientRows: RFQ[];
  defaultPageSize?: number;
  resetDeps?: unknown[];
  enableServerPagination?: boolean;
  serverFilters?: {
    searchQuery?: string;
    statusFilter?: UnifiedStatusFilter;
    salesId?: string;
    salesSector?: string;
    salesSectors?: string[];
    categories?: string[];
    dateFrom?: string;
    dateTo?: string;
    statusesIn?: string[];
  };
  dataVersion?: number;
}

export function usePaginatedRfqs({
  clientRows,
  defaultPageSize = 20,
  resetDeps = [],
  enableServerPagination = false,
  serverFilters,
  dataVersion = 0,
}: UsePaginatedRfqsOptions) {
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [serverRows, setServerRows] = useState<RFQ[] | null>(null);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Auto-reset to page 1 when filters, search, or active tab change
  const resetKey = JSON.stringify(resetDeps);
  useEffect(() => {
    setCurrentPage(1);
  }, [resetKey]);

  const shouldUseServer = Boolean(enableServerPagination && isSupabaseConfigured && serverFilters);

  const serverParamsKey = JSON.stringify({
    currentPage,
    pageSize,
    dataVersion,
    ...serverFilters,
  });

  useEffect(() => {
    if (!shouldUseServer || !serverFilters) {
      setServerRows(null);
      setServerTotal(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const delayMs = serverFilters.searchQuery?.trim() ? 220 : 0;

    const timer = setTimeout(() => {
      setIsLoading(true);
      const queryParams: PaginatedRfqsQueryParams = {
        page: currentPage,
        pageSize,
        searchQuery: serverFilters.searchQuery,
        statusFilter: serverFilters.statusFilter,
        salesId: serverFilters.salesId,
        salesSector: serverFilters.salesSector,
        salesSectors: serverFilters.salesSectors,
        categories: serverFilters.categories,
        dateFrom: serverFilters.dateFrom,
        dateTo: serverFilters.dateTo,
        statusesIn: serverFilters.statusesIn,
      };

      void fetchPaginatedRfqsFromDb(queryParams).then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setServerRows(res.rows);
          setServerTotal(res.totalCount);
        } else {
          // Graceful fallback to client-side slice
          setServerRows(null);
          setServerTotal(null);
        }
        setIsLoading(false);
      });
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shouldUseServer, serverParamsKey]);

  const totalItems =
    shouldUseServer && serverTotal !== null ? serverTotal : clientRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedRows = useMemo(() => {
    if (shouldUseServer && serverRows !== null) {
      // Merge any freshest local state by id (e.g., optimistic edits or detail hydration)
      const localMap = new Map(clientRows.map((r) => [r.id, r]));
      return serverRows.map((row) => localMap.get(row.id) ?? row);
    }
    const start = (safePage - 1) * pageSize;
    return clientRows.slice(start, start + pageSize);
  }, [shouldUseServer, serverRows, clientRows, safePage, pageSize]);

  return {
    currentPage: safePage,
    pageSize,
    totalItems,
    totalPages,
    paginatedRows,
    isLoading,
    setCurrentPage,
    setPageSize,
  };
}

export function useClientPagination<T>(
  items: T[],
  resetDeps: unknown[] = [],
  defaultPageSize = 20,
) {
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);

  const resetKey = JSON.stringify(resetDeps);
  useEffect(() => {
    setCurrentPage(1);
  }, [resetKey]);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    currentPage: safePage,
    pageSize,
    totalItems,
    totalPages,
    paginatedItems,
    setCurrentPage,
    setPageSize,
  };
}

