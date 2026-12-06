// Переход «сайт игрока → панель управления» для админов и организаторов (isStaff).
// Сессии раздельные, поэтому кнопка запрашивает одноразовую ссылку входа и уходит
// по ней (редим ставит admin-сессию на хосте админки). Остальным ничего не рендерит.
import { useMutation } from '@tanstack/react-query';
import { useMe } from '../lib/useAuth.ts';
import { appAuth } from '../lib/api.ts';
import { Button } from '@cue-bot/ui';

export default function AdminSwitch({ block = false }: { block?: boolean }) {
  const { data: me } = useMe();
  const mut = useMutation({
    mutationFn: () => appAuth.adminLink(),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
  });

  if (me?.user?.isStaff !== true) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <Button
        variant="secondary"
        block={block}
        disabled={mut.isPending || mut.isSuccess}
        onClick={() => mut.mutate()}
      >
        Панель управления
      </Button>
      {mut.error && (
        <span style={{ fontSize: 11, color: 'var(--color-danger)' }}>
          {mut.error.message}
        </span>
      )}
    </div>
  );
}
