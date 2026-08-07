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
    <div ref={dropdownRef} style={{ position: 'relative', width: '100%' }}>
      {label && <label style={labelStyle}>{label}</label>}
      <div style={{ position: 'relative' }}>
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
          style={inputStyle}
        />
        {loading && (
          <span style={spinnerStyle}>Searching...</span>
        )}
      </div>

      {isOpen && (
        <div style={dropdownListStyle}>
          {loading && results.length === 0 ? (
            <div style={noResultsStyle}>Loading matching customers...</div>
          ) : results.length === 0 ? (
            <div style={noResultsStyle}>No customers found</div>
          ) : (
            results.map((customer) => {
              const isMissingTin = !customer.tin || customer.tin.trim() === '';
              return (
                <div
                  key={customer.customerId}
                  onClick={() => handleSelect(customer)}
                  style={itemStyle}
                  onMouseEnter={(e) => (e.currentTarget.style.background = '#334155')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = '#1e293b')}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ color: '#f8fafc', fontSize: 13 }}>{customer.customerName}</strong>
                    {isMissingTin ? (
                      <span style={missingTinBadgeStyle}>Missing TIN</span>
                    ) : (
                      <span style={tinBadgeStyle}>TIN: {customer.tin}</span>
                    )}
                  </div>
                  {customer.registeredAddress && (
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                      {customer.registeredAddress}
                    </div>
                  )}
                  {customer.businessStyle && (
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 1 }}>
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
const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  color: '#94a3b8',
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  color: '#f8fafc',
  padding: '8px 12px',
  borderRadius: 6,
  fontSize: 13,
  outline: 'none',
  boxSizing: 'border-box',
};

const spinnerStyle: React.CSSProperties = {
  position: 'absolute',
  right: 10,
  top: 9,
  fontSize: 11,
  color: '#38bdf8',
  pointerEvents: 'none',
};

const dropdownListStyle: React.CSSProperties = {
  position: 'absolute',
  top: '100%',
  left: 0,
  right: 0,
  marginTop: 4,
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 6,
  maxHeight: 240,
  overflowY: 'auto',
  zIndex: 99,
  boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
};

const itemStyle: React.CSSProperties = {
  padding: '10px 12px',
  cursor: 'pointer',
  borderBottom: '1px solid #334155',
  transition: 'background 0.15s ease',
};

const noResultsStyle: React.CSSProperties = {
  padding: 12,
  color: '#94a3b8',
  fontSize: 13,
  textAlign: 'center',
};

const missingTinBadgeStyle: React.CSSProperties = {
  background: '#78350f',
  color: '#fde047',
  border: '1px solid #d97706',
  padding: '2px 6px',
  borderRadius: 4,
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.04em',
};

const tinBadgeStyle: React.CSSProperties = {
  background: '#0f172a',
  color: '#38bdf8',
  border: '1px solid #0284c7',
  padding: '2px 6px',
  borderRadius: 4,
  fontSize: 10,
  fontWeight: 600,
};
