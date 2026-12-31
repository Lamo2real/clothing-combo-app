// Sort and the four states, in one sheet behind one icon. Changes show in the grid at once.
import { Chip } from "../../ui/Field";
import { Row, Rows } from "../../ui/Row";
import { Sheet } from "../../ui/Sheet";
import { FLAGS, SORTS, type Flag, type Query } from "./model";

export function Filters({ open, query, onChange, onFlag, onClose, onInsights }: {
  open: boolean;
  query: Query;
  onChange(patch: Partial<Query>): void;
  onFlag(flag: Flag): void;
  onClose(): void;
  onInsights(): void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Filter and sort">
      <div className="wd-sheet">
        <section>
          <h3 className="rows__title">Sort by</h3>
          <div className="wd-sorts" role="group" aria-label="Sort by">
            {SORTS.map((s) => (
              <Chip key={s.value} pressed={query.sort === s.value} onClick={() => onChange({ sort: s.value })}>{s.label}</Chip>
            ))}
          </div>
        </section>
        <Rows title="Show only">
          {FLAGS.map((f) => (
            <Row key={f.id} label={f.label} checked={query.flags.includes(f.id)} onChange={() => onFlag(f.id)} />
          ))}
        </Rows>
        <Rows>
          <Row icon="info" label="Worth knowing" onClick={onInsights} />
        </Rows>
      </div>
    </Sheet>
  );
}
