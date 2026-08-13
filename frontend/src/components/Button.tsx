import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'subtle';
export type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const variantStyles: Record<ButtonVariant, React.CSSProperties> = {
  // Primary actions: create, save, submit, generate, issue, post
  primary: { background: '#2563eb', color: '#ffffff', border: 'none' },
  // Neutral actions: cancel, close, back, view, edit
  secondary: { background: '#334155', color: '#f8fafc', border: 'none' },
  // Export / download / success-state transitions
  success: { background: '#16a34a', color: '#ffffff', border: 'none' },
  // Destructive: void, delete, deactivate, cancel series
  danger: { background: '#dc2626', color: '#ffffff', border: 'none' },
  // Quiet outlined action (subtle contextual button)
  subtle: { background: '#1e293b', color: '#e2e8f0', border: '1px solid #475569' },
};

const sizeStyles: Record<ButtonSize, React.CSSProperties> = {
  md: { padding: '8px 16px', fontSize: 13, fontWeight: 600, borderRadius: 6 },
  sm: { padding: '6px 12px', fontSize: 12, fontWeight: 600, borderRadius: 4 },
};

export default function Button({ variant = 'secondary', size = 'md', children, style, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled}
      style={{
        ...variantStyles[variant],
        ...sizeStyles[size],
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        ...style,
      }}
    >
      {children}
    </button>
  );
}