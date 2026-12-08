import type { PriceBreakdown } from '../../services/api';
import { getDriverPriceLines } from '../../utils/driverUtils';
import { cn, formatPaise } from '../../utils/format';

export function PriceBreakdownList({
  breakdown,
  totalPaiseOverride,
  className,
}: {
  breakdown: PriceBreakdown | null | undefined;
  totalPaiseOverride?: number | null;
  className?: string;
}) {
  if (!breakdown) return null;
  const lines = getDriverPriceLines(breakdown);
  const totalPaise =
    typeof totalPaiseOverride === 'number' ? totalPaiseOverride : breakdown.totalMinor;

  return (
    <div className={cn('space-y-2.5', className)}>
      <div className="space-y-1.5">
        {lines.map((line, index) => (
          <div
            key={`${line.name}-${index}`}
            className="flex items-center justify-between text-xs text-[#9BA7B4]"
          >
            <span>{line.name}</span>
            <span
              className={cn(
                'font-mono tabular-nums',
                line.type === 'DISCOUNT' ? 'text-[#3CD08E]' : 'text-[#F4F6F8]'
              )}
            >
              {line.amountMinor < 0
                ? `-${formatPaise(Math.abs(line.amountMinor))}`
                : formatPaise(line.amountMinor)}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-[#263038] pt-2.5">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-[#F4F6F8]">Total Payable</span>
          {breakdown.strategy ? (
            <span className="rounded border border-[#263038] bg-[#0D1012] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#9BA7B4]">
              {breakdown.strategy}
            </span>
          ) : null}
        </div>
        <span className="font-mono text-lg font-bold text-[#E59A24] tabular-nums">
          {formatPaise(totalPaise)}
        </span>
      </div>
    </div>
  );
}
