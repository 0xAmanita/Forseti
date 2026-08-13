import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../services/api';

export interface CustomerItem {
  customerId: string;
  customerName: string;
  tin?: string;
  registeredAddress?: string;
  businessStyle?: string;
  email?: string;
  phone?: string;
  contactPerson?: string;
  version: number;
}

interface CustomerAutocompleteProps {
  value?: string;
  onSelectCustomer: (customer: CustomerItem) => void;
  placeholder?: string;
  disabled?: boolean;
  label?: string;
}

export default function CustomerAutocomplete({
  value = '',
  onSelectCustomer,
  placeholder = 'Search customer by name...',
  disabled = false,
  label = 'Select Customer',
}: CustomerAutocompleteProps) {
  const [query, setQuery] = useState<string>(value);
  const [results, setResults] = useState<CustomerItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Sync external value
  useEffect(() => {
    setQuery(value);
  }, [value]);

  // Click outside listener to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch customers matching query
  const searchCustomers = useCallback(async (searchTerm: string) => {
    setLoading(true);
    try {
      const res = await api.listCustomers({ search: searchTerm.trim(), limit: 10 });
      if (res.success && res.data?.items) {
        setResults(res.data.items);
      } else {
        setResults([]);
      }
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounced search on input change
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      searchCustomers(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, isOpen, searchCustomers]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setIsOpen(true);
  };

  const handleSelect = (customer: CustomerItem) => {
    setQuery(customer.customerName);
    onSelectCustomer(customer);
    setIsOpen(false);
  };

  return (
    <div ref={dropdownRef} className="relative w-full">
      {label && <label className={labelStyle}>{label}</label>}
      <div className="relative">
        <input
          type="text"
          value={query}
          onChange={handleInputChange}
          onFocus={() => {
            setIsOpen(true);
            searchCustomers(query);
          }}
          placeholder={placeholder}
          disabled={disabled}
          className={inputStyle}
        />
        {loading && (
          <span className={spinnerStyle}>Searching...</span>
        )}
      </div>

      {isOpen && (
        <div className={dropdownListStyle}>
          {loading && results.length === 0 ? (
            <div className={noResultsStyle}>Loading matching customers...</div>
          ) : results.length === 0 ? (
            <div className={noResultsStyle}>No customers found</div>
          ) : (
            results.map((customer) => {
              const isMissingTin = !customer.tin || customer.tin.trim() === '';
              return (
                <div
                  key={customer.customerId}
                  onClick={() => handleSelect(customer)}
                  className={itemStyle}
                  onMouseEnter={(e) => (e.currentTarget.style.background = '#334155')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = '#1e293b')}
                >
                  <div className="flex justify-between items-center">
                    <strong className="text-slate-50 text-[13px]">{customer.customerName}</strong>
                    {isMissingTin ? (
                      <span className={missingTinBadgeStyle}>Missing TIN</span>
                    ) : (
                      <span className={tinBadgeStyle}>TIN: {customer.tin}</span>
                    )}
                  </div>
                  {customer.registeredAddress && (
                    <div className="text-[11px] text-slate-400 mt-0.5 text-ellipsis overflow-hidden whitespace-nowrap">
                      {customer.registeredAddress}
                    </div>
                  )}
                  {customer.businessStyle && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Style: {customer.businessStyle}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

// Styling definitions
const labelStyle = 'block text-xs font-semibold text-slate-400 mb-1';

const inputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-50 px-3 py-2 rounded-md text-[13px] outline-none box-border';

const spinnerStyle = 'absolute right-2.5 top-[9px] text-[11px] text-sky-400 pointer-events-none';

const dropdownListStyle = 'absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-md max-h-[240px] overflow-y-auto z-[99] shadow-[0_10px_15px_-3px_rgba(0,0,0,0.5)]';

const itemStyle = 'px-3 py-2.5 cursor-pointer border-b border-slate-700 transition-colors duration-150';

const noResultsStyle = 'p-3 text-slate-400 text-[13px] text-center';

const missingTinBadgeStyle = 'bg-[#78350f] text-[#fde047] border border-amber-600 px-1.5 py-0.5 rounded text-[10px] font-bold tracking-[0.04em]';

const tinBadgeStyle = 'bg-slate-950 text-sky-400 border border-[#35aeae] px-1.5 py-0.5 rounded text-[10px] font-semibold';
