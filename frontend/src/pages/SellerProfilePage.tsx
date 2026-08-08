import { useState, useEffect, type FormEvent } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthHook';

export interface SellerProfile {
  profileId: string;
  registeredName: string;
  tin: string;
  rdoCode: string;
  registeredAddress: string;
  zipCode?: string;
  lineOfBusiness: string;
  taxType: 'VAT' | 'Non-VAT';
  taxpayerClassification: 'Micro' | 'Small' | 'Medium' | 'Large';
  version: number;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

interface ProfileFormState {
  registeredName: string;
  tin: string;
  rdoCode: string;
  registeredAddress: string;
  zipCode: string;
  lineOfBusiness: string;
  taxType: 'VAT' | 'Non-VAT';
  taxpayerClassification: 'Micro' | 'Small' | 'Medium' | 'Large';
}

interface FieldErrors {
  registeredName?: string;
  tin?: string;
  rdoCode?: string;
  registeredAddress?: string;
  zipCode?: string;
  lineOfBusiness?: string;
  taxType?: string;
  taxpayerClassification?: string;
}

const STORAGE_KEY = 'sellerProfileId';

const initialFormState: ProfileFormState = {
  registeredName: '',
  tin: '',
  rdoCode: '',
  registeredAddress: '',
  zipCode: '',
  lineOfBusiness: '',
  taxType: 'VAT',
  taxpayerClassification: 'Small',
};

export default function SellerProfilePage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<SellerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [versionConflict, setVersionConflict] = useState(false);
  const [form, setForm] = useState<ProfileFormState>(initialFormState);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Fetch profile from backend or read cached profileId
  const loadProfile = async (profileId?: string) => {
    setLoading(true);
    setError('');
    setVersionConflict(false);
    try {
      let res = profileId ? await api.getProfile(profileId) : await api.getActiveProfile();
      if ((!res.success || res.code === 'NOT_FOUND') && profileId) {
        res = await api.getActiveProfile();
      }

      if (res.success && res.data) {
        const p = res.data as SellerProfile;
        setProfile(p);
        localStorage.setItem(STORAGE_KEY, p.profileId);
        setForm({
          registeredName: p.registeredName,
          tin: p.tin,
          rdoCode: p.rdoCode,
          registeredAddress: p.registeredAddress,
          zipCode: p.zipCode || '',
          lineOfBusiness: p.lineOfBusiness,
          taxType: p.taxType,
          taxpayerClassification: p.taxpayerClassification,
        });
      } else if (res.code === 'NOT_FOUND') {
        localStorage.removeItem(STORAGE_KEY);
        setProfile(null);
      } else {
        setError(res.error || 'Failed to load company profile.');
      }
    } catch {
      setError('Network error: Unable to load company profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const storedId = localStorage.getItem(STORAGE_KEY);
    loadProfile(storedId || undefined);
  }, []);

  // Form Validation Logic
  const validateForm = (isCreate: boolean): boolean => {
    const errors: FieldErrors = {};

    if (!form.registeredName.trim()) {
      errors.registeredName = 'Registered Name is required.';
    }

    if (isCreate) {
      const cleanTin = form.tin.replace(/[^0-9]/g, '');
      if (!form.tin.trim()) {
        errors.tin = 'TIN is required.';
      } else if (cleanTin.length < 9 || cleanTin.length > 14) {
        errors.tin = 'TIN must be 9 to 14 digits (e.g., 123-456-789-00000).';
      }
    }

    const cleanRdo = form.rdoCode.replace(/[^0-9]/g, '');
    if (!form.rdoCode.trim()) {
      errors.rdoCode = 'RDO Code is required.';
    } else if (cleanRdo.length !== 3) {
      errors.rdoCode = 'RDO Code must be exactly 3 digits (e.g., 039).';
    }

    if (!form.registeredAddress.trim()) {
      errors.registeredAddress = 'Registered Address is required.';
    }

    if (!form.lineOfBusiness.trim()) {
      errors.lineOfBusiness = 'Line of Business is required.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Create Mode Handler
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setVersionConflict(false);

    if (!validateForm(true)) return;

    setSaving(true);
    try {
      const payload = {
        registeredName: form.registeredName.trim(),
        tin: form.tin.trim(),
        rdoCode: form.rdoCode.trim(),
        registeredAddress: form.registeredAddress.trim(),
        zipCode: form.zipCode.trim() || undefined,
        lineOfBusiness: form.lineOfBusiness.trim(),
        taxType: form.taxType,
        taxpayerClassification: form.taxpayerClassification,
      };

      const res = await api.createProfile(payload);

      if (res.success && res.data) {
        const created = res.data as SellerProfile;
        localStorage.setItem(STORAGE_KEY, created.profileId);
        setProfile(created);
        setIsEditing(false);
        setSuccess('Company profile successfully setup.');
      } else {
        if (res.details && typeof res.details === 'object') {
          const apiErrors: FieldErrors = {};
          Object.entries(res.details).forEach(([key, val]) => {
            apiErrors[key as keyof FieldErrors] = String(val);
          });
          setFieldErrors(apiErrors);
        }
        setError(res.error || 'Failed to create company profile.');
      }
    } catch {
      setError('Network error: Unable to create company profile.');
    } finally {
      setSaving(false);
    }
  };

  // Edit Mode Handler
  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    setError('');
    setSuccess('');
    setVersionConflict(false);

    if (!validateForm(false)) return;

    setSaving(true);
    try {
      const payload = {
        registeredName: form.registeredName.trim(),
        rdoCode: form.rdoCode.trim(),
        registeredAddress: form.registeredAddress.trim(),
        zipCode: form.zipCode.trim() || undefined,
        lineOfBusiness: form.lineOfBusiness.trim(),
        taxType: form.taxType,
        taxpayerClassification: form.taxpayerClassification,
      };

      const res = await api.updateProfile(profile.profileId, payload, profile.version);

      if (res.success && res.data) {
        const updated = res.data as SellerProfile;
        setProfile(updated);
        setIsEditing(false);
        setSuccess('Company profile updated successfully.');
      } else if (res.code === 'CONFLICT' || res.code === '409' || res.error?.includes('modified by another request')) {
        setVersionConflict(true);
        setError('Version Conflict: This profile was modified by another session or user. Re-fetch to load the latest data.');
      } else {
        if (res.details && typeof res.details === 'object') {
          const apiErrors: FieldErrors = {};
          Object.entries(res.details).forEach(([key, val]) => {
            apiErrors[key as keyof FieldErrors] = String(val);
          });
          setFieldErrors(apiErrors);
        }
        setError(res.error || 'Failed to update company profile.');
      }
    } catch {
      setError('Network error: Unable to update company profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleRefetchLatest = () => {
    if (profile?.profileId) {
      loadProfile(profile.profileId);
    }
  };

  const handleFieldChange = (
    field: keyof ProfileFormState,
    value: string
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  // Render Setup/Edit Form
  const renderForm = (isEditMode: boolean) => (
    <div style={cardContainerStyle}>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ color: '#f8fafc', fontSize: 20, fontWeight: 700, margin: '0 0 6px 0' }}>
          {isEditMode ? 'Edit Company Profile' : 'Setup Company Profile'}
        </h2>
        <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>
          {isEditMode
            ? 'Update official registered details. Note: TIN remains locked per BIR regulations.'
            : 'Fill in your official BIR registration details to initialize your seller profile.'}
        </p>
      </div>

      <form onSubmit={isEditMode ? handleUpdate : handleCreate}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
          {/* Registered Name */}
          <div>
            <label style={labelStyle}>
              Registered Name <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Acme Philippines Corporation"
              value={form.registeredName}
              onChange={(e) => handleFieldChange('registeredName', e.target.value)}
              style={fieldErrors.registeredName ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.registeredName && <span style={errorTextStyle}>{fieldErrors.registeredName}</span>}
          </div>

          {/* TIN */}
          <div>
            <label style={labelStyle}>
              Tax Identification Number (TIN) <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. 123-456-789-00000"
              value={form.tin}
              disabled={isEditMode}
              onChange={(e) => handleFieldChange('tin', e.target.value)}
              style={
                isEditMode
                  ? inputDisabledStyle
                  : fieldErrors.tin
                    ? inputErrorStyle
                    : inputStyle
              }
            />
            {isEditMode && (
              <span style={{ fontSize: 11, color: '#64748b', display: 'block', marginTop: 4 }}>
                TIN is immutable once profile is created.
              </span>
            )}
            {fieldErrors.tin && <span style={errorTextStyle}>{fieldErrors.tin}</span>}
          </div>

          {/* RDO Code */}
          <div>
            <label style={labelStyle}>
              RDO Code <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. 039"
              maxLength={3}
              value={form.rdoCode}
              onChange={(e) => handleFieldChange('rdoCode', e.target.value)}
              style={fieldErrors.rdoCode ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.rdoCode && <span style={errorTextStyle}>{fieldErrors.rdoCode}</span>}
          </div>

          {/* Tax Type */}
          <div>
            <label style={labelStyle}>
              Tax Type <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <select
              value={form.taxType}
              onChange={(e) => handleFieldChange('taxType', e.target.value as 'VAT' | 'Non-VAT')}
              style={inputStyle}
            >
              <option value="VAT">VAT Registered</option>
              <option value="Non-VAT">Non-VAT Registered</option>
            </select>
          </div>

          {/* Taxpayer Classification */}
          <div>
            <label style={labelStyle}>
              Taxpayer Classification <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <select
              value={form.taxpayerClassification}
              onChange={(e) =>
                handleFieldChange('taxpayerClassification', e.target.value as ProfileFormState['taxpayerClassification'])
              }
              style={inputStyle}
            >
              <option value="Micro">Micro Enterprise</option>
              <option value="Small">Small Enterprise</option>
              <option value="Medium">Medium Enterprise</option>
              <option value="Large">Large Taxpayer</option>
            </select>
          </div>

          {/* Line of Business */}
          <div>
            <label style={labelStyle}>
              Line of Business <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Software & Information Technology Services"
              value={form.lineOfBusiness}
              onChange={(e) => handleFieldChange('lineOfBusiness', e.target.value)}
              style={fieldErrors.lineOfBusiness ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.lineOfBusiness && <span style={errorTextStyle}>{fieldErrors.lineOfBusiness}</span>}
          </div>
        </div>

        {/* Registered Address */}
        <div style={{ marginBottom: 20 }}>
          <label style={labelStyle}>
            Registered Address <span style={{ color: '#ef4444' }}>*</span>
          </label>
          <textarea
            rows={2}
            placeholder="e.g. Unit 1201 Peak Tower, 107 Leviste St., Salcedo Village, Makati City"
            value={form.registeredAddress}
            onChange={(e) => handleFieldChange('registeredAddress', e.target.value)}
            style={fieldErrors.registeredAddress ? { ...inputErrorStyle, resize: 'vertical' } : { ...inputStyle, resize: 'vertical' }}
          />
          {fieldErrors.registeredAddress && <span style={errorTextStyle}>{fieldErrors.registeredAddress}</span>}
        </div>

        {/* ZIP Code */}
        <div style={{ marginBottom: 20 }}>
          <label style={labelStyle}>ZIP Code</label>
          <input
            type="text"
            placeholder="e.g. 1200"
            maxLength={6}
            value={form.zipCode}
            onChange={(e) => handleFieldChange('zipCode', e.target.value)}
            style={inputStyle}
          />
        </div>

        {/* Buttons */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button
            type="submit"
            disabled={saving}
            style={{
              ...primaryBtnStyle,
              opacity: saving ? 0.6 : 1,
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
          >
            {saving
              ? isEditMode
                ? 'Saving Changes...'
                : 'Creating Profile...'
              : isEditMode
                ? 'Save Profile Changes'
                : 'Setup Company Profile'}
          </button>

          {isEditMode && (
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setError('');
                setVersionConflict(false);
                setFieldErrors({});
                if (profile) {
                  setForm({
                    registeredName: profile.registeredName,
                    tin: profile.tin,
                    rdoCode: profile.rdoCode,
                    registeredAddress: profile.registeredAddress,
                    zipCode: profile.zipCode || '',
                    lineOfBusiness: profile.lineOfBusiness,
                    taxType: profile.taxType,
                    taxpayerClassification: profile.taxpayerClassification,
                  });
                }
              }}
              style={secondaryBtnStyle}
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  );

  return (
    <div style={{ maxWidth: 880, margin: '0 auto' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: '#f8fafc', margin: '0 0 4px 0' }}>
            Company Profile
          </h1>
          <p style={{ color: '#94a3b8', fontSize: 14, margin: 0 }}>
            Manage official business registration details and tax settings.
          </p>
        </div>

        {profile && !isEditing && (user?.role === 'Admin' || !user) && (
          <button
            onClick={() => {
              setIsEditing(true);
              setSuccess('');
              setError('');
              setVersionConflict(false);
            }}
            style={primaryBtnStyle}
          >
            Edit Profile
          </button>
        )}
      </div>

      {/* Alert Banners */}
      {success && (
        <div style={successAlertStyle}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginRight: 8 }}>
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
            <polyline points="22 4 12 14.01 9 11.01"></polyline>
          </svg>
          {success}
        </div>
      )}

      {error && !versionConflict && (
        <div style={errorAlertStyle}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginRight: 8 }}>
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          {error}
        </div>
      )}

      {/* Version Conflict Special Alert (409) */}
      {versionConflict && (
        <div style={conflictAlertStyle}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" style={{ flexShrink: 0, marginTop: 2 }}>
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
            <div style={{ flex: 1 }}>
              <h4 style={{ margin: '0 0 4px 0', color: '#fef3c7', fontSize: 15, fontWeight: 700 }}>
                Version Conflict (Optimistic Locking)
              </h4>
              <p style={{ margin: '0 0 12px 0', color: '#fde68a', fontSize: 13, lineHeight: 1.4 }}>
                This company profile was modified by another user or browser session while you were editing. To prevent overwriting concurrent updates, please re-fetch the latest data.
              </p>
              <button onClick={handleRefetchLatest} style={warningBtnStyle}>
                Re-fetch Latest Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Body Content */}
      {loading ? (
        <div style={cardContainerStyle}>
          <p style={{ color: '#94a3b8', fontSize: 14, margin: 0 }}>Loading company profile...</p>
        </div>
      ) : !profile ? (
        user?.role === 'Admin' || !user ? (
          renderForm(false)
        ) : (
          <div style={cardContainerStyle}>
            <h3 style={{ color: '#f8fafc', fontSize: 18, fontWeight: 700, margin: '0 0 8px 0' }}>
              No Company Profile Setup
            </h3>
            <p style={{ color: '#94a3b8', fontSize: 14, margin: 0 }}>
              The initial company profile has not been initialized. Only an <strong>Admin</strong> can setup the official BIR seller profile.
            </p>
          </div>
        )
      ) : isEditing ? (
        renderForm(true)
      ) : (
        /* Profile Detail View Mode */
        <div style={cardContainerStyle}>
          {/* Header Row */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, borderBottom: '1px solid #334155', paddingBottom: 16 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <h2 style={{ color: '#f8fafc', fontSize: 22, fontWeight: 700, margin: 0 }}>
                  {profile.registeredName}
                </h2>
                <span style={versionBadgeStyle}>v{profile.version}</span>
              </div>
              <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>
                Line of Business: <strong style={{ color: '#cbd5e1' }}>{profile.lineOfBusiness}</strong>
              </p>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <span style={profile.taxType === 'VAT' ? vatBadgeStyle : nonVatBadgeStyle}>
                {profile.taxType} Registered
              </span>
              <span style={classificationBadgeStyle}>{profile.taxpayerClassification} Enterprise</span>
            </div>
          </div>

          {/* Details Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px 32px' }}>
            <DetailItem label="Tax Identification Number (TIN)" value={profile.tin} highlight />
            <DetailItem label="RDO Code" value={profile.rdoCode} />
            <DetailItem label="Tax Type" value={profile.taxType} />
            <DetailItem label="Taxpayer Classification" value={profile.taxpayerClassification} />
            <DetailItem label="Registered Address" value={profile.registeredAddress} fullWidth />
            {profile.zipCode && <DetailItem label="ZIP Code" value={profile.zipCode} />}
            <DetailItem label="Profile ID" value={profile.profileId} code />
            <DetailItem label="Created At" value={new Date(profile.createdAt).toLocaleString()} />
            {profile.updatedAt && (
              <DetailItem label="Last Updated" value={new Date(profile.updatedAt).toLocaleString()} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Subcomponents & Helpers
function DetailItem({
  label,
  value,
  highlight,
  code,
  fullWidth,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  code?: boolean;
  fullWidth?: boolean;
}) {
  return (
    <div style={{ gridColumn: fullWidth ? '1 / -1' : 'auto' }}>
      <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#94a3b8', marginBottom: 4, fontWeight: 600 }}>
        {label}
      </div>
      <div
        style={{
          color: highlight ? '#60a5fa' : '#e2e8f0',
          fontSize: 14,
          fontWeight: highlight ? 700 : 500,
          fontFamily: code ? 'monospace' : 'inherit',
          wordBreak: 'break-word',
        }}
      >
        {value}
      </div>
    </div>
  );
}

// Styling Constants
const cardContainerStyle: React.CSSProperties = {
  background: '#1e293b',
  borderRadius: 12,
  padding: 28,
  border: '1px solid #334155',
  boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  color: '#cbd5e1',
  marginBottom: 6,
};

const inputStyle: React.CSSProperties = {
  padding: '10px 14px',
  borderRadius: 6,
  border: '1px solid #475569',
  background: '#0f172a',
  color: '#f8fafc',
  fontSize: 14,
  boxSizing: 'border-box',
  outline: 'none',
  width: '100%',
  transition: 'border-color 0.2s',
};

const inputDisabledStyle: React.CSSProperties = {
  ...inputStyle,
  background: '#1e293b',
  color: '#94a3b8',
  borderColor: '#334155',
  cursor: 'not-allowed',
};

const inputErrorStyle: React.CSSProperties = {
  ...inputStyle,
  borderColor: '#ef4444',
  background: '#450a0a',
};

const errorTextStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#fca5a5',
  marginTop: 4,
  display: 'block',
};

const primaryBtnStyle: React.CSSProperties = {
  padding: '10px 22px',
  borderRadius: 6,
  border: 'none',
  background: '#2563eb',
  color: '#ffffff',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'background 0.2s',
};

const secondaryBtnStyle: React.CSSProperties = {
  padding: '10px 22px',
  borderRadius: 6,
  border: '1px solid #475569',
  background: 'transparent',
  color: '#cbd5e1',
  fontSize: 14,
  fontWeight: 500,
  cursor: 'pointer',
};

const warningBtnStyle: React.CSSProperties = {
  padding: '8px 16px',
  borderRadius: 6,
  border: 'none',
  background: '#d97706',
  color: '#ffffff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const successAlertStyle: React.CSSProperties = {
  background: '#064e3b',
  color: '#a7f3d0',
  border: '1px solid #047857',
  padding: '12px 16px',
  borderRadius: 8,
  marginBottom: 20,
  fontSize: 14,
  display: 'flex',
  alignItems: 'center',
};

const errorAlertStyle: React.CSSProperties = {
  background: '#7f1d1d',
  color: '#fca5a5',
  border: '1px solid #b91c1c',
  padding: '12px 16px',
  borderRadius: 8,
  marginBottom: 20,
  fontSize: 14,
  display: 'flex',
  alignItems: 'center',
};

const conflictAlertStyle: React.CSSProperties = {
  background: '#451a03',
  border: '1px solid #b45309',
  padding: '16px 20px',
  borderRadius: 8,
  marginBottom: 20,
};

const versionBadgeStyle: React.CSSProperties = {
  background: '#334155',
  color: '#94a3b8',
  fontSize: 11,
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: 12,
};

const vatBadgeStyle: React.CSSProperties = {
  background: '#1e3a8a',
  color: '#93c5fd',
  border: '1px solid #1d4ed8',
  fontSize: 12,
  fontWeight: 600,
  padding: '4px 10px',
  borderRadius: 6,
};

const nonVatBadgeStyle: React.CSSProperties = {
  background: '#78350f',
  color: '#fde68a',
  border: '1px solid #b45309',
  fontSize: 12,
  fontWeight: 600,
  padding: '4px 10px',
  borderRadius: 6,
};

const classificationBadgeStyle: React.CSSProperties = {
  background: '#3b0764',
  color: '#e9d5ff',
  border: '1px solid #7e22ce',
  fontSize: 12,
  fontWeight: 600,
  padding: '4px 10px',
  borderRadius: 6,
};
