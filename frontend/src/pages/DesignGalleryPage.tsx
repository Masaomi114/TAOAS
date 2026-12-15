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
  OutlinedTextField,
  PenangIllustration,
  NumberField,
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
  { name: 'surface-container', container: '--md-sys-color-surface-container', content: '--md-sys-color-on-surface' },
  { name: 'surface-container-high', container: '--md-sys-color-surface-container-high', content: '--md-sys-color-on-surface-variant' },
  { name: 'error-container', container: '--md-sys-color-error-container', content: '--md-sys-color-on-error-container' },
  { name: 'caution-container', container: '--md-sys-color-caution-container', content: '--md-sys-color-on-caution-container' },
  { name: 'success-container', container: '--md-sys-color-success-container', content: '--md-sys-color-on-success-container' },
  { name: 'inverse-surface', container: '--md-sys-color-inverse-surface', content: '--md-sys-color-inverse-on-surface' },
]

/** MD3 type roles with their class names in global.css. */
const MD3_TEXT_STYLES: { className: string; spec: string }[] = [
  { className: 'md-headline-medium', spec: '28/36 · inner page title' },
  { className: 'md-title-large', spec: '22/28 · section title' },
  { className: 'md-title-medium', spec: '16/24 medium · card title' },
  { className: 'md-body-large', spec: '16/24 · body text' },
  { className: 'md-body-medium', spec: '14/20 · supporting text' },
  { className: 'md-label-large', spec: '14/20 medium · buttons' },
]

/** Sample rows for the MD3 list (example data only). */
const MD3_SAMPLE_ROWS: { title: string; detail: string }[] = [
  { title: 'Penang', detail: '18 – 20 Dec 2026 · from Kuala Lumpur' },
  { title: 'Ipoh', detail: '9 – 10 Jan 2027 · from Penang' },
  { title: 'A very long destination name that must wrap rather than be cut off', detail: 'Long text check' },
]

/** Colour tokens from tokens.css, grouped as in that file. */
const COLOR_GROUPS: { title: string; tokens: string[] }[] = [
  { title: 'Text', tokens: ['--color-label', '--color-secondary-label', '--color-tertiary-label'] },
  {
    title: 'Backgrounds',
    tokens: [
      '--color-system-background',
      '--color-secondary-system-background',
      '--color-tertiary-system-background',
      '--color-grouped-background',
      '--color-secondary-grouped-background',
    ],
  },
  { title: 'Controls and lines', tokens: ['--color-fill', '--color-separator', '--color-segment-thumb'] },
  {
    title: 'Tint and status',
    tokens: [
      '--color-accent',
      '--color-accent-text',
      '--color-accent-fill',
      '--color-accent-tint',
      '--color-accent-on-tint',
      '--color-success',
      '--color-success-text',
      '--color-warning',
      '--color-warning-text',
      '--color-warning-tint',
      '--color-danger',
      '--color-danger-text',
    ],
  },
]

/** The text styles, from largest to smallest, with their class names in global.css. */
const TEXT_STYLES: { name: string; className: string; spec: string }[] = [
  { name: 'Large Title', className: 'text-large-title', spec: '32/40 bold' },
  { name: 'Title 1', className: 'text-title1', spec: '26/32 semibold' },
  { name: 'Title 2', className: 'text-title2', spec: '21/28 semibold' },
  { name: 'Title 3', className: 'text-title3', spec: '18/24 semibold' },
  { name: 'Headline', className: 'text-headline', spec: '15/20 semibold' },
  { name: 'Body', className: 'text-body', spec: '15/22 regular' },
  { name: 'Callout', className: 'text-callout', spec: '14/20 regular' },
  { name: 'Subheadline', className: 'text-subheadline', spec: '13/18 regular' },
  { name: 'Footnote', className: 'text-footnote', spec: '12/16 regular' },
  { name: 'Caption', className: 'text-caption', spec: '11/14 regular' },
]

type ExampleRange = 'day' | 'week' | 'month'

const RANGE_OPTIONS: SegmentedOption<ExampleRange>[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

const SPACING_TOKENS = ['--space-1', '--space-2', '--space-3', '--space-4', '--space-6', '--space-8', '--space-12', '--space-16']
const RADIUS_TOKENS = ['--radius-control', '--radius-row', '--radius-card', '--radius-sheet']

/** A titled block of the gallery. */
function GallerySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className="text-title2">{title}</h2>
      {children}
    </section>
  )
}

/**
 * /design — every token and shared component on one page, for checking work
 * in both themes. Not linked from the navigation; open it directly.
 */
export function DesignGalleryPage() {
  const [segment, setSegment] = useState<ExampleRange>('week')
  const [name, setName] = useState('Penang')
  const [budget, setBudget] = useState('1500')
  const [date, setDate] = useState('2026-11-01')
  const [notes, setNotes] = useState('')
  const [md3Query, setMd3Query] = useState('Three days in Penang')
  const [md3Email, setMd3Email] = useState('not-an-email')
  // The gallery uses the wide desktop container, like the MD3 pages will.
  useWideLayout()

  return (
    <div className={styles.page}>
      <LargeTitleHeader
        title="Design"
        subtitle="Tokens and shared components. Check your page in both themes."
        actions={<ThemeSwitcher />}
      />

      <GallerySection title="Material 3 (new code uses these)">
        <p className="md-body-medium md-on-surface-variant">
          Tokens are <code>var(--md-sys-…)</code>. Colours pair up: put <code>on-X</code> text on an{' '}
          <code>X</code> background. Switch the theme above to check light, dark and system.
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
          <h3 className="md-title-medium">Type scale</h3>
          {MD3_TEXT_STYLES.map((style) => (
            <div key={style.className} className={styles.md3TypeRow}>
              <span className={style.className}>Selamat datang 你好</span>
              <code className="md-body-small md-on-surface-variant">
                .{style.className} · {style.spec}
              </code>
            </div>
          ))}
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Buttons</h3>
          <div className={styles.buttonRow}>
            <Button variant="filled" icon={Send}>
              Send
            </Button>
            <Button variant="tonal">Continue to budget</Button>
            <Button variant="outlined" icon={Share2}>
              Share
            </Button>
            <Button variant="text">Cancel</Button>
            <ButtonLink variant="filled" to="/trips">
              My trips
            </ButtonLink>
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
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Navigation (selected state)</h3>
          <div className={styles.buttonRow}>
            <span className={`${styles.md3NavSample} ${styles.md3NavSampleActive}`}>
              <Compass size={20} strokeWidth={1.75} aria-hidden="true" /> Travel assistant
            </span>
            <span className={styles.md3NavSample}>
              <Luggage size={20} strokeWidth={1.75} aria-hidden="true" /> My trips
            </span>
          </div>
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Text fields (focus and error)</h3>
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
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">Status labels</h3>
          <div className={styles.buttonRow}>
            <span className={`${styles.md3Status} ${styles.md3StatusCaution}`}>Estimated</span>
            <span className={`${styles.md3Status} ${styles.md3StatusSuccess}`}>Saved</span>
            <span className={`${styles.md3Status} ${styles.md3StatusError}`}>MYR 120 over budget</span>
            <span className={`${styles.md3Status} ${styles.md3StatusNeutral}`}>No data</span>
            <EstimatedBadge isEstimate source="Example data" />
          </div>
        </div>

        <div className={styles.subsection}>
          <h3 className="md-title-medium">List rows and cards</h3>
          <div className={styles.md3Cards}>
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
            <div className={styles.md3Card}>
              <h4 className="md-title-medium">Plan by hand</h4>
              <p className="md-body-medium md-on-surface-variant">Choose a destination in Malaysia.</p>
              <Button variant="tonal" icon={MapPin} fullWidth>
                Browse all destinations
              </Button>
            </div>
          </div>
        </div>
      </GallerySection>

      <GallerySection title="Colours">
        <p className="text-callout text-secondary">
          Use these as <code>var(--color-…)</code>. Never write a colour value in a component.
        </p>
        {COLOR_GROUPS.map((group) => (
          <div key={group.title} className={styles.subsection}>
            <h3 className="text-headline">{group.title}</h3>
            <div className={styles.swatches}>
              {group.tokens.map((token) => (
                <div key={token} className={styles.swatch}>
                  <span className={styles.swatchColor} style={{ background: `var(${token})` }} />
                  <code className={styles.tokenName}>{token}</code>
                </div>
              ))}
            </div>
          </div>
        ))}
      </GallerySection>

      <GallerySection title="Typography">
        <Card>
          <div className={styles.typeList}>
            {TEXT_STYLES.map((style) => (
              <div key={style.className} className={styles.typeRow}>
                <span className={style.className}>{style.name}</span>
                <code className={styles.tokenName}>
                  .{style.className} · {style.spec}
                </code>
              </div>
            ))}
            <div className={styles.typeRow}>
              <span className="text-body text-secondary">Secondary label for supporting text</span>
              <code className={styles.tokenName}>.text-secondary</code>
            </div>
            <div className={styles.typeRow}>
              <span className="text-body tabular-nums">MYR 1,111.11 · 10:00 · 28 Nov</span>
              <code className={styles.tokenName}>.tabular-nums</code>
            </div>
          </div>
        </Card>
      </GallerySection>

      <GallerySection title="Spacing, radii and depth">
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
          <Card title="Corner radii">
            <div className={styles.radii}>
              {RADIUS_TOKENS.map((token) => (
                <div key={token} className={styles.radiusItem}>
                  <span className={styles.radiusBox} style={{ borderRadius: `var(${token})` }} />
                  <code className={styles.tokenName}>{token}</code>
                </div>
              ))}
            </div>
            <div className={styles.floatingExample}>
              Floating elements (menus, popovers) only: <code>--shadow-floating</code>
            </div>
          </Card>
        </div>
      </GallerySection>

      <GallerySection title="Buttons">
        <Card>
          <div className={styles.buttonRow}>
            <Button variant="primary" icon={Plus}>
              Primary
            </Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="plain">Plain</Button>
            <Button variant="primary" loading>
              Saving
            </Button>
            <Button variant="secondary" disabled>
              Disabled
            </Button>
          </div>
          <div className={styles.buttonRow}>
            <Button variant="primary" size="large">
              Large
            </Button>
            <Button variant="secondary" size="medium">
              Medium
            </Button>
            <Button variant="secondary" size="small" icon={Share2}>
              Small
            </Button>
            <ButtonLink to="/design" variant="plain">
              ButtonLink
            </ButtonLink>
            <IconButton icon={Ellipsis} label="More options" />
            <IconButton icon={Trash2} label="Delete" tone="neutral" />
          </div>
        </Card>
      </GallerySection>

      <GallerySection title="Segmented control">
        <div className={styles.buttonRow}>
          <SegmentedControl
            ariaLabel="Example range"
            value={segment}
            onChange={setSegment}
            options={RANGE_OPTIONS}
          />
          <ThemeSwitcher />
        </div>
      </GallerySection>

      <GallerySection title="Lists">
        <div className={styles.twoColumns}>
          <GroupedList header="Inset grouped list" footer="Footer text explains the group.">
            <GroupedListRow title="Plain row" value="Value" />
            <GroupedListRow title="With subtitle" subtitle="Secondary text" value={<Money amount={1280} />} />
            <GroupedListRow
              leading={<MapPin size={16} strokeWidth={1.75} />}
              title="Navigable row"
              subtitle="With a leading icon"
              to="/design"
            />
          </GroupedList>
          <GroupedList header="Values and badges">
            <GroupedListRow title="Unavailable value" value={<UnavailableValue value={null} />} />
            <GroupedListRow
              title={
                <span className={styles.inlineRow}>
                  Estimated <EstimatedBadge isEstimate source="Example data (stub)" />
                </span>
              }
              value={<Money amount={600} />}
            >
              <SourceInfo source="Example data (stub)" retrievedAt="2026-10-30T08:00:00Z" />
            </GroupedListRow>
            <GroupedListRow
              title="Badges"
              value={
                <span className={styles.inlineRow}>
                  <Badge>Neutral</Badge>
                  <Badge tone="accent">Accent</Badge>
                  <Badge tone="warning">Warning</Badge>
                </span>
              }
            />
          </GroupedList>
        </div>
      </GallerySection>

      <GallerySection title="Form fields">
        <div className={styles.twoColumns}>
          <GroupedList as="div" header="Fields">
            <TextField label="Destination" value={name} onChange={setName} hint="A city or region." />
            <NumberField label="Budget" value={budget} onChange={setBudget} allowDecimals />
            <DateField label="Start date" value={date} onChange={setDate} />
          </GroupedList>
          <GroupedList as="div" header="With an error">
            <TextField label="Origin" value="" onChange={() => {}} error="This field is required." />
            <TextArea label="Notes" value={notes} onChange={setNotes} hint="Optional." />
          </GroupedList>
        </div>
      </GallerySection>

      <GallerySection title="Cards">
        <div className={styles.twoColumns}>
          <Card title="Card" accessory={<Badge>Large</Badge>}>
            <p className="text-callout text-secondary">For content that is not a list: a score or a summary.</p>
          </Card>
          <Card title="Warning card" tone="warning" size="regular">
            <p className="text-callout">For problems the user should act on, like itinerary conflicts.</p>
          </Card>
        </div>
      </GallerySection>

      <GallerySection title="States">
        <div className={styles.twoColumns}>
          <div className={styles.stack}>
            <LoadingState label="Loading example" rows={3} />
            <LoadingState variant="spinner" label="Loading…" />
            <div className={styles.inlineRow}>
              <Spinner /> <span className="text-callout text-secondary">Spinner</span>
            </div>
          </div>
          <div className={styles.stack}>
            <ErrorState message="Could not reach the server." onRetry={() => {}} />
            <Card>
              <EmptyState
                icon={Luggage}
                title="Nothing here yet"
                message="Explain what will appear and offer the next step."
                action={<Button variant="primary">Action</Button>}
              />
            </Card>
          </div>
        </div>
      </GallerySection>
    </div>
  )
}
