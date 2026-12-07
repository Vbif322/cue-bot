// Сетка/таблица турнира (макет tournament-bracket) — открыта всем, кому виден
// турнир, не только участникам. Вкладки: дерево плей-офф (выбывание, группы +
// плей-офф), таблица(ы) кругового/групп и список всех матчей. Клик → модалка.
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { tournamentsApi } from '../lib/api.ts';
import type { AppBracket, GroupStanding } from '../lib/types.ts';
import {
  describeTie,
  POINTS_SKIPPED_TEXT,
  tiebreakOrderText,
} from '@shared/tournament/tiebreaks.js';
import { useMe } from '../lib/useAuth.ts';
import { displayName, formatLabel, groupLetter, isEliminationFormat } from '../lib/format.ts';
import Bracket from '../components/Bracket.tsx';
import MatchModal from '../components/MatchModal.tsx';
import TournamentMatchList from '../components/TournamentMatchList.tsx';
import { maxWinnersRound } from '../lib/refereeLogic.ts';
import { Alert, EmptyState, Loader, Tabs } from '@cue-bot/ui';

const cell = { padding: '10px' } as const;
const head = { padding: '8px 10px', fontWeight: 600 } as const;

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function StandingsTables({ bracket }: { bracket: AppBracket }) {
  const t = bracket.tournament;
  const multi = bracket.standings.length > 1;
  // Выход из группы есть только у групп + плей-офф; у кругового — одна таблица.
  const qualifiers =
    t.format === 'groups_playoff' ? (t.qualifiersPerGroup ?? 0) : 0;
  const withPoints = bracket.standings.some(
    (g) => g.pointsComplete || g.pointsPartial,
  );
  return (
    <div
      style={{
        padding: '16px 16px 32px',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}
    >
      {bracket.standings.map((group) => (
        <div
          key={group.groupIndex}
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          {(multi || qualifiers > 0) && (
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--color-ink-2)',
              }}
            >
              {multi && `Группа ${groupLetter(group.groupIndex)}`}
              {qualifiers > 0 && (
                <span
                  style={{ fontWeight: 500, color: 'var(--color-ink-faint)' }}
                >
                  {multi ? ' · ' : ''}выходят {qualifiers}
                </span>
              )}
            </div>
          )}
          <div style={{ overflowX: 'auto' }} className="scroll-thin">
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: 13,
                minWidth: group.pointsComplete ? 480 : 420,
              }}
            >
              <thead>
                <tr
                  style={{ color: 'var(--color-ink-faint)', textAlign: 'left' }}
                >
                  <th style={head}>#</th>
                  <th style={head}>Игрок</th>
                  <th style={{ ...head, textAlign: 'center' }}>И</th>
                  <th style={{ ...head, textAlign: 'center' }}>В</th>
                  <th style={{ ...head, textAlign: 'center' }}>П</th>
                  <th style={{ ...head, textAlign: 'center' }}>Фреймы</th>
                  <th style={{ ...head, textAlign: 'center' }}>±</th>
                  {group.pointsComplete && (
                    <th style={{ ...head, textAlign: 'center' }}>Очки</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => {
                  const p = bracket.players[row.userId];
                  // Черта отсечения — пунктир над первым, кто не проходит.
                  const belowCut =
                    qualifiers > 0 && row.rank === qualifiers + 1;
                  return (
                    <tr
                      key={row.userId}
                      title={
                        row.clinched
                          ? 'Вышел в плей-офф'
                          : row.eliminated
                            ? 'Выбыл'
                            : undefined
                      }
                      style={{
                        borderTop: belowCut
                          ? '2px dashed var(--color-line)'
                          : '1px solid var(--color-line-subtle)',
                        background: row.clinched
                          ? 'var(--color-tone-success-bg)'
                          : undefined,
                        opacity: row.eliminated ? 0.55 : undefined,
                      }}
                    >
                      <td
                        style={{
                          ...cell,
                          color: 'var(--color-ink-muted)',
                          fontWeight: 700,
                        }}
                      >
                        {row.rank}
                      </td>
                      <td style={{ ...cell, color: 'var(--color-ink)' }}>
                        {p ? displayName(p) : 'Игрок'}
                        {row.clinched && (
                          <span
                            style={{
                              marginLeft: 6,
                              color: 'var(--color-tone-success-fg)',
                            }}
                          >
                            ✓
                          </span>
                        )}
                      </td>
                      <td
                        style={{
                          ...cell,
                          textAlign: 'center',
                          color: 'var(--color-ink-2)',
                        }}
                      >
                        {row.played}
                      </td>
                      <td
                        style={{
                          ...cell,
                          textAlign: 'center',
                          color: 'var(--color-tone-success-fg)',
                        }}
                      >
                        {row.wins}
                      </td>
                      <td
                        style={{
                          ...cell,
                          textAlign: 'center',
                          color: 'var(--color-tone-danger-fg)',
                        }}
                      >
                        {row.losses}
                      </td>
                      <td
                        style={{
                          ...cell,
                          textAlign: 'center',
                          color: 'var(--color-ink-muted)',
                        }}
                      >
                        {row.framesWon}:{row.framesLost}
                      </td>
                      <td
                        style={{
                          ...cell,
                          textAlign: 'center',
                          color: 'var(--color-ink-2)',
                        }}
                      >
                        {signed(row.frameDiff)}
                      </td>
                      {group.pointsComplete && (
                        <td
                          style={{
                            ...cell,
                            textAlign: 'center',
                            color: 'var(--color-ink-2)',
                          }}
                        >
                          {signed(row.pointsDiff)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TieNotes group={group} />
        </div>
      ))}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          fontSize: 12,
          color: 'var(--color-ink-faint)',
        }}
      >
        {qualifiers > 0 && (
          <div>Зелёным — вышли в плей-офф, бледным — выбыли.</div>
        )}
        <div>{tiebreakOrderText(withPoints)}</div>
      </div>
    </div>
  );
}

/** Почему игроки с равным числом побед стоят именно так; пропущены ли очки. */
function TieNotes({ group }: { group: GroupStanding }) {
  const settled = group.ties.filter((tie) => tie.settled);
  if (settled.length === 0 && !group.pointsPartial) return null;
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        fontSize: 12,
        color: 'var(--color-ink-muted)',
      }}
    >
      {settled.map((tie) => (
        <div key={tie.fromRank}>{describeTie(tie, group.pointsComplete)}</div>
      ))}
      {group.pointsPartial && (
        <div style={{ color: 'var(--color-tone-warning-fg)' }}>
          {POINTS_SKIPPED_TEXT}
        </div>
      )}
    </div>
  );
}

type View = 'standings' | 'playoff' | 'matches';

export default function BracketPage() {
  const { id = '' } = useParams();
  const { data: me } = useMe();
  const myId = me?.user?.id ?? null;
  const [selected, setSelected] = useState<string | null>(null);
  // Вкладка — в query, чтобы «назад» из модалки/профиля возвращал на неё же.
  const [params, setParams] = useSearchParams();

  const { data: bracket, isLoading, error } = useQuery({
    queryKey: ['bracket', id],
    queryFn: () => tournamentsApi.bracket(id),
  });

  if (isLoading) return <Loader />;
  if (error || !bracket) {
    return (
      <div style={{ maxWidth: 720, margin: '0 auto', padding: 20 }}>
        <Alert>{error?.message ?? 'Сетка не найдена'}</Alert>
      </div>
    );
  }

  const t = bracket.tournament;
  const elimination = isEliminationFormat(t.format);
  const groupsPlayoff = t.format === 'groups_playoff';
  const hasPlayoff = bracket.matches.some((m) => m.phase !== 'group');

  // Вкладки по формату: сетка на выбывание / таблица(ы) + плей-офф + все матчи.
  const tabs: { value: View; label: string }[] = elimination
    ? [
        { value: 'playoff', label: 'Сетка' },
        { value: 'matches', label: 'Матчи' },
      ]
    : [
        { value: 'standings', label: groupsPlayoff ? 'Группы' : 'Таблица' },
        ...(groupsPlayoff && hasPlayoff
          ? [{ value: 'playoff' as const, label: 'Плей-офф' }]
          : []),
        { value: 'matches', label: 'Матчи' },
      ];
  // По умолчанию: сетка у выбывания, плей-офф у групп, когда он уже начался.
  const fallback: View = elimination || (groupsPlayoff && hasPlayoff) ? 'playoff' : 'standings';
  const requested = params.get('view');
  const view: View =
    tabs.find((tab) => tab.value === requested)?.value ?? fallback;
  const setView = (v: View) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('view', v);
        return next;
      },
      { replace: true },
    );

  // В группах+плей-офф серверный totalRounds посчитан по всем игрокам групп;
  // подписи раундов плей-офф («Финал», «Полуфинал») считаем по самому плей-офф.
  const playoffBracket = groupsPlayoff
    ? { ...bracket, totalRounds: maxWinnersRound(bracket.matches) }
    : bracket;

  const title = elimination
    ? 'Сетка турнира'
    : groupsPlayoff
      ? 'Группы и плей-офф'
      : 'Таблица турнира';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 84px)' }}>
      <div
        style={{
          flex: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: '13px 16px 0',
          borderBottom: '1px solid var(--color-line-subtle)',
          background: 'var(--color-surface-1)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Link to={`/tournaments/${id}`} style={{ fontSize: 18, color: 'var(--color-ink-faint)', textDecoration: 'none', lineHeight: 1 }}>
            ←
          </Link>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{title}</div>
            <div
              style={{
                fontSize: 12,
                color: 'var(--color-ink-faint)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {t.name} · {formatLabel(t.format)}
            </div>
          </div>
        </div>
        <Tabs tabs={tabs} value={view} onChange={setView} />
      </div>

      <div style={{ flex: 1, minHeight: 0 }}>
        {view === 'playoff' ? (
          hasPlayoff ? (
            <Bracket bracket={playoffBracket} myId={myId} onSelectMatch={setSelected} />
          ) : (
            <EmptyState title="Сетка ещё не сформирована" hint="Появится после старта турнира." />
          )
        ) : view === 'matches' ? (
          <div className="scroll-thin" style={{ height: '100%', overflowY: 'auto' }}>
            <TournamentMatchList bracket={bracket} myId={myId} onSelectMatch={setSelected} />
          </div>
        ) : bracket.standings.length > 0 ? (
          <div className="scroll-thin" style={{ height: '100%', overflowY: 'auto' }}>
            <StandingsTables bracket={bracket} />
          </div>
        ) : (
          <EmptyState title="Таблица пуста" hint="Появится после первых матчей." />
        )}
      </div>

      {selected && <MatchModal matchId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
