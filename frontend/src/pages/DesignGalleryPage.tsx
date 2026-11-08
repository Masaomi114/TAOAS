import { useState, type CSSProperties, type ReactNode } from 'react'
import { Ellipsis, Luggage, MapPin, Plus, Share2, Trash2 } from 'lucide-react'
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
  SegmentedControl,
  type SegmentedOption,
  SourceInfo,
  Spinner,
  TextArea,
  TextField,
  UnavailableValue,
} from '../components'
import { ThemeSwitcher } from '../theme/ThemeSwitcher'
import styles from './DesignGalleryPage.module.css'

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

  return (
    <div className={styles.page}>
      <LargeTitleHeader
        title="Design"
        subtitle="Tokens and shared components. Check your page in both themes."
        actions={<ThemeSwitcher />}
      />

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
