import { useQuery } from '@tanstack/react-query';
import { tournamentsApi } from '../lib/api.ts';

export default function DashboardPage() {
  const { data: tournaments } = useQuery({
    queryKey: ['tournaments', 'all'],
    queryFn: () => tournamentsApi.list(),
  });

  const active = tournaments?.filter((t) => t.status === 'in_progress') ?? [];
  const regOpen =
    tournaments?.filter((t) => t.status === 'registration_open') ?? [];
  const draft = tournaments?.filter((t) => t.status === 'draft') ?? [];

  return (
    <div>
      <h2 className="page-title mb-6">Обзор</h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <StatCard
          label="Активных турниров"
          value={active.length}
          color="blue"
        />
        <StatCard
          label="Регистрация открыта"
          value={regOpen.length}
          color="green"
        />
        <StatCard label="Черновиков" value={draft.length} color="gray" />
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: 'blue' | 'green' | 'gray';
}) {
  const colors = {
    blue: 'bg-primary-subtle text-primary-fg border-primary-border',
    green: 'bg-tone-success-bg text-tone-success-fg border-tone-success-fg/30',
    gray: 'bg-inset text-ink-2 border-line',
  };

  return (
    <div className={`rounded-xl border p-5 ${colors[color]}`}>
      <p className="text-3xl font-bold">{value}</p>
      <p className="text-sm mt-1 opacity-80">{label}</p>
    </div>
  );
}
