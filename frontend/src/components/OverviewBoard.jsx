import { useState } from "react";
import { Card, DataTable, StatCard } from "@/components/kit";

export default function OverviewBoard({ cards, lists, columns, defaultKey, onRow, testid = "overview" }) {
  const [active, setActive] = useState(defaultKey || cards[0]?.key);
  const card = cards.find((c) => c.key === active);
  const cols = columns[card?.list || active] || columns.default;
  return (
    <div className="space-y-5" data-testid={testid}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map((c) => (
          <StatCard key={c.key} testid={`stat-card-${c.key}`} label={c.label} value={c.value} icon={c.icon} tone={c.tone}
            active={active === c.key} onClick={() => setActive(c.key)} />
        ))}
      </div>
      <Card testid="overview-detail-list" title={card?.label} subtitle={`${(lists?.[card?.list || active] || []).length} records · click any card above to switch the list`}>
        <DataTable testid={`overview-table-${active}`} columns={cols} rows={lists?.[card?.list || active] || []} onRow={onRow ? (r) => onRow(active, r) : undefined} rowKey={cols?.[0]?.key} />
      </Card>
    </div>
  );
}
