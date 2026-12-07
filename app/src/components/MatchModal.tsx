// Карточка матча (макет match-detail), упрощённая под API игрока: отчёт — два
// целых числа (счёт1:счёт2), плюс подтверждение и спор. Оболочка — Modal,
// статус — MatchStatusBadge из @cue-bot/ui.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MatchStatusBadge,
  Button,
  Input,
  Alert,
  Modal,
  Avatar,
  initials,
  gradientFor,
} from '@cue-bot/ui';
import { matchesApi, tournamentsApi } from '../lib/api.ts';
import type { AppMatch } from '../lib/types.ts';
import { useMe } from '../lib/useAuth.ts';
import { displayName, formatDateTime } from '../lib/format.ts';
import FramesReport from './FramesReport.tsx';

interface Side {
  id: string | null;
  name: string;
  score: number | null;
  you: boolean;
  lead: boolean;
  grad: string;
  init: string;
}

function playerName(m: AppMatch, slot: 1 | 2): string {
  if (slot === 1) {
    if (m.player1IsWalkover) return 'Проходит';
    if (!m.player1Id) return 'Ожидается';
    return displayName({
      name: m.player1Name,
      surname: m.player1Surname,
      username: m.player1Username,
    });
  }
  if (m.player2IsWalkover) return 'Проходит';
  if (!m.player2Id) return 'Ожидается';
  return displayName({
    name: m.player2Name,
    surname: m.player2Surname,
    username: m.player2Username,
  });
}

/** Игроки вызваны к столу, но ещё не оба подтвердили явку (assignTableAndCall). */
function isCalled(m: AppMatch): boolean {
  return m.status === 'scheduled' && m.tableId != null && m.calledAt != null;
}

/** Сколько осталось на явку — относительно: абсолютное время показалось бы в UTC. */
function deadlineText(deadline: string | null): string | null {
  if (!deadline) return null;
  const minutes = Math.ceil(
    (new Date(deadline).getTime() - Date.now()) / 60_000,
  );
  if (Number.isNaN(minutes)) return null;
  return minutes > 0
    ? `Подтвердите явку: осталось ${minutes} мин`
    : 'Время на явку истекло — решение за судьёй';
}

function ScoreRow({ side }: { side: Side }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <Avatar
        label={side.id ? side.init : '—'}
        gradientKey={side.grad}
        you={side.you}
        size={38}
      />
      <span
        style={{
          flex: 1,
          fontSize: 16,
          fontWeight: side.you || side.lead ? 700 : 500,
          color: side.you
            ? 'var(--color-primary-fg)'
            : side.lead
              ? 'var(--color-ink)'
              : 'var(--color-ink-muted)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {side.name}
      </span>
      <span
        style={{
          fontSize: 26,
          fontWeight: 700,
          color: side.lead ? 'var(--color-ink)' : 'var(--color-ink-faint)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {side.score ?? '—'}
      </span>
    </div>
  );
}

export default function MatchModal({
  matchId,
  onClose,
}: {
  matchId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const myId = me?.user?.id ?? null;

  const {
    data: match,
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: ['match', matchId],
    queryFn: () => matchesApi.get(matchId),
    // Пока идёт вызов к столу, подтягиваем явку соперника и старт матча.
    refetchInterval: (query) =>
      query.state.data && isCalled(query.state.data) ? 15_000 : false,
  });

  const { data: tournamentDetail } = useQuery({
    queryKey: ['tournament', match?.tournamentId],
    queryFn: () => tournamentsApi.get(match!.tournamentId),
    enabled: !!match?.tournamentId,
  });
  const tournament = tournamentDetail?.tournament;
  // Snooker disciplines are all id-prefixed `snooker_*`; the app models
  // `discipline` loosely, so match on the prefix rather than importing the
  // backend helper (which would drag server-only modules into the app build).
  const isSnooker =
    !!tournament && String(tournament.discipline).startsWith('snooker');

  const hasScore0 = match?.player1Score != null && match?.player2Score != null;
  const { data: frames } = useQuery({
    queryKey: ['match-frames', matchId],
    queryFn: () => matchesApi.frames(matchId),
    enabled: !!matchId && isSnooker && hasScore0,
  });

  const [scores, setScores] = useState({ p1: '', p2: '' });
  const [showDispute, setShowDispute] = useState(false);

  useEffect(() => {
    if (match) {
      setScores({
        p1: match.player1Score?.toString() ?? '',
        p2: match.player2Score?.toString() ?? '',
      });
    }
  }, [match?.id, match?.player1Score, match?.player2Score]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['match', matchId] });
    // После report-frames, спора и т.п. меняется и разбивка по фреймам.
    qc.invalidateQueries({ queryKey: ['match-frames', matchId] });
    qc.invalidateQueries({ queryKey: ['me', 'matches'] });
    if (match) {
      qc.invalidateQueries({ queryKey: ['tournament', match.tournamentId] });
      qc.invalidateQueries({ queryKey: ['bracket', match.tournamentId] });
    }
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  const reportMut = useMutation({
    mutationFn: () =>
      matchesApi.report(
        matchId,
        Number(scores.p1 || 0),
        Number(scores.p2 || 0),
      ),
    onSuccess: invalidate,
  });
  // Ошибка («Матч не ожидает подтверждения») значит, что матч уже изменился —
  // перечитываем его, чтобы не показывать устаревший счёт и кнопки.
  const confirmMut = useMutation({
    mutationFn: () => matchesApi.confirm(matchId),
    onSuccess: invalidate,
    onError: invalidate,
  });
  const readyMut = useMutation({
    mutationFn: () => matchesApi.ready(matchId),
    onSuccess: invalidate,
  });
  const disputeMut = useMutation({
    mutationFn: () => matchesApi.dispute(matchId),
    onSuccess: () => {
      invalidate();
      setShowDispute(false);
    },
    onError: invalidate,
  });
  const closeDispute = () => {
    disputeMut.reset();
    setShowDispute(false);
  };

  if (!match && loadError) {
    return (
      <Modal maxWidth={560} onClose={onClose} title="Матч">
        <Alert>{loadError.message}</Alert>
      </Modal>
    );
  }

  if (isLoading || !match) {
    return (
      <Modal maxWidth={560} onClose={onClose} title="Матч">
        <div
          style={{
            padding: 32,
            textAlign: 'center',
            color: 'var(--color-ink-faint)',
          }}
        >
          Загрузка…
        </div>
      </Modal>
    );
  }

  const isPlayer =
    myId != null && (match.player1Id === myId || match.player2Id === myId);
  const s1 = match.player1Score;
  const s2 = match.player2Score;
  const hasScore = s1 != null && s2 != null;

  const side1: Side = {
    id: match.player1Id,
    name: playerName(match, 1),
    score: s1,
    you: myId != null && match.player1Id === myId,
    lead: hasScore && s1! > s2!,
    grad: gradientFor(match.player1Id ?? '1'),
    init: initials({
      name: match.player1Name,
      surname: match.player1Surname,
      username: match.player1Username,
    }),
  };
  const side2: Side = {
    id: match.player2Id,
    name: playerName(match, 2),
    score: s2,
    you: myId != null && match.player2Id === myId,
    lead: hasScore && s2! > s1!,
    grad: gradientFor(match.player2Id ?? '2'),
    init: initials({
      name: match.player2Name,
      surname: match.player2Surname,
      username: match.player2Username,
    }),
  };

  const called = isCalled(match);
  const myReadyAt =
    match.player1Id === myId
      ? match.player1ReadyAt
      : match.player2Id === myId
        ? match.player2ReadyAt
        : null;
  const opponentReadyAt =
    match.player1Id === myId ? match.player2ReadyAt : match.player1ReadyAt;
  // Вызванный матч ещё не начат: сначала явка, потом результат.
  const canReport =
    isPlayer &&
    ((match.status === 'scheduled' && !called) ||
      match.status === 'in_progress');
  const isPending = match.status === 'pending_confirmation';
  const iReported = match.reportedBy != null && match.reportedBy === myId;
  const canConfirm = isPlayer && isPending && !iReported;
  const waitingOpponent = isPlayer && isPending && iReported;
  const isCompleted = match.status === 'completed';
  const isCancelled = match.status === 'cancelled';

  const busy =
    reportMut.isPending ||
    confirmMut.isPending ||
    disputeMut.isPending ||
    readyMut.isPending;
  // Ошибка спора показывается в его диалоге.
  const actionError =
    reportMut.error?.message ||
    confirmMut.error?.message ||
    readyMut.error?.message;

  return (
    <>
      <Modal
        maxWidth={560}
        onClose={onClose}
        title="Матч"
        subtitle={[
          match.tableName ? `Стол: ${match.tableName}` : `Раунд ${match.round}`,
          match.status === 'scheduled' && match.scheduledAt
            ? formatDateTime(match.scheduledAt)
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        rightSlot={<MatchStatusBadge status={match.status} />}
      >
        {/* Scoreboard */}
        <div
          style={{
            padding: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            borderBottom: '1px solid var(--color-line-subtle)',
          }}
        >
          <ScoreRow side={side1} />
          <ScoreRow side={side2} />
        </div>

        {/* Body */}
        <div
          style={{
            padding: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {actionError && <Alert>{actionError}</Alert>}

          {called && isPlayer && (
            <>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  background: 'var(--color-tone-warning-bg)',
                  border: '1px solid var(--color-tone-warning-fg)',
                  borderRadius: 14,
                  padding: 16,
                }}
              >
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--color-tone-warning-fg)',
                  }}
                >
                  {myReadyAt
                    ? 'Вы у стола — ждём соперника'
                    : `Вас вызывают к столу${match.tableName ? ` «${match.tableName}»` : ''}`}
                </span>
                <span
                  style={{
                    fontSize: 13,
                    color: 'var(--color-ink-2)',
                    lineHeight: 1.5,
                  }}
                >
                  {opponentReadyAt
                    ? 'Соперник уже у стола. '
                    : 'Соперник ещё не подтвердил явку. '}
                  Матч начнётся, когда подтвердят оба.
                </span>
                {deadlineText(match.callDeadlineAt) && (
                  <span
                    style={{ fontSize: 12, color: 'var(--color-ink-faint)' }}
                  >
                    {deadlineText(match.callDeadlineAt)}
                  </span>
                )}
              </div>
              {!myReadyAt && (
                <Button
                  size="lg"
                  block
                  disabled={busy}
                  onClick={() => readyMut.mutate()}
                >
                  {readyMut.isPending ? 'Отправка…' : 'Я у стола'}
                </Button>
              )}
            </>
          )}

          {canReport && isSnooker && tournament && (
            <FramesReport
              match={match}
              winScore={match.winScore ?? tournament.winScore}
              onDone={invalidate}
            />
          )}

          {canReport && !isSnooker && (
            <>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--color-ink-2)',
                }}
              >
                Внести результат
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={side1.name}
                  value={scores.p1}
                  onChange={(e) =>
                    setScores((s) => ({ ...s, p1: e.target.value }))
                  }
                  style={{ textAlign: 'center' }}
                />
                <span
                  style={{
                    color: 'var(--color-ink-disabled)',
                    fontWeight: 700,
                  }}
                >
                  :
                </span>
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={side2.name}
                  value={scores.p2}
                  onChange={(e) =>
                    setScores((s) => ({ ...s, p2: e.target.value }))
                  }
                  style={{ textAlign: 'center' }}
                />
              </div>
              <div style={{ fontSize: 12, color: 'var(--color-ink-faint)' }}>
                {side1.name} — счёт слева, {side2.name} — справа.
              </div>
              <Button
                size="lg"
                block
                disabled={busy || scores.p1 === '' || scores.p2 === ''}
                onClick={() => reportMut.mutate()}
              >
                {reportMut.isPending ? 'Отправка…' : 'Отправить результат'}
              </Button>
            </>
          )}

          {/* Разбивка только для внесённого результата: форма ввода делит кэш
              ['match-frames'] и грузит черновик матча в игре. */}
          {hasScore0 && frames && frames.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--color-ink-2)',
                }}
              >
                По фреймам
              </div>
              {frames.map((f) => {
                const b: string[] = [];
                if (f.player1Break != null) b.push(`бр.1 ${f.player1Break}`);
                if (f.player2Break != null) b.push(`бр.2 ${f.player2Break}`);
                return (
                  <div
                    key={f.frameNumber}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      fontSize: 13,
                      color: 'var(--color-ink-2)',
                    }}
                  >
                    <span
                      style={{ width: 16, color: 'var(--color-ink-faint)' }}
                    >
                      {f.frameNumber}
                    </span>
                    <span
                      style={{
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {f.player1Points} : {f.player2Points}
                    </span>
                    {b.length > 0 && (
                      <span style={{ color: 'var(--color-ink-faint)' }}>
                        🎯 {b.join(', ')}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {waitingOpponent && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                background: 'var(--color-tone-warning-bg)',
                border: '1px solid var(--color-tone-warning-fg)',
                borderRadius: 14,
                padding: 16,
              }}
            >
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: 'var(--color-tone-warning-fg)',
                }}
              >
                Ожидает подтверждения соперником
              </span>
              <span
                style={{
                  fontSize: 13,
                  color: 'var(--color-ink-2)',
                  lineHeight: 1.5,
                }}
              >
                Вы внесли результат {s1}:{s2}. Соперник подтвердит его или
                оспорит.
              </span>
            </div>
          )}

          {canConfirm && (
            <>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  background: 'var(--color-tone-warning-bg)',
                  border: '1px solid var(--color-tone-warning-fg)',
                  borderRadius: 14,
                  padding: 16,
                }}
              >
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--color-tone-warning-fg)',
                  }}
                >
                  Ожидает вашего подтверждения
                </span>
                <span
                  style={{
                    fontSize: 13,
                    color: 'var(--color-ink-2)',
                    lineHeight: 1.5,
                  }}
                >
                  Соперник внёс результат{' '}
                  <b style={{ color: 'var(--color-ink-2)' }}>
                    {s1}:{s2}
                  </b>
                  . Подтвердите его или оспорьте, если не согласны.
                </span>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <Button
                  size="lg"
                  block
                  disabled={busy}
                  onClick={() => confirmMut.mutate()}
                >
                  {confirmMut.isPending ? 'Подтверждение…' : 'Подтвердить'}
                </Button>
                <Button
                  size="lg"
                  variant="danger"
                  disabled={busy}
                  onClick={() => setShowDispute(true)}
                >
                  Оспорить
                </Button>
              </div>
            </>
          )}

          {isCompleted && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  background: 'var(--color-tone-success-bg)',
                  border: '1px solid var(--color-tone-success-fg)',
                  borderRadius: 14,
                  padding: '14px 16px',
                }}
              >
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--color-tone-success-fg)',
                  }}
                >
                  Результат подтверждён
                </span>
                {match.isTechnicalResult && (
                  <span
                    style={{
                      fontSize: 12,
                      color: 'var(--color-ink-muted)',
                      marginLeft: 'auto',
                    }}
                  >
                    техническое
                  </span>
                )}
              </div>
              {isPlayer && (
                <div style={{ fontSize: 13, color: 'var(--color-ink-faint)' }}>
                  Результат окончательный. Исправить его может только
                  организатор турнира.
                </div>
              )}
            </>
          )}

          {isCancelled && (
            <div style={{ fontSize: 13, color: 'var(--color-ink-faint)' }}>
              Матч отменён.
            </div>
          )}

          {!isPlayer && !isCompleted && !isCancelled && (
            <div style={{ fontSize: 13, color: 'var(--color-ink-faint)' }}>
              {called
                ? 'Игроки вызваны к столу.'
                : hasScore
                  ? 'Матч идёт.'
                  : 'Матч ещё не начался.'}
            </div>
          )}
        </div>
      </Modal>

      {showDispute && (
        <Modal onClose={closeDispute} maxWidth={400}>
          <div
            style={{
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 17, fontWeight: 700 }}>
                Оспорить результат?
              </div>
              <div
                style={{
                  fontSize: 13,
                  color: 'var(--color-ink-muted)',
                  lineHeight: 1.55,
                }}
              >
                Соперник и организатор получат уведомление, а результат будет
                заморожен до решения организатора.
              </div>
            </div>
            {disputeMut.error && <Alert>{disputeMut.error.message}</Alert>}
            <div style={{ display: 'flex', gap: 10 }}>
              <Button
                size="lg"
                variant="secondary"
                block
                disabled={disputeMut.isPending}
                onClick={closeDispute}
              >
                Отмена
              </Button>
              <Button
                size="lg"
                variant="danger-solid"
                block
                disabled={disputeMut.isPending}
                onClick={() => disputeMut.mutate()}
              >
                {disputeMut.isPending ? 'Отправка…' : 'Оспорить'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
