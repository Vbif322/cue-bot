// Все матчи турнира списком — для зрителей, не только участников: по группам/
// турам и раундам плей-офф, в порядке сетки. Клик по матчу → модалка.
import { MatchStatusBadge, EmptyState } from '@cue-bot/ui';
import type { AppBracket, AppMatch } from '../lib/types.ts';
import { formatDateTime } from '../lib/format.ts';
import {
  matchStageLabel,
  maxWinnersRound,
  slotName,
} from '../lib/refereeLogic.ts';

const BRACKET_ORDER: Record<string, number> = {
  winners: 0,
  losers: 1,
  grand_final: 2,
};

/** Порядок сетки: группы → основная → нижняя → гранд-финал; внутри — группа, тур, позиция. */
function byBracketOrder(a: AppMatch, b: AppMatch): number {
  return (
    (a.phase === 'group' ? 0 : 1) - (b.phase === 'group' ? 0 : 1) ||
    (a.phase === 'group'
      ? (a.groupIndex ?? 0) - (b.groupIndex ?? 0)
      : (BRACKET_ORDER[a.bracketType ?? 'winners'] ?? 0) -
        (BRACKET_ORDER[b.bracketType ?? 'winners'] ?? 0)) ||
    a.round - b.round ||
    a.position - b.position
  );
}

/** Пустые слоты будущих раундов и проходы (bye) — не матчи для зрителя. */
function isRealMatch(m: AppMatch): boolean {
  if (m.player1IsWalkover || m.player2IsWalkover) return false;
  return m.player1Id !== null || m.player2Id !== null;
}

function MatchRow({
  match,
  myId,
  onClick,
}: {
  match: AppMatch;
  myId: string | null;
  onClick: () => void;
}) {
  const s1 = match.player1Score;
  const s2 = match.player2Score;
  const hasScore = s1 != null && s2 != null;
  const mine =
    myId !== null && (match.player1Id === myId || match.player2Id === myId);
  const side = (slot: 1 | 2) => {
    const id = slot === 1 ? match.player1Id : match.player2Id;
    const won = match.winnerId !== null && match.winnerId === id;
    return (
      <span
        style={{
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          fontWeight: won ? 700 : 500,
          color:
            id === null
              ? 'var(--color-ink-faint)'
              : id === myId
                ? 'var(--color-primary-fg)'
                : 'var(--color-ink)',
        }}
      >
        {id !== null && id === myId ? 'Вы' : slotName(match, slot)}
      </span>
    );
  };

  return (
    <button
      type="button"
      onClick={onClick}
      data-match-id={match.id}
      className="card card-interactive"
      style={{
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '11px 14px',
        cursor: 'pointer',
        fontFamily: 'inherit',
        color: 'inherit',
        width: '100%',
        borderColor: mine ? 'var(--color-primary)' : undefined,
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
          alignItems: 'center',
          gap: 10,
          fontSize: 14,
        }}
      >
        {side(1)}
        <span
          style={{
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            color: hasScore ? 'var(--color-ink)' : 'var(--color-ink-faint)',
          }}
        >
          {hasScore ? `${s1} : ${s2}` : '—'}
        </span>
        <span style={{ textAlign: 'right', minWidth: 0, display: 'flex', justifyContent: 'flex-end' }}>
          {side(2)}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <MatchStatusBadge status={match.status} />
        {match.isTechnicalResult && (
          <span style={{ fontSize: 12, color: 'var(--color-ink-faint)' }}>
            техническое решение
          </span>
        )}
        {match.status === 'scheduled' && match.scheduledAt && (
          <span style={{ fontSize: 12, color: 'var(--color-ink-faint)' }}>
            {formatDateTime(match.scheduledAt)}
          </span>
        )}
      </div>
    </button>
  );
}

export default function TournamentMatchList({
  bracket,
  myId,
  onSelectMatch,
}: {
  bracket: AppBracket;
  myId: string | null;
  onSelectMatch: (id: string) => void;
}) {
  const format = bracket.tournament.format;
  const lastWinnersRound = maxWinnersRound(bracket.matches);
  const list = bracket.matches.filter(isRealMatch).sort(byBracketOrder);

  if (list.length === 0) {
    return (
      <EmptyState
        title="Матчей пока нет"
        hint="Появятся после старта турнира."
      />
    );
  }

  // Подряд идущие матчи одной стадии — одна секция (список уже отсортирован).
  const sections: { label: string; matches: AppMatch[] }[] = [];
  for (const m of list) {
    const label = matchStageLabel(m, format, lastWinnersRound || null);
    const last = sections[sections.length - 1];
    if (last?.label === label) last.matches.push(m);
    else sections.push({ label, matches: [m] });
  }

  return (
    <div
      style={{
        maxWidth: 720,
        margin: '0 auto',
        padding: '16px 16px 32px',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}
    >
      {sections.map((s) => (
        <section
          key={s.label}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--color-ink-faint)',
            }}
          >
            {s.label}
          </div>
          {s.matches.map((m) => (
            <MatchRow
              key={m.id}
              match={m}
              myId={myId}
              onClick={() => onSelectMatch(m.id)}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
