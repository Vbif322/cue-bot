// Витрина Cue DS: все токены и компоненты на одной странице, в обеих темах.
// Новый компонент пакета добавляется сюда же — это и документация, и проверка.
import { StrictMode, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  EmptyState,
  FormField,
  InfoRow,
  Input,
  Logo,
  MatchStatusBadge,
  Modal,
  PageHeader,
  ProgressBar,
  Segmented,
  Select,
  Skeleton,
  StatTile,
  Tabs,
  Textarea,
  TournamentStatusBadge,
  applyTheme,
  buttonClass,
  type ButtonVariant,
  type Theme,
  type Tone,
} from '../src/index.ts';
import './showcase.css';

const SURFACES = ['canvas', 'surface-1', 'surface-2', 'surface-3', 'inset', 'field'];
const INKS = ['ink', 'ink-2', 'ink-muted', 'ink-faint', 'ink-disabled'];
const LINES = ['line-subtle', 'line', 'line-strong'];
const ACCENTS = [
  'primary',
  'primary-hover',
  'primary-fg',
  'primary-subtle',
  'primary-deep',
  'brand',
  'brand-fg',
  'brand-subtle',
  'danger',
  'warning',
];
const TONES: Tone[] = [
  'neutral',
  'muted',
  'success',
  'warning',
  'info',
  'accent',
  'danger',
  'primary',
];
const VARIANTS: ButtonVariant[] = [
  'primary',
  'secondary',
  'ghost',
  'danger',
  'danger-solid',
  'warning',
  'brand',
];
const RADII = ['field', 'btn', 'card', 'panel'];
const FELT = ['felt', 'on-felt', 'on-felt-muted', 'on-felt-faint', 'felt-accent'];
/** «Бумага» — тема только лендинга, поэтому её нет в Theme из theme.ts. */
type ShowcaseTheme = Theme | 'paper';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="label-caps">{title}</h2>
      {children}
    </section>
  );
}

function Swatch({ name }: { name: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="h-12 rounded-field border border-line"
        style={{ background: `var(--color-${name})` }}
      />
      <code className="text-[0.6875rem] text-ink-muted">{name}</code>
    </div>
  );
}

function Swatches({ names }: { names: string[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3">
      {names.map((n) => (
        <Swatch key={n} name={n} />
      ))}
    </div>
  );
}

function App() {
  const [theme, setTheme] = useState<ShowcaseTheme>(
    () => (document.documentElement.dataset.theme as ShowcaseTheme | undefined) ?? 'light',
  );
  const [chip, setChip] = useState('all');
  const [tab, setTab] = useState('info');
  const [view, setView] = useState('overview');
  const [modal, setModal] = useState(false);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Logo caption="Cue DS — дизайн-система" />
        <Segmented
          options={[
            { value: 'light', label: 'Светлая' },
            { value: 'dark', label: 'Тёмная' },
            { value: 'paper', label: 'Бумага (лендинг)' },
          ]}
          value={theme}
          onChange={(t) => {
            setTheme(t);
            if (t === 'paper') document.documentElement.dataset.theme = 'paper';
            else applyTheme(t);
          }}
        />
      </header>

      <Section title="Поверхности">
        <Swatches names={SURFACES} />
      </Section>
      <Section title="Текст">
        <div className="card flex flex-col gap-1 p-5">
          {INKS.map((n) => (
            <span key={n} style={{ color: `var(--color-${n})` }}>
              text-{n} — турниры по бильярду в Telegram
            </span>
          ))}
        </div>
      </Section>
      <Section title="Линии и акценты">
        <Swatches names={[...LINES, ...ACCENTS]} />
      </Section>
      <Section title="Сукно (одинаково во всех темах)">
        <Swatches names={FELT} />
        <div className="flex flex-col gap-1 bg-felt p-5 font-mono text-sm text-on-felt">
          <span>03 · Ляхов — Мирзоев · 0 : 0</span>
          <span className="text-on-felt-muted">text-on-felt-muted — подписи на сукне</span>
          <span className="text-felt-accent">text-felt-accent — вызваны · 09:41</span>
        </div>
      </Section>
      <Section title="Радиусы">
        <div className="flex flex-wrap gap-4">
          {RADII.map((r) => (
            <div
              key={r}
              className="flex h-16 w-28 items-center justify-center border border-line-strong bg-surface-2 text-xs text-ink-muted"
              style={{ borderRadius: `var(--radius-${r})` }}
            >
              rounded-{r}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Кнопки">
        <div className="flex flex-wrap items-center gap-3">
          {VARIANTS.map((v) => (
            <Button key={v} variant={v}>
              {v}
            </Button>
          ))}
          <Button disabled>disabled</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="xs">xs</Button>
          <Button size="sm">sm</Button>
          <Button>md</Button>
          <Button size="lg">lg</Button>
          <a href="#top" className={buttonClass({ variant: 'secondary' })}>
            ссылка-кнопка
          </a>
          <button type="button" className="link">
            link
          </button>
          <button type="button" className="link link-danger">
            link-danger
          </button>
          <button type="button" className="link link-muted">
            link-muted
          </button>
        </div>
      </Section>

      <Section title="Поля">
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <FormField label="Название *" hint="Как увидят игроки">
            <Input placeholder="Кубок клуба" />
          </FormField>
          <FormField label="Формат">
            <Select defaultValue="se">
              <option value="se">Single Elimination</option>
              <option value="de">Double Elimination</option>
            </Select>
          </FormField>
          <FormField label="Город" error="Укажите город">
            <Input aria-invalid defaultValue="" placeholder="Москва" />
          </FormField>
          <FormField label="Недоступно">
            <Input disabled defaultValue="Только чтение" />
          </FormField>
          <FormField label="Описание" className="sm:col-span-2">
            <Textarea rows={2} placeholder="Правила, взнос, призы" />
          </FormField>
        </Card>
      </Section>

      <Section title="Бейджи и статусы">
        <div className="flex flex-wrap gap-2">
          {TONES.map((t) => (
            <Badge key={t} tone={t}>
              {t}
            </Badge>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <TournamentStatusBadge status="registration_open" />
          <TournamentStatusBadge status="in_progress" />
          <TournamentStatusBadge status="completed" />
          <MatchStatusBadge status="pending_confirmation" />
          <MatchStatusBadge status="cancelled" />
        </div>
      </Section>

      <Section title="Алерты">
        <div className="grid gap-3 sm:grid-cols-2">
          <Alert>Не удалось запустить турнир: мало участников.</Alert>
          <Alert tone="warning">Срок права организатора истёк.</Alert>
          <Alert tone="success">Результат подтверждён.</Alert>
          <Alert tone="info">Создайте организацию, чтобы проводить турниры.</Alert>
        </div>
      </Section>

      <Section title="Навигация и фильтры">
        <ChipRow>
          {['all', 'registration', 'running', 'done'].map((c) => (
            <Chip key={c} active={chip === c} onClick={() => setChip(c)}>
              {c}
            </Chip>
          ))}
        </ChipRow>
        <Tabs
          tabs={[
            { value: 'info', label: 'Информация' },
            { value: 'players', label: 'Участники' },
            { value: 'matches', label: 'Матчи' },
          ]}
          value={tab}
          onChange={setTab}
        />
        <Segmented
          className="self-start"
          options={[
            { value: 'overview', label: 'Обзор' },
            { value: 'settings', label: 'Настройки' },
          ]}
          value={view}
          onChange={setView}
        />
        <nav className="flex w-56 flex-col gap-1.5 rounded-card border border-line-subtle bg-surface-1 p-3">
          <a href="#top" className="nav-item" aria-current="page">
            Турниры
          </a>
          <a href="#top" className="nav-item">
            Матчи
          </a>
          <a href="#top" className="nav-item">
            Профиль
          </a>
        </nav>
      </Section>

      <Section title="Карточки и данные">
        <PageHeader
          title="Турниры"
          subtitle="Заголовок страницы кабинета"
          actions={<Button>+ Новый турнир</Button>}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <StatTile value={12} label="Сыграно" />
          <StatTile value={9} label="Победы" color="var(--color-tone-success-fg)" />
          <StatTile value={3} label="Поражения" color="var(--color-tone-danger-fg)" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Card interactive className="flex flex-col gap-3 p-5">
            <div className="flex items-center justify-between">
              <span className="label-caps">Пул · восьмёрка</span>
              <TournamentStatusBadge status="registration_open" />
            </div>
            <div className="text-lg font-bold">Кубок клуба</div>
            <ProgressBar percent={62} />
            <div className="flex items-center gap-2">
              <Avatar person={{ name: 'Иван', surname: 'Петров' }} />
              <Avatar person={{ name: 'Алексей', surname: 'Смирнов' }} />
              <Avatar label="Вы" you />
            </div>
          </Card>
          <Card className="flex flex-col gap-3 p-5">
            <InfoRow label="Формат" value="Single Elimination" />
            <InfoRow label="Участники" value="10 / 16" />
            <div className="well flex flex-col gap-2 p-3">
              <Skeleton style={{ width: '70%', height: 14 }} />
              <Skeleton style={{ width: '45%', height: 12 }} />
            </div>
            <p className="text-sm text-ink-muted">
              Нажмите <span className="kbd">🎱 Мои матчи</span> в боте.
            </p>
          </Card>
        </div>
        <Card className="overflow-hidden">
          <table className="data-table">
            <thead>
              <tr>
                <th>Игрок</th>
                <th>Статус</th>
                <th>Сид</th>
              </tr>
            </thead>
            <tbody>
              <tr className="row-link">
                <td>Иван Петров</td>
                <td>
                  <Badge tone="success">Подтверждён</Badge>
                </td>
                <td>1</td>
              </tr>
              <tr className="row-link">
                <td>Алексей Смирнов</td>
                <td>
                  <Badge tone="warning">Ожидает</Badge>
                </td>
                <td>2</td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Card>
          <EmptyState
            title="Матчей пока нет"
            hint="Они появятся после старта турнира."
            action={
              <Button variant="secondary" onClick={() => setModal(true)}>
                Открыть модалку
              </Button>
            }
          />
        </Card>
      </Section>

      {modal && (
        <Modal
          title="Оспорить результат?"
          subtitle="Стол 3 · финал"
          rightSlot={<MatchStatusBadge status="pending_confirmation" />}
          onClose={() => setModal(false)}
        >
          <div className="flex flex-col gap-4 p-5">
            <p className="text-sm text-ink-2">
              Спор уйдёт судье турнира. Счёт можно будет исправить.
            </p>
            <div className="flex gap-2.5">
              <Button variant="secondary" block onClick={() => setModal(false)}>
                Отмена
              </Button>
              <Button variant="danger-solid" block onClick={() => setModal(false)}>
                Оспорить
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
