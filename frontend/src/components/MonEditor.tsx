import { useEffect, useState, type ReactNode } from 'react';
import type { StatID } from '@pkmn/types';
import { toCalcPokemon, type Conditions } from '../lib/battle';
import { abilitiesOf, gen, getSpecies, ITEMS, learnableMoves, NATURES, TYPES } from '../lib/dex';
import { MAX_TOTAL_EVS, setEv, setIv, STAT_LABELS, STATS, totalEvs, type PokemonSet } from '../lib/team';
import EvOptimizer from './EvOptimizer';
import { AbilityDetails, ItemDetails, MoveDetails } from './Details';
import HoverCard from './HoverCard';
import { Sprite, TypePill } from './Sprite';

interface Props {
  set: PokemonSet;
  targets: PokemonSet[];
  conditions: Conditions;
  onChange: (set: PokemonSet) => void;
  onRemove: () => void;
  onClose: () => void;
}

export default function MonEditor({ set, targets, conditions, onChange, onRemove, onClose }: Props) {
  const [tab, setTab] = useState<'set' | 'training' | 'optimizer'>('set');
  // Moves the species can learn; null while the learnset loads.
  const [learnable, setLearnable] = useState<string[] | null>(null);
  const [targetIndex, setTargetIndex] = useState(0);
  const species = getSpecies(set.species);
  const target = targets[targetIndex] ?? null;
  const stats = toCalcPokemon(set, false).stats;

  useEffect(() => {
    learnableMoves(getSpecies(set.species)).then(setLearnable);
  }, [set.species]);

  const update = (patch: Partial<PokemonSet>) => onChange({ ...set, ...patch });
  const abilities = abilitiesOf(species);
  const abilityAllowed = abilities.includes(set.ability);
  const setMove = (i: number, move: string) => {
    const next = [...set.moves];
    next[i] = move;
    update({ moves: next.filter(Boolean) });
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="card modal stack" onClick={(e) => e.stopPropagation()}>
        <div className="row between wrap">
          <div className="row">
            <Sprite species={set.species} shiny={set.shiny} />
            <div className="stack tight">
              <h2>{set.species}</h2>
              <span className="types">{species.types.map((t) => <TypePill key={t} type={t} />)}</span>
            </div>
          </div>
          <div className="row">
            <button className="ghost" onClick={onRemove}>Remove</button>
            <button onClick={onClose}>Done</button>
          </div>
        </div>

        <div className="tabs">
          <button className={tab === 'set' ? 'active' : ''} onClick={() => setTab('set')}>Set</button>
          <button className={tab === 'training' ? 'active' : ''} onClick={() => setTab('training')}>Appearance & training</button>
          <button className={tab === 'optimizer' ? 'active' : ''} onClick={() => setTab('optimizer')}>EV optimizer</button>
        </div>

        {tab === 'optimizer' && <EvOptimizer set={set} targets={targets} conditions={conditions} onApply={onChange} />}

        {tab === 'set' && (
          <div className="form-grid">
            <label>Ability
              <HoverCard card={abilityAllowed && <AbilityDetails ability={set.ability} />}>
                <select value={set.ability} onChange={(e) => update({ ability: e.target.value })} aria-invalid={!abilityAllowed}>
                  {/* An imported set may have an ability its species can't: show it, but only to replace it. */}
                  {!abilityAllowed && <option value={set.ability} disabled>{set.ability || 'No ability'} (not available)</option>}
                  {abilities.map((a) => <option key={a}>{a}</option>)}
                </select>
              </HoverCard>
              {!abilityAllowed && <span className="error small">{species.name} can&apos;t have {set.ability || 'no ability'}.</span>}
            </label>
            <label>Item
              <HoverCard card={gen.items.get(set.item) && <ItemDetails item={set.item} />}>
                <input list="items" value={set.item} onChange={(e) => update({ item: e.target.value })} placeholder="No item" />
              </HoverCard>
              <datalist id="items">{ITEMS.map((i) => <option key={i} value={i} />)}</datalist>
            </label>
            <label>Nature
              <select value={set.nature} onChange={(e) => update({ nature: e.target.value })}>
                {NATURES.map((n) => (
                  <option key={n.name} value={n.name}>
                    {n.name}{n.plus && n.plus !== n.minus ? ` (+${STAT_LABELS[n.plus]} −${STAT_LABELS[n.minus!]})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>Tera Type
              <select value={set.teraType} onChange={(e) => update({ teraType: e.target.value })}>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>

            <div className="span-2 stack">
              <div className="row between">
                <strong>Moves</strong>
                <label className="row inline">Hover target
                  <select value={targetIndex} onChange={(e) => setTargetIndex(Number(e.target.value))} disabled={targets.length === 0}>
                    {targets.length === 0 && <option>Choose an opponent team first</option>}
                    {targets.map((t, i) => <option key={i} value={i}>{t.species}</option>)}
                  </select>
                </label>
              </div>
              <datalist id="moves">{learnable?.map((m) => <option key={m} value={m} />)}</datalist>
              {[0, 1, 2, 3].map((i) => (
                <MoveInput
                  key={i}
                  index={i}
                  value={set.moves[i] ?? ''}
                  species={species.name}
                  learnable={learnable}
                  onCommit={(move) => setMove(i, move)}
                  details={(move) => <MoveDetails attacker={set} move={move} target={target} conditions={conditions} />}
                />
              ))}
            </div>
          </div>
        )}

        {tab === 'training' && (
          <div className="stack">
            <label className="row inline">
              <input type="checkbox" checked={set.shiny ?? false} onChange={(e) => update({ shiny: e.target.checked })} />
              Shiny
            </label>
            <label className="row inline">Level
              <input type="number" min={1} max={100} value={set.level} onChange={(e) => update({ level: Math.max(1, Math.min(100, Number(e.target.value))) })} />
            </label>
            <table className="stats">
              <thead><tr><th /><th>Base</th><th>EVs</th><th /><th>IVs</th><th>Stat</th></tr></thead>
              <tbody>
                {STATS.map((stat: StatID) => (
                  <tr key={stat}>
                    <th>{STAT_LABELS[stat]}</th>
                    <td className="muted">{species.baseStats[stat]}</td>
                    <td>
                      <input type="number" min={0} max={252} step={4} value={set.evs[stat]}
                        onChange={(e) => update({ evs: setEv(set.evs, stat, Number(e.target.value)) })} />
                    </td>
                    <td className="grow">
                      <input type="range" min={0} max={252} step={4} value={set.evs[stat]}
                        onChange={(e) => update({ evs: setEv(set.evs, stat, Number(e.target.value)) })} />
                    </td>
                    <td>
                      <input type="number" min={0} max={31} value={set.ivs[stat]}
                        onChange={(e) => update({ ivs: setIv(set.ivs, stat, Number(e.target.value)) })} />
                    </td>
                    <td><strong>{stats[stat]}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <span className="muted small">{totalEvs(set.evs)} / {MAX_TOTAL_EVS} EVs used</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A move slot that only accepts moves the species can learn. Typing keeps a draft; the move is
 * set once the text names a learnable move, and an unfinished or invalid draft is dropped when
 * the field loses focus.
 */
function MoveInput({ index, value, species, learnable, onCommit, details }: {
  index: number;
  value: string;
  species: string;
  learnable: string[] | null;
  onCommit: (move: string) => void;
  details: (move: string) => ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const find = (text: string) => learnable?.find((m) => m.toLowerCase() === text.trim().toLowerCase());
  const text = draft ?? value;
  // A saved move the species can't learn only comes from an imported paste.
  const illegal = draft === null && value !== '' && learnable !== null && !find(value);
  const unknown = draft !== null && draft.trim() !== '' && !find(draft);

  const change = (next: string) => {
    const move = find(next);
    if (move || next.trim() === '') {
      onCommit(move ?? '');
      setDraft(null);
    } else {
      setDraft(next);
    }
  };

  return (
    <div className="stack tight">
      <HoverCard className="move-row" card={draft === null && value && !illegal && details(value)}>
        <input
          list="moves"
          value={text}
          onChange={(e) => change(e.target.value)}
          onBlur={() => setDraft(null)}
          placeholder={learnable ? `Move ${index + 1}` : 'Loading moves…'}
          disabled={learnable === null}
          aria-label={`Move ${index + 1}`}
          aria-invalid={illegal || unknown}
        />
      </HoverCard>
      {illegal && <span className="error small">{species} can&apos;t learn {value}. Pick another move.</span>}
      {unknown && <span className="muted small">Keep typing: only moves {species} can learn are accepted.</span>}
    </div>
  );
}
