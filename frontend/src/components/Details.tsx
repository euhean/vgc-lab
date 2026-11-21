import { calcDamage, describeResult, formulaBreakdown, percentRange, statusEffect, type Conditions } from '../lib/battle';
import { gen } from '../lib/dex';
import type { PokemonSet } from '../lib/team';

/** What a move does: the damage formula and estimate against the target, or the effect of a status move. */
export function MoveDetails({ attacker, move, target, conditions }: {
  attacker: PokemonSet; move: string; target: PokemonSet | null; conditions: Conditions;
}) {
  const data = gen.moves.get(move);
  if (!data) return null;
  const header = <div className="muted small">{data.type} · {data.category} · {data.basePower || '—'} BP · {data.accuracy === true ? '—' : `${data.accuracy}%`}</div>;

  if (data.category === 'Status') {
    return <>{header}<p>{statusEffect(move)}</p></>;
  }
  if (!target) {
    return <>{header}<p>{data.shortDesc}</p><p className="muted">Pick a target to see the damage.</p></>;
  }

  const result = calcDamage(attacker, target, move, conditions, true);
  const f = formulaBreakdown(result, conditions);
  const [min, max] = result.range();
  const [pmin, pmax] = percentRange(result);

  return (
    <>
      {header}
      <code className="formula">
        ⌊⌊⌊2×{f.level}/5+2⌋ × {f.power} × {f.attack}/{f.defense}⌋ / 50⌋ + 2 = {f.baseDamage}
      </code>
      <div className="muted small">Level × Power × {f.attackStat}/{f.defenseStat} (base damage)</div>
      <ul className="mods">
        {f.modifiers.map((m) => <li key={m.label}><span>{m.label}</span><span>{m.value}</span></li>)}
      </ul>
      <p><strong>{min}–{max} HP ({pmin}–{pmax}%)</strong></p>
      <p className="muted small">{describeResult(result).koText}</p>
    </>
  );
}

/** A move's type, category, power, accuracy and effect, without a damage calc. */
export function MoveSummary({ move }: { move: string }) {
  const data = gen.moves.get(move);
  if (!data) return null;
  return (
    <>
      <strong>{data.name}</strong>
      <div className="muted small">{data.type} · {data.category} · {data.basePower || '—'} BP · {data.accuracy === true ? '—' : `${data.accuracy}%`}</div>
      <p>{data.category === 'Status' ? statusEffect(move) : data.shortDesc}</p>
    </>
  );
}

export function AbilityDetails({ ability }: { ability: string }) {
  const data = gen.abilities.get(ability);
  if (!data) return null;
  return <><strong>{data.name}</strong><p>{data.shortDesc || data.desc}</p></>;
}

export function ItemDetails({ item }: { item: string }) {
  const data = gen.items.get(item);
  if (!data) return null;
  return <><strong>{data.name}</strong><p>{data.shortDesc || data.desc}</p></>;
}
