// Беспарольный вход: email → 6-значный код на почту → верификация.
import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { appAuth } from '../lib/api.ts';
import { Alert, AuthCard, AuthHeading, Button, Input } from '@cue-bot/ui';
// временно скрыто: вход через Telegram
// import {
//   TelegramLoginButton,
//   useTelegramLoginEnabled,
// } from '../components/TelegramLoginButton.tsx';

// временно скрыто: вход через Telegram
// Сообщения по коду ошибки из ?telegram= (редирект бэкенда после OIDC-возврата).
// const TELEGRAM_ERRORS: Record<string, string> = {
//   error: 'Не удалось войти через Telegram. Попробуйте ещё раз.',
//   cancelled: 'Вход через Telegram отменён.',
//   auth_required: 'Сначала войдите в аккаунт.',
// };

export default function LoginPage() {
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const from = (loc.state as { from?: string } | null)?.from ?? '/';

  // временно скрыто: вход через Telegram
  // const telegramEnabled = useTelegramLoginEnabled();
  // const telegramError =
  //   TELEGRAM_ERRORS[new URLSearchParams(loc.search).get('telegram') ?? ''];

  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');

  const requestMut = useMutation({
    mutationFn: () => appAuth.requestCode(email.trim()),
    onSuccess: () => setStep('code'),
  });

  const verifyMut = useMutation({
    mutationFn: () => appAuth.verifyCode(email.trim(), code.trim()),
    onSuccess: (data) => {
      qc.setQueryData(['auth', 'me'], { user: data.user });
      nav(from, { replace: true });
    },
  });

  return (
    <AuthCard>
      {step === 'email' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            requestMut.mutate();
          }}
          className="flex flex-col gap-3.5"
        >
          <AuthHeading title="Вход в аккаунт">
            Введите почту — пришлём 6-значный код для входа.
          </AuthHeading>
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
              setStep('email');
            }}
            className="link link-muted text-[0.8125rem]"
          >
            ← Изменить почту
          </button>
        </form>
      )}

      {/* временно скрыто: вход через Telegram
        {step === 'email' && telegramEnabled && (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                color: 'var(--color-ink-disabled)',
                fontSize: 12,
              }}
            >
              <span style={{ flex: 1, height: 1, background: 'var(--color-line)' }} />
              или
              <span style={{ flex: 1, height: 1, background: 'var(--color-line)' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <TelegramLoginButton />
            </div>
            {telegramError && <Alert>{telegramError}</Alert>}
          </>
        )}
        */}
    </AuthCard>
  );
}
