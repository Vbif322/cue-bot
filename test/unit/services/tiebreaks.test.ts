import { describe, expect, it } from 'vitest';

import {
  describeTie,
  tiebreakOrderText,
} from '@/shared/tournament/tiebreaks.js';

describe('describeTie', () => {
  it('names the deciding rule and the levels that were equal', () => {
    expect(
      describeTie(
        {
          fromRank: 4,
          toRank: 6,
          wins: 1,
          decidedBy: ['pointsDiff', 'pointsDiff'],
        },
        true,
      ),
    ).toBe(
      'Места 4–6, по 1 победе: по личным встречам и разнице фреймов поровну, решила разница очков.',
    );
  });

  it('says head-to-head decided without listing equal levels', () => {
    expect(
      describeTie(
        { fromRank: 2, toRank: 3, wins: 3, decidedBy: ['headToHead'] },
        false,
      ),
    ).toBe('Места 2–3, по 3 победы: решили личные встречи.');
  });

  it('owns up to a draw by seed and skips points when not applied', () => {
    expect(
      describeTie(
        { fromRank: 5, toRank: 6, wins: 0, decidedBy: ['seed'] },
        false,
      ),
    ).toBe(
      'Места 5–6, без побед: по личным встречам, разнице фреймов и выигранным фреймам поровну, решил жребий (номер посева).',
    );
  });

  it('lists each pair when different rules decided', () => {
    expect(
      describeTie(
        {
          fromRank: 2,
          toRank: 4,
          wins: 5,
          decidedBy: ['headToHead', 'frameDiff'],
        },
        false,
      ),
    ).toBe(
      'Места 2–4, по 5 побед: 2 и 3 — личные встречи, 3 и 4 — разница фреймов.',
    );
  });
});

describe('tiebreakOrderText', () => {
  it('includes points only where they exist', () => {
    expect(tiebreakOrderText(true)).toBe(
      'При равенстве побед: личные встречи → разница фреймов → разница очков → выигранные фреймы → жребий (номер посева).',
    );
    expect(tiebreakOrderText(false)).not.toContain('очков');
  });
});
