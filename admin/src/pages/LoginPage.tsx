// Беспарольный вход, как на сайте игрока: email → 6-значный код на почту → проверка.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { auth, type MeResponse } from '../lib/api.ts';
import { Alert, AuthCard, AuthHeading, Button, Input } from '@cue-bot/ui';
import { useMe } from '../lib/useAuth.ts';

// Ошибки редиректа из GET /api/auth/token (ссылки /dashboard и «Админка»).
const LINK_ERRORS: Record<string, string> = {
  forbidden: 'У этого аккаунта нет прав администратора.',
  invalid: 'Ссылка для входа недействительна или истекла.',
  ratelimit:
    'Слишком много попыток входа. Подождите минуту и попробуйте снова.',
};

export default function LoginPage() {
  const qc = useQueryClient();
  const { data } = useMe();
  const linkError =
    LINK_ERRORS[new URLSearchParams(window.location.search).get('error') ?? ''];

  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');

  const requestMut = useMutation({
    mutationFn: () => auth.requestCode(email.trim()),
    onSuccess: () => setStep('code'),
  });

  const verifyMut = useMutation({
    mutationFn: () => auth.verifyCode(email.trim(), code.trim()),
    onSuccess: ({ user }) => {
      // App.tsx отрисует админку, как только в ['auth','me'] появится user.
      // Федерации и флаг админа дотянет refetch (invalidate) — переключатель
      // нормализует выбор, когда они придут.
      qc.setQueryData<MeResponse>(['auth', 'me'], (prev) => ({
        playerUrl: prev?.playerUrl ?? '',
        isPlatformAdmin: prev?.isPlatformAdmin ?? false,
        canCreateFederations: prev?.canCreateFederations ?? false,
        organizerUntil: prev?.organizerUntil ?? null,
        federations: prev?.federations ?? [],
        user,
      }));
      void qc.invalidateQueries({ queryKey: ['auth', 'me'] });
      window.history.replaceState(null, '', '/');
    },
  });

  return (
    <AuthCard caption="Панель управления">
      {step === 'email' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            requestMut.mutate();
          }}
          className="flex flex-col gap-3.5"
        >
          <AuthHeading title="Вход для организаторов">
            Введите почту — пришлём 6-значный код для входа.
          </AuthHeading>
          {linkError && <Alert>{linkError}</Alert>}
          <Input
            type="email"
            required
            autoFocus
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {requestMut.error && <Alert>{requestMut.error.message}</Alert>}
          <Button
            size="lg"
            block
            type="submit"
            disabled={requestMut.isPending || !email.trim()}
          >
            {requestMut.isPending ? 'Отправка…' : 'Получить код'}
          </Button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            verifyMut.mutate();
          }}
          className="flex flex-col gap-3.5"
        >
          <AuthHeading title="Введите код">
            Мы отправили код на <b className="text-ink-2">{email.trim()}</b>. Он
            действует 10 минут.
          </AuthHeading>
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            autoFocus
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="text-center text-xl tracking-[0.3em]"
          />
          {verifyMut.error && <Alert>{verifyMut.error.message}</Alert>}
          <Button
            size="lg"
            block
            type="submit"
            disabled={verifyMut.isPending || code.length !== 6}
          >
            {verifyMut.isPending ? 'Проверка…' : 'Войти'}
          </Button>
          <button
            type="button"
            onClick={() => {
              setCode('');
              verifyMut.reset();
              setStep('email');
            }}
            className="link link-muted text-[0.8125rem]"
          >
            ← Изменить почту
          </button>
        </form>
      )}

      <p className="border-t border-line-subtle pt-4 text-center text-xs text-ink-faint">
        Почта не привязана? <br />
        Войдите командой <code className="kbd">/dashboard</code> в боте
      </p>
    </AuthCard>
  );
}
