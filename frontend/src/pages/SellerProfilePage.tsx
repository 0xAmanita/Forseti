import { useState, useEffect, type FormEvent } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import { useRBAC } from '../hooks/useRBAC';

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
  email?: string;
  contactNumber?: string;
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
  email: string;
  contactNumber: string;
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
  email?: string;
  contactNumber?: string;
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
  email: '',
  contactNumber: '',
};

export default function SellerProfilePage() {
  const { canEditSellerProfile } = useRBAC();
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
          email: p.email || '',
          contactNumber: p.contactNumber || '',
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

    if (form.email.trim()) {
      const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
      if (!emailRegex.test(form.email.trim())) {
        errors.email = 'Invalid email address format (e.g. finance@company.com).';
      }
    }

    if (form.contactNumber.trim()) {
      const raw = form.contactNumber.trim();
      const digitsOnly = raw.replace(/[^0-9]/g, '');
      let localDigits = digitsOnly;
      if (digitsOnly.startsWith('63') && digitsOnly.length >= 11) {
        localDigits = '0' + digitsOnly.slice(2);
      }
      const isMobile = /^09\d{9}$/.test(localDigits);
      const isLandline = /^0\d{9}$/.test(localDigits);

      if (!isMobile && !isLandline) {
        errors.contactNumber =
          'Must be a valid Philippine mobile (e.g. 09171234567, +639171234567) or landline (e.g. (02) 8123-4567, (032) 123-4567).';
      }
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
        email: form.email.trim() || undefined,
        contactNumber: form.contactNumber.trim() || undefined,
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
        email: form.email.trim() || undefined,
        contactNumber: form.contactNumber.trim() || undefined,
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
    <div className={cardContainerStyle}>
      <div className="mb-5">
        <h2 className="text-slate-50 text-xl font-bold mb-1.5">
          {isEditMode ? 'Edit Company Profile' : 'Setup Company Profile'}
        </h2>
        <p className="text-slate-400 text-[13px] m-0">
          {isEditMode
            ? 'Update official registered details. Note: TIN remains locked per BIR regulations.'
            : 'Fill in your official BIR registration details to initialize your company profile.'}
        </p>
      </div>

      <form onSubmit={isEditMode ? handleUpdate : handleCreate}>
        <div className="grid grid-cols-2 gap-4 mb-4">
          {/* Registered Name */}
          <div>
            <label className={labelStyle}>
              Registered Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Acme Philippines Corporation"
              value={form.registeredName}
              onChange={(e) => handleFieldChange('registeredName', e.target.value)}
              className={fieldErrors.registeredName ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.registeredName && <span className={errorTextStyle}>{fieldErrors.registeredName}</span>}
          </div>

          {/* TIN */}
          <div>
            <label className={labelStyle}>
              Tax Identification Number (TIN) <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. 123-456-789-00000"
              value={form.tin}
              disabled={isEditMode}
              onChange={(e) => handleFieldChange('tin', e.target.value)}
              className={
                isEditMode
                  ? inputDisabledStyle
                  : fieldErrors.tin
                    ? inputErrorStyle
                    : inputStyle
              }
            />
            {isEditMode && (
              <span className="text-[11px] text-slate-500 block mt-1">
                TIN is immutable once profile is created.
              </span>
            )}
            {fieldErrors.tin && <span className={errorTextStyle}>{fieldErrors.tin}</span>}
          </div>

          {/* RDO Code */}
          <div>
            <label className={labelStyle}>
              RDO Code <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. 039"
              maxLength={3}
              value={form.rdoCode}
              onChange={(e) => handleFieldChange('rdoCode', e.target.value)}
              className={fieldErrors.rdoCode ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.rdoCode && <span className={errorTextStyle}>{fieldErrors.rdoCode}</span>}
          </div>

          {/* Tax Type */}
          <div>
            <label className={labelStyle}>
              Tax Type <span className="text-red-500">*</span>
            </label>
            <select
              value={form.taxType}
              onChange={(e) => handleFieldChange('taxType', e.target.value as 'VAT' | 'Non-VAT')}
              className={inputStyle}
            >
              <option value="VAT">VAT Registered</option>
              <option value="Non-VAT">Non-VAT Registered</option>
            </select>
          </div>

          {/* Taxpayer Classification */}
          <div>
            <label className={labelStyle}>
              Taxpayer Classification <span className="text-red-500">*</span>
            </label>
            <select
              value={form.taxpayerClassification}
              onChange={(e) =>
                handleFieldChange('taxpayerClassification', e.target.value as ProfileFormState['taxpayerClassification'])
              }
              className={inputStyle}
            >
              <option value="Micro">Micro Enterprise</option>
              <option value="Small">Small Enterprise</option>
              <option value="Medium">Medium Enterprise</option>
              <option value="Large">Large Taxpayer</option>
            </select>
          </div>

          {/* Line of Business */}
          <div>
            <label className={labelStyle}>
              Line of Business <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Software & Information Technology Services"
              value={form.lineOfBusiness}
              onChange={(e) => handleFieldChange('lineOfBusiness', e.target.value)}
              className={fieldErrors.lineOfBusiness ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.lineOfBusiness && <span className={errorTextStyle}>{fieldErrors.lineOfBusiness}</span>}
          </div>

          {/* Email Address */}
          <div>
            <label className={labelStyle}>Email Address</label>
            <input
              type="email"
              placeholder="e.g. finance@company.com"
              value={form.email}
              onChange={(e) => handleFieldChange('email', e.target.value)}
              className={fieldErrors.email ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.email && <span className={errorTextStyle}>{fieldErrors.email}</span>}
          </div>

          {/* Contact Number */}
          <div>
            <label className={labelStyle}>Contact Number</label>
            <input
              type="text"
              placeholder="e.g. (02) 8123-4567 / 09171234567"
              value={form.contactNumber}
              onChange={(e) => handleFieldChange('contactNumber', e.target.value)}
              className={fieldErrors.contactNumber ? inputErrorStyle : inputStyle}
            />
            {fieldErrors.contactNumber && <span className={errorTextStyle}>{fieldErrors.contactNumber}</span>}
          </div>
        </div>

        {/* Registered Address */}
        <div className="mb-5">
          <label className={labelStyle}>
            Registered Address <span className="text-red-500">*</span>
          </label>
          <textarea
            rows={2}
            placeholder="e.g. Unit 1201 Peak Tower, 107 Leviste St., Salcedo Village, Makati City"
            value={form.registeredAddress}
            onChange={(e) => handleFieldChange('registeredAddress', e.target.value)}
            className={`${fieldErrors.registeredAddress ? inputErrorStyle : inputStyle} resize-y`}
          />
          {fieldErrors.registeredAddress && <span className={errorTextStyle}>{fieldErrors.registeredAddress}</span>}
        </div>

        {/* ZIP Code */}
        <div className="mb-5">
          <label className={labelStyle}>ZIP Code</label>
          <input
            type="text"
            placeholder="e.g. 1200"
            maxLength={6}
            value={form.zipCode}
            onChange={(e) => handleFieldChange('zipCode', e.target.value)}
            className={inputStyle}
          />
        </div>

        {/* Buttons */}
        <div className="flex gap-3 items-center">
          <Button
            variant="primary"
            type="submit"
            disabled={saving}
          >
            {saving
              ? isEditMode
                ? 'Saving Changes...'
                : 'Creating Profile...'
              : isEditMode
                ? 'Save Profile Changes'
                : 'Setup Company Profile'}
          </Button>

          {isEditMode && (
            <Button
              variant="secondary"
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
                    email: profile.email || '',
                    contactNumber: profile.contactNumber || '',
                  });
                }
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </form>
    </div>
  );

  return (
    <div className="max-w-[880px] mx-auto">
      {/* Page Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-[26px] font-extrabold text-slate-50 mb-1">
            Company Profile
          </h1>
          <p className="text-slate-400 text-sm m-0">
            Manage official business registration details and tax settings.
          </p>
        </div>

        {profile && !isEditing && canEditSellerProfile && (
          <Button
            variant="primary"
            onClick={() => {
              setIsEditing(true);
              setSuccess('');
              setError('');
              setVersionConflict(false);
            }}
          >
            Edit Profile
          </Button>
        )}
      </div>

      {/* Alert Banners */}
      {success && (
        <div className={successAlertStyle}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mr-2">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
            <polyline points="22 4 12 14.01 9 11.01"></polyline>
          </svg>
          {success}
        </div>
      )}

      {error && !versionConflict && (
        <div className={errorAlertStyle}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mr-2">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          {error}
        </div>
      )}

      {/* Version Conflict Special Alert (409) */}
      {versionConflict && (
        <div className={conflictAlertStyle}>
          <div className="flex items-start gap-3">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" className="shrink-0 mt-0.5">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
            <div className="flex-1">
              <h4 className="mb-1 text-amber-100 text-[15px] font-bold">
                Version Conflict (Optimistic Locking)
              </h4>
              <p className="mb-3 text-amber-200 text-[13px] leading-[1.4]">
                This company profile was modified by another user or browser session while you were editing. To prevent overwriting concurrent updates, please re-fetch the latest data.
              </p>
              <Button variant="secondary" onClick={handleRefetchLatest}>
                Re-fetch Latest Profile
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Body Content */}
      {loading ? (
        <div className={cardContainerStyle}>
          <p className="text-slate-400 text-sm m-0">Loading company profile...</p>
        </div>
      ) : !profile ? (
        canEditSellerProfile ? (
          renderForm(false)
        ) : (
          <div className={cardContainerStyle}>
            <h3 className="text-slate-50 text-lg font-bold mb-2">
              No Company Profile Setup
            </h3>
            <p className="text-slate-400 text-sm m-0">
              The initial company profile has not been initialized. Only an <strong>Admin</strong> can setup the official BIR company profile.
            </p>
          </div>
        )
      ) : isEditing ? (
        renderForm(true)
      ) : (
        /* Profile Detail View Mode */
        <div className={cardContainerStyle}>
          {/* Header Row */}
          <div className="flex justify-between items-start mb-5 border-b border-slate-700 pb-4">
            <div>
              <div className="flex items-center gap-2.5 mb-1.5">
                <h2 className="text-slate-50 text-[22px] font-bold m-0">
                  {profile.registeredName}
                </h2>
                <span className={versionBadgeStyle}>v{profile.version}</span>
              </div>
              <p className="text-slate-400 text-[13px] m-0">
                Line of Business: <strong className="text-slate-300">{profile.lineOfBusiness}</strong>
              </p>
            </div>

            <div className="flex gap-2">
              <span className={profile.taxType === 'VAT' ? vatBadgeStyle : nonVatBadgeStyle}>
                {profile.taxType} Registered
              </span>
              <span className={classificationBadgeStyle}>{profile.taxpayerClassification} Enterprise</span>
            </div>
          </div>

          {/* Details Grid */}
          <div className="grid grid-cols-2 gap-y-5 gap-x-8">
            <DetailItem label="Tax Identification Number (TIN)" value={profile.tin} highlight />
            <DetailItem label="RDO Code" value={profile.rdoCode} />
            <DetailItem label="Tax Type" value={profile.taxType} />
            <DetailItem label="Taxpayer Classification" value={profile.taxpayerClassification} />
            <DetailItem label="Email Address" value={profile.email} />
            <DetailItem label="Contact Number" value={profile.contactNumber} />
            <DetailItem label="Registered Address" value={profile.registeredAddress} fullWidth />
            <DetailItem label="ZIP Code" value={profile.zipCode} />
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
  value?: string;
  highlight?: boolean;
  code?: boolean;
  fullWidth?: boolean;
}) {
  return (
    <div className={fullWidth ? 'col-span-full' : 'col-auto'}>
      <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1 font-semibold">
        {label}
      </div>
      <div
        className={`text-sm break-words ${highlight ? 'text-blue-400 font-bold' : value ? 'text-slate-200 font-medium' : 'text-slate-500 italic'} ${code ? 'font-mono' : ''}`}
      >
        {value || 'Not specified'}
      </div>
    </div>
  );
}

// Styling Constants
const cardContainerStyle = 'bg-slate-900 rounded-xl p-7 border border-slate-700 shadow-[0_4px_6px_-1px_rgba(0,0,0,0.1),0_2px_4px_-1px_rgba(0,0,0,0.06)]';

const labelStyle = 'block text-xs font-semibold text-slate-300 mb-1.5';

const inputStyle = 'px-3.5 py-2.5 rounded-md border border-slate-600 bg-slate-950 text-slate-50 text-sm box-border outline-none w-full transition-colors duration-200';

const inputDisabledStyle = 'px-3.5 py-2.5 rounded-md border border-slate-700 bg-slate-900 text-slate-400 text-sm box-border outline-none w-full transition-colors duration-200 cursor-not-allowed';

const inputErrorStyle = 'px-3.5 py-2.5 rounded-md border border-red-500 bg-red-950 text-slate-50 text-sm box-border outline-none w-full transition-colors duration-200';

const errorTextStyle = 'text-xs text-red-300 mt-1 block';

const successAlertStyle = 'bg-emerald-900 text-emerald-200 border border-emerald-700 px-4 py-3 rounded-lg mb-5 text-sm flex items-center';

const errorAlertStyle = 'bg-red-900 text-red-300 border border-red-700 px-4 py-3 rounded-lg mb-5 text-sm flex items-center';

const conflictAlertStyle = 'bg-amber-950 border border-amber-700 px-5 py-4 rounded-lg mb-5';

const versionBadgeStyle = 'bg-slate-700 text-slate-400 text-[11px] font-semibold px-2 py-0.5 rounded-xl';

const vatBadgeStyle = 'bg-blue-900 text-blue-300 border border-blue-700 text-xs font-semibold px-2.5 py-1 rounded-md';

const nonVatBadgeStyle = 'bg-amber-900 text-amber-200 border border-amber-700 text-xs font-semibold px-2.5 py-1 rounded-md';

const classificationBadgeStyle = 'bg-purple-950 text-purple-200 border border-purple-700 text-xs font-semibold px-2.5 py-1 rounded-md';
