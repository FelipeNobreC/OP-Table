interface CostCurveProps {
  costCurve: Record<string, number>;
}

export function CostCurve({ costCurve }: CostCurveProps) {
  const maxCost = 10;
  const entries = Array.from({ length: maxCost + 1 }, (_, i) => ({
    cost: i,
    count: costCurve[String(i)] ?? 0,
  }));

  const max = Math.max(...entries.map((e) => e.count), 1);

  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold text-white/60 uppercase tracking-wider">Cost Curve</h4>
      <div className="flex items-end gap-1 h-20">
        {entries.map(({ cost, count }) => (
          <div key={cost} className="flex flex-col items-center gap-0.5 flex-1 min-w-0">
            <span className="text-[9px] text-white/50 font-mono tabular-nums">
              {count > 0 ? count : ''}
            </span>
            <div
              className="w-full rounded-t bg-gold/70 hover:bg-gold transition-all"
              style={{ height: `${(count / max) * 60}px`, minHeight: count > 0 ? 4 : 0 }}
            />
            <span className="text-[9px] text-white/40 font-mono">{cost}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
