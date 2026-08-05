import { useState, useEffect, type FormEvent } from 'react';
import { api } from '../services/api';

interface SellerProfile {
  profileId: string;
  registeredName: string;
  tin: string;
  rdoCode: string;
  registeredAddress: string;
  lineOfBusiness: string;
  taxType: 'VAT' | 'Non-VAT';
  taxpayerClassification: 'Micro' | 'Small' | 'Medium' | 'Large';
  version: number;
  createdAt: string;
  updatedAt?: string;
}

const STORAGE_KEY = 'sellerProfileId';

const emptyForm = {
  registeredName: '',
  tin: '',
  rdoCode: '',
  registeredAddress: '',
  lineOfBusiness: '',
  taxType: 'VAT' as 'VAT' | 'Non-VAT',
  taxpayerClassification: 'Small' as 'Micro' | 'Small' | 'Medium' | 'Large',
};

export default function SellerProfilePage() {
  const [profile, setProfile] = useState<SellerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(emptyForm);

  const loadProfile = async (profileId: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getProfile(profileId);
      if (res.success) {
        const p = res.data as SellerProfile;
        setProfile(p);
        setForm({
          registeredName: p.registeredName,
          tin: p.tin,
          rdoCode: p.rdoCode,
          registeredAddress: p.registeredAddress,
          lineOfBusiness: p.lineOfBusiness,
          taxType: p.taxType,
          taxpayerClassification: p.taxpayerClassification,
        });
      } else if (res.code === 'NOT_FOUND') {
        localStorage.removeItem(STORAGE_KEY);
        setProfile(null);
      } else {
        setError(res.error || 'Failed to load profile');
      }
    } catch {
      setError('Network error loading profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const storedId = localStorage.getItem(STORAGE_KEY);
    if (storedId) {
      loadProfile(storedId);
    } else {
      setLoading(false);
    }
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const res = await api.createProfile(form);
      if (res.success) {
        const p = res.data as SellerProfile;
        localStorage.setItem(STORAGE_KEY, p.profileId);
        setProfile(p);
        setSuccess('Seller profile created.');
      } else {
        setError(res.error || 'Failed to create profile');
      }
    } catch {
      setError('Network error creating profile');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const res = await api.updateProfile(profile.profileId, form, profile.version);
      if (res.success) {
        const p = res.data as SellerProfile;
        setProfile(p);
        setEditing(false);
        setSuccess('Seller profile updated.');
      } else if (res.code === 'CONFLICT') {
        setError(res.error || 'Profile changed by another request. Refreshing...');
        loadProfile(profile.profileId);
      } else {
        setError(res.error || 'Failed to update profile');
      }
    } catch {
      setError('Network error updating profile');
    } finally {
      setSaving(false);
    }
  };

  const field = (name: keyof typeof emptyForm) => ({
    value: form[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [name]: e.target.value })),
  });

  const renderForm = (onSubmit: (e: FormEvent) => void, isEdit: boolean) => (
    <form onSubmit={onSubmit} style={{ background: '#1e293b', padding: 24, borderRadius: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
        <input placeholder="Registered name" required {...field('registeredName')} style={inputStyle} />
        <input placeholder="TIN (9 or 12 digits)" required {...field('tin')} style={inputStyle} />
        <input placeholder="RDO code (3 digits)" required {...field('rdoCode')} style={inputStyle} />
        <select required {...field('taxType')} style={inputStyle}>
          <option value="VAT">VAT</option>
          <option value="Non-VAT">Non-VAT</option>
        </select>
        <select required {...field('taxpayerClassification')} style={inputStyle}>
          <option value="Micro">Micro</option>
          <option value="Small">Small</option>
          <option value="Medium">Medium</option>
          <option value="Large">Large</option>
        </select>
      </div>
      <input placeholder="Registered address" required {...field('registeredAddress')} style={{ ...inputStyle, marginBottom: 12 }} />
      <input placeholder="Line of business" required {...field('lineOfBusiness')} style={{ ...inputStyle, marginBottom: 16 }} />
      <button type="submit" disabled={saving} style={{ ...primaryBtnStyle, opacity: saving ? 0.6 : 1 }}>
        {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Profile'}
      </button>
      {isEdit && (
        <button type="button" onClick={() => { setEditing(false); setError(''); }}
          style={{ ...neutralBtnStyle, marginLeft: 8 }}>
          Cancel
        </button>
      )}
    </form>
  );

  return (
    <div>
      <h1 style={{ fontSize: 24, fontWeight: 700, color: '#fff', marginBottom: 24 }}>Seller Profile</h1>

      {success && (
        <div style={{ background: '#14532d', color: '#86efac', padding: '8px 12px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
          {success}
        </div>
      )}
      {error && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '8px 12px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
          {error}
        </div>
      )}

      {loading ? (
        <p style={{ color: '#94a3b8' }}>Loading profile...</p>
      ) : !profile || editing ? (
        renderForm(profile ? handleUpdate : handleCreate, !!profile)
      ) : (
        <div style={{ background: '#1e293b', borderRadius: 12, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h2 style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>{profile.registeredName}</h2>
            <button onClick={() => { setEditing(true); setSuccess(''); }} style={primaryBtnStyle}>Edit</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 24px' }}>
            <Detail label="TIN" value={profile.tin} />
            <Detail label="RDO Code" value={profile.rdoCode} />
            <Detail label="Tax Type" value={profile.taxType} />
            <Detail label="Classification" value={profile.taxpayerClassification} />
            <Detail label="Registered Address" value={profile.registeredAddress} />
            <Detail label="Line of Business" value={profile.lineOfBusiness} />
            <Detail label="Created" value={new Date(profile.createdAt).toLocaleString()} />
            {profile.updatedAt && <Detail label="Last Updated" value={new Date(profile.updatedAt).toLocaleString()} />}
          </div>
        </div>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#94a3b8', marginBottom: 4 }}>{label}</div>
      <div style={{ color: '#e2e8f0', fontSize: 14 }}>{value}</div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '10px 14px', borderRadius: 6, border: '1px solid #475569', background: '#0f172a',
  color: '#fff', fontSize: 13, boxSizing: 'border-box', outline: 'none', width: '100%',
};

const primaryBtnStyle: React.CSSProperties = {
  padding: '8px 20px', borderRadius: 6, border: 'none', background: '#3b82f6',
  color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer',
};

const neutralBtnStyle: React.CSSProperties = {
  padding: '8px 20px', borderRadius: 6, border: '1px solid #475569', background: 'transparent',
  color: '#94a3b8', fontSize: 13, cursor: 'pointer',
};
