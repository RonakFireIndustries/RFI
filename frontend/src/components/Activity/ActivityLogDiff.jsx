import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { formatField, formatValue } from '../../services/activityLogService';

const MAX_FIELDS = 12;

function ValueChip({ value, tone }) {
  const text = formatValue(value);
  const toneClass =
    tone === 'old'
      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 line-through decoration-rose-400/50'
      : tone === 'new'
        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : 'bg-muted text-muted-foreground';

  return (
    <span
      title={text}
      className={`inline-block max-w-[240px] truncate rounded px-1.5 py-0.5 text-xs font-mono ${toneClass}`}
    >
      {text}
    </span>
  );
}

export default function ActivityLogDiff({ oldValues, newValues }) {
  const [expanded, setExpanded] = useState(false);
  const oldObj = oldValues && typeof oldValues === 'object' ? oldValues : {};
  const newObj = newValues && typeof newValues === 'object' ? newValues : {};
  const isCreated = !oldValues;
  const isDeleted = !newValues;

  const fields = Array.from(new Set([...Object.keys(oldObj), ...Object.keys(newObj)]));
  if (!fields.length) {
    return <span className="text-xs text-muted-foreground">No field details recorded.</span>;
  }

  const visible = expanded ? fields : fields.slice(0, MAX_FIELDS);

  return (
    <div className="space-y-1.5">
      {visible.map((field) => {
        const hasOld = Object.prototype.hasOwnProperty.call(oldObj, field);
        const hasNew = Object.prototype.hasOwnProperty.call(newObj, field);
        const oldVal = hasOld ? oldObj[field] : undefined;
        const newVal = hasNew ? newObj[field] : undefined;

        return (
          <div
            key={field}
            className="flex flex-wrap items-center gap-2 rounded border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs"
          >
            <span className="min-w-[120px] font-medium text-foreground">{formatField(field)}</span>
            {isCreated ? (
              <ValueChip value={newVal} tone="new" />
            ) : isDeleted ? (
              <ValueChip value={oldVal} tone="old" />
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <ValueChip value={oldVal} tone="old" />
                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                <ValueChip value={newVal} tone="new" />
              </div>
            )}
          </div>
        );
      })}
      {fields.length > MAX_FIELDS && (
        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          className="text-xs font-medium text-primary hover:underline"
        >
          {expanded ? 'Show fewer fields' : `Show ${fields.length - MAX_FIELDS} more fields`}
        </button>
      )}
    </div>
  );
}
