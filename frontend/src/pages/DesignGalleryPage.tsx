import { useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronRight, Compass, Ellipsis, Landmark, Luggage, MapPin, Plus, Send, Share2, Trash2 } from 'lucide-react'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  DateField,
  EmptyState,
  ErrorState,
  EstimatedBadge,
  GroupedList,
  GroupedListRow,
  IconButton,
  LargeTitleHeader,
  LoadingState,
  Money,
  NumberField,
  OutlinedTextField,
  PenangIllustration,
  SegmentedControl,
  type SegmentedOption,
  SourceInfo,
  Spinner,
  TextArea,
  TextField,
  UnavailableValue,
  useWideLayout,
} from '../components'
import { ThemeSwitcher } from '../theme/ThemeSwitcher'
import styles from './DesignGalleryPage.module.css'

/** MD3 colour roles shown as pairs: the container and the text that goes on it. */
const MD3_ROLE_PAIRS: { name: string; container: string; content: string }[] = [
  { name: 'primary', container: '--md-sys-color-primary', content: '--md-sys-color-on-primary' },
  { name: 'primary-container', container: '--md-sys-color-primary-container', content: '--md-sys-color-on-primary-container' },
  { name: 'secondary-container', container: '--md-sys-color-secondary-container', content: '--md-sys-color-on-secondary-container' },
  { name: 'tertiary-container', container: '--md-sys-color-tertiary-container', content: '--md-sys-color-on-tertiary-container' },
  { name: 'surface', container: '--md-sys-color-surface', content: '--md-sys-color-on-surface' },
  { name: 'surface-container-low', container: '--md-sys-color-surface-container-low', content: '--md-sys-color-on-surface' },
  { name: 'surface-container', container: '--md-sys-color-surface-container', content: '--md-sys-color-on-surface' },
  { name: 'surface-container-high', container: '--md-sys-color-surface-container-high', content: '--md-sys-color-on-surface-variant' },
  { name: 'error-container', container: '--md-sys-color-error-container', content: '--md-sys-color-on-error-container' },
  { name: 'caution-container', container: '--md-sys-color-caution-container', content: '--md-sys-color-on-caution-container' },
  { name: 'success-container', container: '--md-sys-color-success-container', content: '--md-sys-color-on-success-container' },
  { name: 'inverse-surface', container: '--md-sys-color-inverse-surface', content: '--md-sys-color-inverse-on-surface' },
]

/** MD3 type roles with their class names in global.css. */
const MD3_TEXT_STYLES: { className: string; spec: string }[] = [
  { className: 'md-headline-large', spec: '32/40 regular · page display title' },
  { className: 'md-headline-medium', spec: '28/36 regular · inner page title' },
  { className: 'md-title-large', spec: '22/28 regular · section title' },
  { className: 'md-title-medium', spec: '16/24 medium · card title' },
  { className: 'md-title-small', spec: '14/20 medium · subhead' },
  { className: 'md-body-large', spec: '16/24 regular · body text' },
  { className: 'md-body-medium', spec: '14/20 regular · supporting text' },
  { className: 'md-body-small', spec: '12/16 regular · metadata & sources' },
  { className: 'md-label-large', spec: '14/20 medium · buttons & tabs' },
  { className: 'md-label-medium', spec: '12/16 medium · badges & rail labels' },
]

/** Sample rows for the MD3 list (example data only). */
const MD3_SAMPLE_ROWS: { title: string; detail: string }[] = [
  { title: 'Penang', detail: '18 – 20 Dec 2026 · from Kuala Lumpur' },
  { title: 'Ipoh', detail: '9 – 10 Jan 2027 · from Penang' },
  { title: 'A very long destination name that must wrap rather than be cut off', detail: 'Long text check' },
]

type ExampleRange = 'day' | 'week' | 'month'

const RANGE_OPTIONS: SegmentedOption<ExampleRange>[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

const SPACING_TOKENS = ['--space-1', '--space-2', '--space-3', '--space-4', '--space-6', '--space-8', '--space-12', '--space-16']
const SHAPE_TOKENS = [
  '--md-sys-shape-corner-extra-small',
  '--md-sys-shape-corner-small',
  '--md-sys-shape-corner-medium',
  '--md-sys-shape-corner-large',
  '--md-sys-shape-corner-extra-large',
  '--md-sys-shape-corner-full',
]

/** A titled block of the gallery. */
function GallerySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className="md-title-large">{title}</h2>
      {children}
    </section>
  )
}

/**
 * /design — every MD3 token and shared component on one page, for checking work
 * in Light, Dark and System themes.
 */
export function DesignGalleryPage() {
  const [segment, setSegment] = useState<ExampleRange>('week')
  const [name, setName] = useState('Penang')
  const [budget, setBudget] = useState('1500')
  const [date, setDate] = useState('2026-11-01')
  const [notes, setNotes] = useState('')
  const [md3Query, setMd3Query] = useState('Three days in Penang')
  const [md3Email, setMd3Email] = useState('not-an-email')
  useWideLayout()

  return (
    <div className={styles.page}>
      <LargeTitleHeader
        title="Design System (MD3)"
        subtitle="Sunset Orange (#8B5000) Tonal Spot tokens and shared components across Light and Dark themes."
        actions={<ThemeSwitcher />}
      />

      <GallerySection title="Material Design 3 tokens & hero">
        <p className="md-body-medium md-on-surface-variant">
          Tokens use <code>var(--md-sys-…)</code>. Colours pair up: put <code>on-X</code> text on an{' '}
          <code>X</code> background. Switch the theme above to verify Light, Dark and System modes.
        </p>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Home illustration</h3>
          <div className={styles.md3Hero}>
            <div className={styles.md3HeroText}>
              <p className="md-title-medium">Selamat datang.</p>
              <p className="md-headline-medium">Where in Malaysia shall we go?</p>
            </div>
            <PenangIllustration className={styles.md3HeroArt} />
          </div>
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Colour roles</h3>
          <div className={styles.md3Roles}>
            {MD3_ROLE_PAIRS.map((role) => (
              <div
                key={role.name}
                className={styles.md3Role}
                style={{ background: `var(${role.container})`, color: `var(${role.content})` } as CSSProperties}
              >
                <span className="md-label-large">{role.name}</span>
                <code className="md-body-small">{role.container}</code>
              </div>
            ))}
          </div>
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Type scale (Roboto Flex · 400 / 500)</h3>
          {MD3_TEXT_STYLES.map((style) => (
            <div key={style.className} className={styles.md3TypeRow}>
              <span className={style.className}>Selamat datang 你好 · MYR 1,280.00</span>
              <code className="md-body-small md-on-surface-variant">
                .{style.className} · {style.spec}
              </code>
            </div>
          ))}
        </div>
      </GallerySection>

      <GallerySection title="Spacing, shapes and elevation">
        <div className={styles.twoColumns}>
          <Card title="Spacing (4 px base)">
            <div className={styles.spacingList}>
              {SPACING_TOKENS.map((token) => (
                <div key={token} className={styles.spacingRow}>
                  <span className={styles.spacingBar} style={{ width: `var(${token})` } as CSSProperties} />
                  <code className={styles.tokenName}>{token}</code>
                </div>
              ))}
            </div>
          </Card>
          <Card title="MD3 corner shapes">
            <div className={styles.radii}>
              {SHAPE_TOKENS.map((token) => (
                <div key={token} className={styles.radiusItem}>
                  <span className={styles.radiusBox} style={{ borderRadius: `var(${token})` }} />
                  <code className={styles.tokenName}>{token.replace('--md-sys-shape-', '')}</code>
                </div>
              ))}
            </div>
            <div className={styles.floatingExample}>
              Floating menus and dialogs only: <code>--md-sys-elevation-level2</code> / <code>level3</code>
            </div>
          </Card>
        </div>
      </GallerySection>

      <GallerySection title="Buttons & navigation pills">
        <Card>
          <div className={styles.buttonRow}>
            <Button variant="filled" icon={Send}>
              Send
            </Button>
            <Button variant="tonal">Continue to budget</Button>
            <Button variant="outlined" icon={Share2}>
              Share
            </Button>
            <Button variant="text">Cancel</Button>
            <ButtonLink variant="filled" to="/trips" icon={Plus}>
              My trips
            </ButtonLink>
            <IconButton icon={Ellipsis} label="More options" />
            <IconButton icon={Trash2} label="Delete" tone="neutral" />
          </div>
          <div className={styles.buttonRow}>
            <Button variant="filled" disabled>
              Filled disabled
            </Button>
            <Button variant="tonal" disabled>
              Tonal disabled
            </Button>
            <Button variant="outlined" disabled>
              Outlined disabled
            </Button>
            <Button variant="filled" loading>
              Saving
            </Button>
          </div>
          <div className={styles.buttonRow}>
            <span className={`${styles.md3NavSample} ${styles.md3NavSampleActive}`}>
              <Compass size={20} strokeWidth={1.75} aria-hidden="true" /> Travel assistant
            </span>
            <span className={styles.md3NavSample}>
              <Luggage size={20} strokeWidth={1.75} aria-hidden="true" /> My trips
            </span>
          </div>
        </Card>
      </GallerySection>

      <GallerySection title="Segmented controls & status badges">
        <Card>
          <div className={styles.buttonRow}>
            <SegmentedControl
              ariaLabel="Example range"
              value={segment}
              onChange={setSegment}
              options={RANGE_OPTIONS}
            />
            <ThemeSwitcher />
          </div>
          <div className={styles.buttonRow}>
            <Badge>Neutral</Badge>
            <Badge tone="accent">Accent</Badge>
            <Badge tone="warning">Warning</Badge>
            <EstimatedBadge isEstimate source="Example data" />
            <span className={`${styles.md3Status} ${styles.md3StatusSuccess}`}>Saved</span>
            <span className={`${styles.md3Status} ${styles.md3StatusError}`}>MYR 120 over budget</span>
          </div>
        </Card>
      </GallerySection>

      <GallerySection title="Form fields">
        <div className={styles.twoColumns}>
          <Card title="Standard MD3 fields">
            <TextField label="Destination" value={name} onChange={setName} hint="A city or region in Malaysia." />
            <NumberField label="Budget (MYR)" value={budget} onChange={setBudget} allowDecimals />
            <DateField label="Start date" value={date} onChange={setDate} />
          </Card>
          <Card title="Validation & floating outlined fields">
            <TextField label="Origin" value="" onChange={() => {}} error="This field is required." />
            <TextArea label="Notes" value={notes} onChange={setNotes} hint="Optional private notes." />
            <div className={styles.md3Fields}>
              <OutlinedTextField
                label="Where in Malaysia?"
                type="text"
                value={md3Query}
                onChange={setMd3Query}
                autoComplete="off"
              />
              <OutlinedTextField
                label="Email"
                type="email"
                value={md3Email}
                onChange={setMd3Email}
                autoComplete="off"
                error="Enter an email like name@example.com."
              />
            </div>
          </Card>
        </div>
      </GallerySection>

      <GallerySection title="Lists & cards">
        <div className={styles.twoColumns}>
          <GroupedList header="Trip list group" footer="Tonal list container using --md-sys-color-surface-container-low.">
            <GroupedListRow title="Plain row" value="Value" />
            <GroupedListRow title="With subtitle" subtitle="Secondary text" value={<Money amount={1280} />} />
            <GroupedListRow
              leading={<MapPin size={16} strokeWidth={1.75} />}
              title="Navigable row"
              subtitle="With a leading tonal icon"
              to="/design"
            />
            <GroupedListRow title="Unavailable value" value={<UnavailableValue value={null} />} />
            <GroupedListRow
              title={
                <span className={styles.inlineRow}>
                  Estimated <EstimatedBadge isEstimate source="Route heuristic" />
                </span>
              }
              value={<Money amount={600} />}
            >
              <SourceInfo source="Route heuristic" retrievedAt="2026-10-30T08:00:00Z" />
            </GroupedListRow>
          </GroupedList>

          <div className={styles.stack}>
            <Card title="Standard card" accessory={<Badge tone="accent">MD3</Badge>}>
              <p className="md-body-medium md-on-surface-variant">
                Tonal surface-container-low card with a 1 px outline-variant border.
              </p>
            </Card>
            <Card title="Caution card" tone="warning" size="regular">
              <p className="md-body-medium">For conflicts or stale estimates that require user attention.</p>
            </Card>
            <ul className={styles.md3List} aria-label="Example trips">
              {MD3_SAMPLE_ROWS.map((row) => (
                <li key={row.title}>
                  <button type="button" className={styles.md3ListItem}>
                    <Landmark size={24} strokeWidth={1.75} aria-hidden="true" className={styles.md3ListIcon} />
                    <span className={styles.md3ListText}>
                      <span className="md-body-large">{row.title}</span>
                      <span className="md-body-medium md-on-surface-variant">{row.detail}</span>
                    </span>
                    <ChevronRight size={24} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </GallerySection>

      <GallerySection title="States">
        <div className={styles.twoColumns}>
          <div className={styles.stack}>
            <LoadingState label="Loading example" rows={3} />
            <LoadingState variant="spinner" label="Loading…" />
            <div className={styles.inlineRow}>
              <Spinner /> <span className="md-body-medium md-on-surface-variant">Spinner</span>
            </div>
          </div>
          <div className={styles.stack}>
            <ErrorState message="Could not reach the server." onRetry={() => {}} />
            <Card>
              <EmptyState
                icon={Luggage}
                title="Nothing here yet"
                message="Explain what will appear and offer the next step."
                action={<Button variant="filled">Create trip</Button>}
              />
            </Card>
          </div>
        </div>
      </GallerySection>
    </div>
  )
}
