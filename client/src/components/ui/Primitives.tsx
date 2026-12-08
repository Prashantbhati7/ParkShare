import React from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert } from 'lucide-react';
import { cn } from '../../utils/format';

export function BrandMark({ className }: { className?: string }) {
  return (
    // <svg
    //   viewBox="0 0 36 36"
    //   fill="none"
    //   xmlns="http://www.w3.org/2000/svg"
    //   className={cn('h-8 w-8 shrink-0', className)}
    //   aria-hidden="true"
    // >
    //   <rect
    //     x="1.5"
    //     y="1.5"
    //     width="33"
    //     height="33"
    //     rx="6"
    //     //fill="#0D1012"
    //     fill="transparent"
    //     stroke="#2B3B31"
    //     strokeWidth="1.5"
    //   />
    //   {/* Parking bay lane markers */}
    //   <path d="M8 9V27" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round"  />
    //   <path d="M28 9V27" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    //   {/* Geometric signal-amber P */}
    //   <path
    //     d="M13.5 26V10H20C22.4853 10 24.5 12.0147 24.5 14.5C24.5 16.9853 22.4853 19 20 19H13.5"
    //     stroke="#E29403"
    //     strokeWidth="2"
    //     strokeLinecap="round"
    //     strokeLinejoin="round"
    //   />
    //   <circle cx="24.5" cy="25" r="2" fill="#22A06B" />
    // </svg>
    <div>
      <img
        loading="lazy"
        className={cn('h-[110px] w-[120px]', className)}
        src="/assets/hero/parking-lot-right-svgrepo-com (1).png"
        alt="parkshare"
      />
    </div>
    
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  leftIcon?: React.ReactNode;
}

const BUTTON_VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-[#E59A24] text-[#0D1012] font-semibold hover:bg-[#F0AD3E] border border-[#E59A24] shadow-[2px_2px_0_rgba(229,154,36,0.28)] active:translate-y-[1px]',
  secondary:
    'bg-[#1B2228] text-[#F4F6F8] font-medium hover:bg-[#242D35] border border-[#36434E]',
  outline:
    'bg-transparent text-[#F4F6F8] font-medium hover:bg-[#1B2228] border border-[#263038] hover:border-[#36434E]',
  ghost: 'bg-transparent text-[#9BA7B4] font-medium hover:text-[#F4F6F8] hover:bg-[#1B2228] border border-transparent',
  danger:
    'bg-[#D94848] text-[#F4F6F8] font-semibold hover:bg-[#E25C5C] border border-[#D94848]',
};

const BUTTON_SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'min-h-[36px] px-3 text-xs rounded-[2px] gap-1.5',
  md: 'min-h-[44px] px-4 text-sm rounded-[3px] gap-2',
  lg: 'min-h-[46px] px-5 text-sm rounded-[3px] gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled,
    leftIcon,
    children,
    type = 'button',
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E59A24] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D1012] disabled:pointer-events-none disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : leftIcon}
      {children}
    </button>
  );
});

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[3px] border border-[#263038] bg-[#14191D] text-[#F4F6F8]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('border-b border-[#263038] px-5 py-4', className)} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 className={cn('text-base font-semibold tracking-tight text-[#F4F6F8]', className)} {...props}>
      {children}
    </h2>
  );
}

export function CardDescription({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn('mt-1 text-xs text-[#9BA7B4]', className)} {...props}>
      {children}
    </p>
  );
}

export function CardContent({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('p-5', className)} {...props}>
      {children}
    </div>
  );
}

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'amber' | 'emerald' | 'crimson';
}

const BADGE_VARIANTS: Record<NonNullable<BadgeProps['variant']>, string> = {
  neutral: 'border-[#36434E] bg-[#1B2228] text-[#9BA7B4]',
  amber: 'border-[#E59A24]/40 bg-[#E59A24]/15 text-[#F0AD3E]',
  emerald: 'border-[#22A06B]/40 bg-[#22A06B]/15 text-[#3CD08E]',
  crimson: 'border-[#D94848]/40 bg-[#D94848]/15 text-[#F07171]',
};

export function Badge({ className, variant = 'neutral', children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-medium',
        BADGE_VARIANTS[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, hasError, ...props },
  ref
) {
  return (
    <input
      ref={ref}
      className={cn(
        'min-h-[44px] w-full rounded-[3px] border bg-[#0D1012] px-3 text-sm text-[#F4F6F8] placeholder:text-[#667380] transition-colors focus:outline-none focus:ring-2 focus:ring-[#E59A24]/60 disabled:cursor-not-allowed disabled:opacity-50',
        hasError
          ? 'border-[#D94848] focus:border-[#D94848]'
          : 'border-[#263038] focus:border-[#E59A24]',
        className
      )}
      {...props}
    />
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, hasError, children, ...props },
  ref
) {
  return (
    <select
      ref={ref}
      className={cn(
        'min-h-[44px] w-full rounded-[3px] border bg-[#0D1012] px-3 text-sm text-[#F4F6F8] transition-colors focus:outline-none focus:ring-2 focus:ring-[#E59A24]/60 disabled:cursor-not-allowed disabled:opacity-50',
        hasError
          ? 'border-[#D94848] focus:border-[#D94848]'
          : 'border-[#263038] focus:border-[#E59A24]',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, hasError, ...props },
  ref
) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'min-h-[88px] w-full rounded-[3px] border bg-[#0D1012] px-3 py-2 text-sm text-[#F4F6F8] placeholder:text-[#667380] transition-colors focus:outline-none focus:ring-2 focus:ring-[#E59A24]/60 disabled:cursor-not-allowed disabled:opacity-50',
        hasError
          ? 'border-[#D94848] focus:border-[#D94848]'
          : 'border-[#263038] focus:border-[#E59A24]',
        className
      )}
      {...props}
    />
  );
});

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="block text-xs font-medium uppercase tracking-wider text-[#9BA7B4]"
      >
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-[#F07171]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#667380]">{hint}</p>
      ) : null}
    </div>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const styles = {
    info: 'border-[#36434E] bg-[#1B2228] text-[#F4F6F8]',
    success: 'border-[#22A06B]/40 bg-[#22A06B]/10 text-[#F4F6F8]',
    warning: 'border-[#E59A24]/45 bg-[#E59A24]/10 text-[#F4F6F8]',
    error: 'border-[#D94848]/45 bg-[#D94848]/10 text-[#F4F6F8]',
  }[tone];

  const Icon = {
    info: Info,
    success: CheckCircle2,
    warning: TriangleAlert,
    error: AlertCircle,
  }[tone];

  const iconColor = {
    info: 'text-[#9BA7B4]',
    success: 'text-[#22A06B]',
    warning: 'text-[#E59A24]',
    error: 'text-[#D94848]',
  }[tone];

  return (
    <div
      className={cn(
        'flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-sm',
        styles,
        className
      )}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', iconColor)} />
        <div className="space-y-0.5">
          {title ? <div className="font-semibold text-[#F4F6F8]">{title}</div> : null}
          <div className="text-xs leading-relaxed text-[#9BA7B4]">{children}</div>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-[#E59A24]', className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#263038] bg-[#14191D]/60 px-6 py-12 text-center">
      {icon ? (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-[#263038] bg-[#1B2228] text-[#9BA7B4]">
          {icon}
        </div>
      ) : null}
      <h3 className="text-sm font-semibold text-[#F4F6F8]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[#9BA7B4]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
