import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'subtle';
export type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-dark-teal text-white hover:bg-teal',
  secondary: 'bg-slate-700 text-slate-50',
  success: 'bg-green-600 text-white',
  danger: 'bg-red-600 text-white',
  subtle: 'bg-slate-900 text-slate-200 border border-slate-600',
};

const sizeClasses: Record<ButtonSize, string> = {
  md: 'px-4 py-2 text-[13px] font-semibold rounded-md',
  sm: 'px-3 py-1.5 text-xs font-semibold rounded',
};

export default function Button({ variant = 'secondary', size = 'md', children, style, disabled, className, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled}
      className={`${variantClasses[variant]} ${sizeClasses[size]} cursor-pointer ${className ?? ''}`}
      style={style}
    >
      {children}
    </button>
  );
}
